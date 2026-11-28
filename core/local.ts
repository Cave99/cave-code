// Commands that run in the CLI process: fuzz, replay, check-prod.
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import { loadConfig } from './config.ts';
import { Session, launch, resolveViewport, type Result, type Cfg } from './session.ts';
import { Runner, shrink, type RunLike, type RunOutcome } from './fuzz.ts';
import { CollabRunner } from './collab.ts';
import { Rng } from './rng.ts';
import { displayLine, tokenize, toLine } from './shell.ts';
import { formatErrors } from './errors.ts';

const rel = (p: string) => path.relative(process.cwd(), p) || '.';
const stamp = () => new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);

function writeRepro(cfg: Cfg, meta: Record<string, unknown>, o: RunOutcome): string {
  const dir = path.join(cfg.reproDir, `${stamp()}-seed${meta.seed}${meta.viewport && meta.viewport !== 'desktop' ? `-${meta.viewport}` : ''}${meta.collab ? '-collab' : ''}`);
  fs.mkdirSync(dir, { recursive: true });
  const w = (f: string, d: string | Buffer) => fs.writeFileSync(path.join(dir, f), d);
  w('meta.json', JSON.stringify({ ...meta, failure: o.failure, steps: o.actions.length, createdAt: new Date().toISOString() }, null, 2));
  w('actions.json', JSON.stringify({ doc: meta.doc, setup: o.setup, actions: o.actions }, null, 2));
  w('actions.sh', scriptOf(o.setup, o.actions, o.failure!.invariant, meta.viewport as string | undefined));
  w('invariant.txt', `${o.failure!.invariant} at step ${o.failure!.step}\n${o.failure!.message}\n`);
  w('state-before.json', JSON.stringify(o.stateBefore ?? null, null, 2));
  w('state-after.json', JSON.stringify(o.stateAfter ?? null, null, 2));
  w('errors.json', JSON.stringify(o.errors ?? [], null, 2));
  if (o.screenshot) w('failure.png', o.screenshot);
  return dir;
}

/**
 * Replayable CLI script. Collab steps ('@a' / '@b') become two CLI sessions on one
 * shared tenant, which is exactly how an agent reproduces a multi-user bug by hand.
 */
function scriptOf(setup: string[][], actions: string[][], inv: string, viewport?: string) {
  const collab = [...setup, ...actions].some((a) => /^@[ab]$/.test(a[0]));
  const line = (a: string[]) => (/^@[ab]$/.test(a[0]) ? `fz --session user-${a[0].slice(1)} ${toLine(a.slice(1))}` : `fz ${toLine(a)}`);
  const vp = viewport && viewport !== 'desktop' ? (collab ? ['user-a', 'user-b'].map((u) => `fz --session ${u} viewport ${viewport}`) : [`fz viewport ${viewport}`]) : [];
  return [
    '#!/bin/sh',
    `# expected failure: ${inv}. Run each line, then: fz check`,
    'set -e',
    ...(collab ? ['export FZ_TENANT=repro-$$   # both users share one backend tenant'] : []),
    ...vp,
    ...setup.map(line),
    ...actions.map(line),
    collab ? 'fz --session user-a check; fz --session user-b check' : 'fz check',
    '',
  ].join('\n');
}

function summary(o: RunOutcome): string {
  const f = o.failure!;
  return `FAIL ${f.invariant} at step ${f.step}/${o.actions.length}: ${f.message}`;
}

/**
 * One Chromium, N isolated workers. Each gets its own context and backend tenant (or base URL).
 * Collab workers are two sessions (users a and b) sharing one tenant.
 */
async function pool(cfg: Cfg, n: number, tag: string, collab = false): Promise<{ runners: RunLike[]; close: () => Promise<void> }> {
  const err = workerIsolationError(cfg, n);
  if (err) throw new Error(err);
  const browser = await launch(cfg.headless);
  const urls = cfg.fuzz.workerBaseURLs;
  const runners: RunLike[] = [];
  for (let i = 0; i < n; i++) {
    const tenant = `${tag}-${process.pid}-w${i}`;
    const baseURL = urls?.length ? urls[i % urls.length] : undefined;
    const mk = async (id: string) => { const s = new Session(cfg, { id, tenant, baseURL, collab }); await s.start({ browser }); return s; };
    runners.push(collab ? new CollabRunner(await mk(`${tag}-w${i}-a`), await mk(`${tag}-w${i}-b`)) : new Runner(await mk(`${tag}-w${i}`)));
  }
  return { runners, close: async () => { await browser.close().catch(() => {}); } };
}

