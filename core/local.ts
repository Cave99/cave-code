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
import { toLine } from './shell.ts';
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
  if (n > 1 && !cfg.app.isolated && !cfg.fuzz.workerBaseURLs?.length) {
    throw new Error(`--workers ${n} needs isolated backend state: set isolated: true on the app adapter (tenant-scoped login/seed/reset), or fuzz.workerBaseURLs (one app instance per worker)`);
  }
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
  const { values: v } = parseArgs({ args, options: { steps: { type: 'string' }, seed: { type: 'string' }, doc: { type: 'string' }, 'no-shrink': { type: 'boolean' }, runs: { type: 'string' }, workers: { type: 'string' }, strict: { type: 'boolean' }, viewport: { type: 'string' }, collab: { type: 'boolean' }, json: { type: 'boolean' } }, strict: true });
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
  const lines: string[] = [];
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
        const o = await r.run({ doc, gen: { rng: new Rng(seed), steps }, strict, viewport: vp });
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
      const meta = { seed, doc, viewport: vp, collab, stepBudget: steps, baseURL: cfg.baseURL, strict };
      const dir = writeRepro(cfg, meta, o);
      lines.push(`repro: ${rel(dir)}`);
      let shrunk = o.actions;
      if (!v['no-shrink']) {
        const t = Date.now();
        const r = await shrink(runners, doc, o.actions, o.failure.invariant, cfg.fuzz.shrink, (n, len) => { if (process.stderr.isTTY) process.stderr.write(`\rshrink run ${n}: ${len} actions   `); }, strict, vp);
        if (process.stderr.isTTY) process.stderr.write('\n');
        shrunk = r.actions;
        fs.writeFileSync(path.join(dir, 'shrunk.json'), JSON.stringify({ doc, setup: o.setup, actions: shrunk }, null, 2));
        fs.writeFileSync(path.join(dir, 'shrunk.sh'), scriptOf(o.setup, shrunk, o.failure.invariant, vp));
        if (r.outcome?.screenshot) fs.writeFileSync(path.join(dir, 'shrunk-failure.png'), r.outcome.screenshot);
        if (r.outcome?.failure) fs.writeFileSync(path.join(dir, 'shrunk-invariant.txt'), `${r.outcome.failure.invariant} at step ${r.outcome.failure.step}\n${r.outcome.failure.message}\n`);
        lines.push(`shrunk ${o.actions.length} -> ${shrunk.length} actions in ${r.runs} runs x${runners.length} workers (${Math.round((Date.now() - t) / 1000)}s):`, ...shrunk.map((a) => `  fz ${toLine(a)}`));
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
    const o = await runners[0].run({ doc: rec.doc, actions: rec.actions, strict: !!v.strict || !!meta.strict, viewport: meta.viewport });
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

export async function runLocal(name: string, args: string[], configFile: string): Promise<Result> {
  const cfg = await loadConfig(configFile);
  try {
    if (name === 'fuzz') return await fuzz(cfg, args);
    if (name === 'replay') return await replay(cfg, args);
    if (name === 'check-prod') return checkProd(cfg);
  } catch (e) {
    return { ok: false, text: `error: ${(e as Error).message}`, errors: [(e as Error).message] };
  }
  return { ok: false, text: `unknown local command ${name}`, errors: [name] };
}