async function fuzz(cfg: Cfg, args: string[]): Promise<Result> {
  const { values: v } = parseArgs({ args, options: { steps: { type: 'string' }, seed: { type: 'string' }, doc: { type: 'string' }, 'no-shrink': { type: 'boolean' }, runs: { type: 'string' }, workers: { type: 'string' }, strict: { type: 'boolean' }, viewport: { type: 'string' }, collab: { type: 'boolean' }, navigation: { type: 'string' }, json: { type: 'boolean' } }, strict: true });
  const navigation = (v.navigation ?? cfg.fuzz.navigation) as 'return' | 'follow';
  if (navigation !== 'return' && navigation !== 'follow') throw new Error('--navigation return|follow');
  // Following navigation means exploring the whole app: the avoid-list's link/nav entries no longer apply.
  if (navigation === 'follow' && v.navigation) cfg.fuzz.avoid = cfg.fuzz.avoid.filter((a) => !/^(link|button "New note")$/.test(a) && !/^link\b/.test(a));
  const steps = Number(v.steps ?? cfg.fuzz.steps);
  const seed0 = Number(v.seed ?? cfg.fuzz.seed);
  const runs = Number(v.runs ?? 1);
  const doc = String(v.doc ?? cfg.fuzz.doc);
  const strict = !!v.strict || cfg.fuzz.strict;
  const collab = !!v.collab;
  const vps = v.viewport === 'all' ? Object.keys(cfg.viewports) : v.viewport ? [String(v.viewport)] : cfg.fuzz.viewports;
  for (const vp of vps) resolveViewport(cfg, vp); // fail fast on a typo
  // Jobs = seeds x viewports, in a fixed order; the first failing job in that order is reported.
  const jobs = Array.from({ length: runs }, (_, k) => vps.map((vp) => ({ seed: seed0 + k, vp }))).flat();
  const workers = Math.max(1, Math.min(Number(v.workers ?? cfg.fuzz.workers), jobs.length > 1 ? jobs.length : 8));
  const { runners, close } = await pool(cfg, workers, collab ? 'collab' : 'fuzz', collab);
  const lines: string[] = [coverageLine(cfg)];
  const t0 = Date.now();
  const tag = (seed: number, vp: string) => `${seed}${vp === 'desktop' ? '' : `-${vp}`}${collab ? '-collab' : ''}`;
  try {
    const results = new Map<number, RunOutcome>();
    let next = 0;
    let firstFail = Infinity;
    await Promise.all(runners.map(async (r) => {
      while (next < jobs.length) {
        const k = next++;
        if (k > firstFail) break;
        const { seed, vp } = jobs[k];
        const o = await r.run({ doc, gen: { rng: new Rng(seed), steps }, strict, viewport: vp, navigation });
        results.set(k, o);
        if (o.failure) firstFail = Math.min(firstFail, k);
      }
    }));
    for (const [k, o] of [...results].sort((a, b) => a[0] - b[0])) {
      const { seed, vp } = jobs[k];
      const logFile = path.join(cfg.root, '.fz', 'runs', `seed-${tag(seed, vp)}.log`);
      fs.mkdirSync(path.dirname(logFile), { recursive: true });
      fs.writeFileSync(logFile, o.actions.map(toLine).join('\n') + '\n');
      const head = `seed=${seed} viewport=${vp}${collab ? ' collab' : ''} steps=${steps} actions=${o.actions.length} skipped=${o.skipped.length} ${o.ms}ms log=${rel(logFile)}`;
      if (!o.failure) { lines.push(`ok ${head}`); continue; }
      lines.push(summary(o), head);
      const meta = { seed, doc, viewport: vp, collab, navigation, avoid: cfg.fuzz.avoid, stepBudget: steps, baseURL: cfg.baseURL, strict };
      const dir = writeRepro(cfg, meta, o);
      lines.push(`repro: ${rel(dir)}`);
      let shrunk = o.actions;
      if (!v['no-shrink']) {
        const t = Date.now();
        const r = await shrink(runners, doc, o.actions, o.failure.invariant, cfg.fuzz.shrink, (n, len) => { if (process.stderr.isTTY) process.stderr.write(`\rshrink run ${n}: ${len} actions   `); }, strict, vp, navigation);
        if (process.stderr.isTTY) process.stderr.write('\n');
        shrunk = r.actions;
        fs.writeFileSync(path.join(dir, 'shrunk.json'), JSON.stringify({ doc, setup: o.setup, actions: shrunk }, null, 2));
        fs.writeFileSync(path.join(dir, 'shrunk.sh'), scriptOf(o.setup, shrunk, o.failure.invariant, vp));
        if (r.outcome?.screenshot) fs.writeFileSync(path.join(dir, 'shrunk-failure.png'), r.outcome.screenshot);
        if (r.outcome?.failure) fs.writeFileSync(path.join(dir, 'shrunk-invariant.txt'), `${r.outcome.failure.invariant} at step ${r.outcome.failure.step}\n${r.outcome.failure.message}\n`);
        lines.push(`shrunk ${o.actions.length} -> ${shrunk.length} actions in ${r.runs} runs x${runners.length} workers (${Math.round((Date.now() - t) / 1000)}s):`, ...shrunk.map((a) => `  fz ${displayLine(a)}`));
      }
      lines.push(`replay: fz replay ${rel(dir)}`);
      return { ok: false, text: lines.join('\n'), data: { seed, viewport: vp, collab, failure: o.failure, repro: rel(dir), actions: o.actions.map(toLine), shrunk: shrunk.map(toLine), skipped: o.skipped }, errors: [summary(o)], screenshot: rel(path.join(dir, 'failure.png')) };
    }
    if (jobs.length > 1) lines.push(`${runs} seeds x ${vps.length} viewport${vps.length > 1 ? 's' : ''}${collab ? ' (collab)' : ''} x ${steps} steps, ${workers} worker${workers > 1 ? 's' : ''}, ${Math.round((Date.now() - t0) / 100) / 10}s`);
    return { ok: true, text: lines.join('\n'), data: { runs: lines } };
  } finally {
    await close();
  }
}

async function replay(cfg: Cfg, args: string[]): Promise<Result> {
  const { values: v, positionals } = parseArgs({ args, options: { full: { type: 'boolean' }, strict: { type: 'boolean' }, json: { type: 'boolean' } }, allowPositionals: true, strict: true });
  const dir = positionals[0];
  if (!dir || !fs.existsSync(path.join(dir, 'actions.json'))) throw new Error('replay <repro-dir> (containing actions.json)');
  const file = !v.full && fs.existsSync(path.join(dir, 'shrunk.json')) ? 'shrunk.json' : 'actions.json';
  const rec = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
  const meta = JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'), 'utf8'));
  const { runners, close } = await pool(cfg, 1, 'replay', !!meta.collab);
  try {
    const o = await runners[0].run({ doc: rec.doc, actions: rec.actions, strict: !!v.strict || !!meta.strict, viewport: meta.viewport, navigation: meta.navigation });
    const expected = meta.failure.invariant;
    if (!o.failure) return { ok: true, text: `NOT REPRODUCED (${file}, ${rec.actions.length} actions): expected ${expected}; looks fixed`, data: { reproduced: false } };
    const same = o.failure.invariant === expected;
    const shot = path.join(dir, 'replay-failure.png');
    if (o.screenshot) fs.writeFileSync(shot, o.screenshot);
    return {
      ok: false,
      text: `${same ? 'REPRODUCED' : 'DIFFERENT FAILURE'} (${file}, ${rec.actions.length} actions) ${summary(o)}${o.errors?.length ? '\n' + formatErrors(o.errors) : ''}`,
      data: { reproduced: same, failure: o.failure },
      errors: [summary(o)],
      screenshot: rel(shot),
    };
  } finally {
    await close();
  }
}

function checkProd(cfg: Cfg): Result {
  const pc = cfg.prodCheck;
  if (!pc) throw new Error('no prodCheck in config');
  execSync(pc.build, { cwd: cfg.root, stdio: ['ignore', 'pipe', 'inherit'] });
  const out = path.resolve(cfg.root, pc.outDir);
  const hits: string[] = [];
  const walk = (d: string) => {
    for (const f of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, f.name);
      if (f.isDirectory()) walk(p);
      else { const t = fs.readFileSync(p, 'utf8'); for (const s of pc.forbid) if (t.includes(s)) hits.push(`${rel(p)}: contains ${s}`); }
    }
  };
  walk(out);
  return hits.length
    ? { ok: false, text: `FAIL prod bundle leaks dev-only code:\n${hits.join('\n')}`, data: { hits }, errors: hits }
    : { ok: true, text: `ok: ${pc.forbid.join(', ')} absent from ${rel(out)}`, data: { hits: [] } };
}

/** Run named outcome checks from fresh seeded state, in parallel; repro + shrink failures. */
async function checks(cfg: Cfg, args: string[]): Promise<Result> {
  const { values: v, positionals } = parseArgs({ args, options: { workers: { type: 'string' }, viewport: { type: 'string' }, 'no-shrink': { type: 'boolean' }, json: { type: 'boolean' } }, allowPositionals: true, strict: true });
  const all = Object.keys(cfg.checks);
  if (!all.length) return { ok: false, text: 'no checks defined: add `checks` to fuzz.config.ts (see FUZZING.md, "Outcome checks")', errors: ['no checks'] };
  const names = positionals.length ? positionals : all;
  for (const n of names) if (!cfg.checks[n]) return { ok: false, text: `unknown check ${n}; defined: ${all.join(', ')}`, errors: [`unknown check ${n}`] };
  const vps = v.viewport === 'all' ? Object.keys(cfg.viewports) : v.viewport ? [String(v.viewport)] : ['desktop'];
  const jobs = names.flatMap((n) => vps.map((vp) => ({ n, vp })));
  const workers = Math.max(1, Math.min(Number(v.workers ?? cfg.fuzz.workers), jobs.length));
  const { runners, close } = await pool(cfg, workers, 'checks');
  const results: { k: number; o: RunOutcome }[] = [];
  try {
    let next = 0;
    await Promise.all(runners.map(async (r) => {
      while (next < jobs.length) {
        const k = next++;
        const c = cfg.checks[jobs[k].n];
        results.push({ k, o: await r.run({ doc: c.doc ?? cfg.fuzz.doc, actions: [[jobs[k].n]], viewport: jobs[k].vp, navigation: 'follow' }) });
      }
    }));
    results.sort((a, b) => a.k - b.k);
    const lines: string[] = [];
    let failed = 0;
    for (const { k, o } of results) {
      const { n, vp } = jobs[k];
      const label = `${n}${vps.length > 1 ? ` [${vp}]` : ''}`;
      if (o.skipped.length && !o.failure) { failed++; lines.push(`FAIL ${label}: a step could not run: ${displayLine(o.skipped[0].argv)} (${o.skipped[0].reason})`); continue; }
      if (!o.failure) { lines.push(`ok ${label} (${o.actions.length} steps, ${o.ms}ms)`); continue; }
      failed++;
      const c = cfg.checks[n];
      const doc = c.doc ?? cfg.fuzz.doc;
      const dir = writeRepro(cfg, { seed: `check-${n}`, check: n, doc, viewport: vp, navigation: 'follow', baseURL: cfg.baseURL }, o);
      lines.push(`FAIL ${label}: ${o.failure.invariant}: ${o.failure.message}`, `  repro: ${rel(dir)}  (fz replay ${rel(dir)})`);
      if (!v['no-shrink'] && o.actions.length > 1) {
        const r = await shrink(runners, doc, o.actions, o.failure.invariant, cfg.fuzz.shrink, undefined, false, vp, 'follow');
        fs.writeFileSync(path.join(dir, 'shrunk.json'), JSON.stringify({ doc, setup: o.setup, actions: r.actions }, null, 2));
        fs.writeFileSync(path.join(dir, 'shrunk.sh'), scriptOf(o.setup, r.actions, o.failure.invariant, vp));
        if (r.actions.length < o.actions.length) lines.push(`  shrunk ${o.actions.length} -> ${r.actions.length}: ${r.actions.map((a) => displayLine(a)).join(' ; ')}`);
      }
    }
    lines.push(`${results.length - failed}/${results.length} checks passed`);
    return { ok: failed === 0, text: lines.join('\n'), data: results.map(({ k, o }) => ({ check: jobs[k].n, viewport: jobs[k].vp, ok: !o.failure && !o.skipped.length, failure: o.failure ?? null, skipped: o.skipped })), errors: failed ? [`${failed} check(s) failed`] : [] };
  } finally {
    await close();
  }
}

export async function runLocal(name: string, args: string[], configFile: string): Promise<Result> {
  const cfg = await loadConfig(configFile);
  try {
    if (name === 'checks') return await checks(cfg, args);
    if (name === 'fuzz') return await fuzz(cfg, args);
    if (name === 'replay') return await replay(cfg, args);
    if (name === 'check-prod') return checkProd(cfg);
  } catch (e) {
    return { ok: false, text: `error: ${(e as Error).message}`, errors: [(e as Error).message] };
  }
  return { ok: false, text: `unknown local command ${name}`, errors: [name] };
}

/** Sharing one non-isolated backend between workers lets them reset each other's data. */
export function workerIsolationError(cfg: Pick<Cfg, 'app' | 'fuzz'>, n: number): string | null {
  // Distinct URLs: four copies of one URL are still one shared backend.
  const nURLs = new Set(cfg.fuzz.workerBaseURLs ?? []).size;
  if (n <= 1 || cfg.app.isolated || nURLs >= n) return null;
  return nURLs
    ? `--workers ${n} but only ${nURLs} distinct fuzz.workerBaseURLs and the app adapter is not isolated: workers would share (and reset) one backend. Add URLs, lower --workers, or make the adapter tenant-isolated.`
    : `--workers ${n} needs isolated backend state: set isolated: true on the app adapter (tenant-scoped login/seed/reset), or fuzz.workerBaseURLs (one app instance per worker)`;
}

/** What a green run actually covers, and what is switched off and why. */
export function coverage(cfg: Cfg): { on: string[]; off: string[] } {
  const on: string[] = ['no-errors', 'xss-canary', 'overlay-hygiene'];
  const off: string[] = [];
  const ed = !!cfg.editor;
  (ed ? on : off).push(ed ? 'editor-check' : 'editor-check, undo/redo (no editor adapter)');
  if (ed) on.push('undo/redo');
  if (cfg.layout.checks.length) on.push(`layout(${cfg.layout.checks.length})`); else off.push('layout (layout.checks empty)');
  const persisted = [ed ? 'editor' : '', ...cfg.fuzz.persist].filter(Boolean);
  if (!cfg.app.settle) off.push('round-trip (app adapter has no settle())');
  else if (!persisted.length) off.push('round-trip (no editor adapter and no fuzz.persist targets: saves are never compared)');
  else on.push(`round-trip(${persisted.join(', ')})`);
  const perf = Object.entries(cfg.perf).filter(([, v]) => v !== undefined).map(([k]) => k);
  if (perf.length) on.push(`perf(${perf.join(',')})`); else off.push('perf (no budgets)');
  const checks = Object.entries(cfg.checks);
  if (checks.length) on.push(`outcome checks: ${checks.length} defined (all run by \`fz checks\`), ${checks.filter(([, c]) => c.fuzz).length} replayed mid-fuzz`);
  else off.push('outcome checks (none defined: green means "nothing crashed", not "right result")');
  if (cfg.fuzz.weights.fault) on.push('fault-injection'); else off.push('fault-injection (weights.fault = 0)');
  return { on, off };
}

export const coverageLine = (cfg: Cfg) => {
  const c = coverage(cfg);
  return `checks: ${c.on.join(', ')}${c.off.length ? `\noff: ${c.off.join('; ')}` : ''}`;
};
