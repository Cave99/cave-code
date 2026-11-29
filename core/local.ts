// Commands that run in the CLI process: fuzz, checks, replay, coverage, doctor, export, check-prod.
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import { loadConfig } from './config.ts';
import { Session, launch, resolveViewport, type Result, type Cfg } from './session.ts';
import { Runner, failureKey, sameBug, shrink, type RunLike, type RunOutcome } from './fuzz.ts';
import { CollabRunner } from './collab.ts';
import { Rng } from './rng.ts';
import { displayLine, toLine } from './shell.ts';
import { formatErrors } from './errors.ts';
import { formatCoverage, mergeCoverage, readCoverage, unmetRequirements, type Coverage, type Defined } from './coverage.ts';
import { Corpus } from './corpus.ts';
import { annotation, inGitHubActions, writeJunit, type Case } from './report.ts';
import { BROWSERS, type BrowserName } from './browser.ts';

const rel = (p: string) => path.relative(process.cwd(), p) || '.';
const stamp = () => new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);

function writeRepro(cfg: Cfg, meta: Record<string, unknown>, o: RunOutcome): string {
  const tags = [meta.viewport && meta.viewport !== 'desktop' ? meta.viewport : '', meta.browser && meta.browser !== 'chromium' ? meta.browser : '', meta.collab ? 'collab' : ''].filter(Boolean).map((t) => `-${t}`).join('');
  const dir = path.join(cfg.reproDir, `${stamp()}-seed${meta.seed}${tags}`);
  fs.mkdirSync(dir, { recursive: true });
  const w = (f: string, d: string | Buffer) => fs.writeFileSync(path.join(dir, f), d);
  w('meta.json', JSON.stringify({ ...meta, failure: o.failure, steps: o.actions.length, createdAt: new Date().toISOString() }, null, 2));
  w('actions.json', JSON.stringify({ doc: meta.doc, setup: o.setup, actions: o.actions }, null, 2));
  w('actions.sh', scriptOf(o.setup, o.actions, o.failure!.invariant, meta.viewport as string | undefined));
  w('invariant.txt', `${o.failure!.invariant} at step ${o.failure!.step}\n${o.failure!.message}\nkey: ${o.failure!.key}\n`);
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
export function scriptOf(setup: string[][], actions: string[][], inv: string, viewport?: string) {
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
 * One browser, N isolated workers. Each gets its own context and backend tenant (or base URL).
 * Collab workers are two sessions (users a and b) sharing one tenant.
 */
async function pool(cfg: Cfg, n: number, tag: string, collab = false, browserName: BrowserName = 'chromium'): Promise<{ runners: RunLike[]; close: () => Promise<void> }> {
  const err = workerIsolationError(cfg, n);
  if (err) throw new Error(err);
  const browser = await launch(cfg.headless, browserName);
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

const defined = (cfg: Cfg): Defined => ({ milestones: Object.keys(cfg.milestones), invariants: Object.keys(cfg.invariants), checks: Object.keys(cfg.checks) });

/** --profile a,b | all; [''] = run without a profile. */
function profilesOf(cfg: Cfg, flag: unknown, dflt: string[]): string[] {
  const ps = flag === 'all' ? Object.keys(cfg.profiles) : flag !== undefined ? String(flag).split(',').filter(Boolean) : dflt;
  for (const p of ps) if (!cfg.profiles[p]) throw new Error(`unknown profile ${p}; defined: ${Object.keys(cfg.profiles).join(', ') || '(none)'}`);
  return ps.length ? ps : [''];
}

/** "90", "90s", "2m" -> ms. */
export function parseDuration(s: string): number {
  const m = /^(\d+(?:\.\d+)?)(ms|s|m)?$/.exec(s.trim());
  if (!m) throw new Error(`bad duration ${s} (e.g. 90s, 2m)`);
  return Number(m[1]) * (m[2] === 'm' ? 60000 : m[2] === 'ms' ? 1 : 1000);
}

function browsersOf(cfg: Cfg, flag: unknown): BrowserName[] {
  const bs = (flag === 'all' ? BROWSERS : flag ? String(flag).split(',') : cfg.fuzz.browsers) as BrowserName[];
  for (const b of bs) if (!BROWSERS.includes(b)) throw new Error(`unknown browser ${b}; one of ${BROWSERS.join(', ')} (or all)`);
  return bs;
}

/** `--shard 2/4`: this machine runs every 4th job starting at the 2nd. */
function shardOf(flag: unknown): { i: number; n: number } {
  if (!flag) return { i: 0, n: 1 };
  const m = /^(\d+)\/(\d+)$/.exec(String(flag));
  if (!m || Number(m[1]) < 1 || Number(m[1]) > Number(m[2])) throw new Error('--shard i/n with 1 <= i <= n');
  return { i: Number(m[1]) - 1, n: Number(m[2]) };
}

/**
 * Re-run a failing action list K times: a bug that reproduces K/K is stable; anything less is
 * flaky (timing-dependent). Flaky is still a real signal (races are bugs) but CI can treat it
 * differently (`--flaky warn`).
 */
async function confirm(runners: RunLike[], o: RunOutcome, k: number, opts: { doc: string; strict: boolean; viewport: string; navigation: 'return' | 'follow'; profile?: string }): Promise<{ reproduced: number; of: number }> {
  if (k <= 0) return { reproduced: k, of: k };
  let next = 0;
  let reproduced = 0;
  await Promise.all(runners.slice(0, k).map(async (r) => {
    while (next < k) {
      next++;
      const x = await r.run({ doc: opts.doc, actions: o.actions, strict: opts.strict, viewport: opts.viewport, navigation: opts.navigation, profile: opts.profile });
      if (sameBug(o.failure!.key!, x.failure)) reproduced++;
    }
  }));
  return { reproduced, of: k };
}

function emitCoverage(cfg: Cfg, cov: Coverage, out?: string) {
  const file = out ?? path.join(cfg.root, '.fz', 'coverage.json');
  fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(cov, null, 1) + '\n');
  return file;
}

/** Repeatable, comma-separated option values; commas inside [...] qualifiers don't split. */
export const listOpt = (v: unknown): string[] => (Array.isArray(v) ? v : v ? [v] : []).flatMap((x) => String(x).split(/,(?![^\[]*\])/)).map((s) => s.trim()).filter(Boolean);

async function fuzz(cfg: Cfg, args: string[]): Promise<Result> {
  const { values: v } = parseArgs({
    args,
    options: {
      steps: { type: 'string' }, seed: { type: 'string' }, doc: { type: 'string' }, 'no-shrink': { type: 'boolean' }, runs: { type: 'string' }, workers: { type: 'string' }, strict: { type: 'boolean' },
      viewport: { type: 'string' }, browser: { type: 'string' }, collab: { type: 'boolean' }, navigation: { type: 'string' }, shard: { type: 'string' }, require: { type: 'string', multiple: true },
      'no-corpus': { type: 'boolean' }, guided: { type: 'string' }, profile: { type: 'string' }, budget: { type: 'string' }, 'coverage-out': { type: 'string' }, junit: { type: 'string' }, confirm: { type: 'string' }, flaky: { type: 'string' }, json: { type: 'boolean' },
    },
    strict: true,
  });
  const navigation = (v.navigation ?? cfg.fuzz.navigation) as 'return' | 'follow';
  if (navigation !== 'return' && navigation !== 'follow') throw new Error('--navigation return|follow');
  const flakyMode = String(v.flaky ?? 'fail');
  if (!['fail', 'warn'].includes(flakyMode)) throw new Error('--flaky fail|warn');
  const steps = Number(v.steps ?? cfg.fuzz.steps);
  const seed0 = Number(v.seed ?? cfg.fuzz.seed);
  const runs = Number(v.runs ?? 1);
  const doc = String(v.doc ?? cfg.fuzz.doc);
  const strict = !!v.strict || cfg.fuzz.strict;
  const collab = !!v.collab;
  const guided = v.guided !== undefined ? Number(v.guided) : cfg.fuzz.guided;
  const k = Number(v.confirm ?? cfg.fuzz.confirm);
  const reqs = [...cfg.fuzz.require, ...listOpt(v.require)];
  const vps = v.viewport === 'all' ? Object.keys(cfg.viewports) : v.viewport ? [String(v.viewport)] : cfg.fuzz.viewports;
  for (const vp of vps) resolveViewport(cfg, vp); // fail fast on a typo
  const browsers = browsersOf(cfg, v.browser);
  const profiles = profilesOf(cfg, v.profile, cfg.fuzz.profiles);
  const shard = shardOf(v.shard);
  // --budget 90s: run as many jobs as fit (each started job finishes). Deterministic per job,
  // but how many jobs run depends on machine speed.
  const budgetMs = v.budget ? parseDuration(String(v.budget)) : 0;
  const deadline = budgetMs ? Date.now() + budgetMs : Infinity;
  // Jobs = profiles x browsers x seeds x viewports, in a fixed order; the first failing job in that order is reported.
  const allJobs = browsers.flatMap((b) => profiles.flatMap((p) => Array.from({ length: runs }, (_, i) => vps.map((vp) => ({ seed: seed0 + i, vp, b, p }))).flat()));
  const jobs = allJobs.filter((_, i) => i % shard.n === shard.i);
  const docOf = (p: string) => (p && cfg.profiles[p]?.doc) || doc;
  // One corpus per start doc x navigation x collab x profile: a prefix only makes sense where it was found.
  const corpora = new Map<string, Corpus>();
  const corpusOf = (p: string) => {
    if (!corpora.has(p)) corpora.set(p, new Corpus(v['no-corpus'] ? null : path.join(cfg.root, '.fz', 'corpus', `${docOf(p)}-${navigation}${collab ? '-collab' : ''}${p ? `-${p}` : ''}.json`)));
    return corpora.get(p)!;
  };
  const picked = new Map<number, ReturnType<Corpus['pick']>>();
  const lines: string[] = [coverageLine(cfg)];
  for (const p of profiles) {
    const c = corpusOf(p);
    if (c.file && guided > 0 && c.load.status !== 'new') lines.push(`corpus${p ? ` [${p}]` : ''}: ${c.load.detail}${c.load.status === 'loaded' ? `; ${c.size} usable (guided ${guided})` : ''}`);
  }
  const t0 = Date.now();
  const tag = (seed: number, vp: string, b: string, p = '') => `${seed}${vp === 'desktop' ? '' : `-${vp}`}${b === 'chromium' ? '' : `-${b}`}${p ? `-${p}` : ''}${collab ? '-collab' : ''}`;
  let budgetCut = 0;
  const results = new Map<number, RunOutcome>();
  const okLines: string[] = [];
  const failLines: string[] = [];
  const cases: Case[] = [];
  let firstFail = Infinity;
  let failureResult: Result | null = null;
  const annotate = inGitHubActions() && !v.json;
  for (const b of browsers) {
    const mine = jobs.map((j, idx) => ({ ...j, idx })).filter((j) => j.b === b);
    if (!mine.length || mine[0].idx > firstFail) continue;
    const workers = Math.max(1, Math.min(Number(v.workers ?? cfg.fuzz.workers), mine.length > 1 ? mine.length : 8));
    const { runners, close } = await pool(cfg, workers, collab ? 'collab' : 'fuzz', collab, b);
    try {
      let next = 0;
      await Promise.all(runners.map(async (r) => {
        while (next < mine.length) {
          if (Date.now() > deadline) { budgetCut = mine.length - next; break; }
          const { seed, vp, idx, p } = mine[next++];
          if (idx > firstFail) break;
          const entry = corpusOf(p).pick(seed, guided);
          picked.set(idx, entry);
          const o = await r.run({ doc: docOf(p), prefix: entry?.actions, gen: { rng: new Rng(seed), steps }, strict, viewport: vp, navigation, profile: p });
          results.set(idx, o);
          if (o.failure) firstFail = Math.min(firstFail, idx);
        }
      }));
      if (firstFail === Infinity) continue;
      const o = results.get(firstFail)!;
      const { seed, vp, p } = jobs[firstFail];
      const jdoc = docOf(p);
      const f = o.failure!;
      const c = await confirm(runners, o, k, { doc: jdoc, strict, viewport: vp, navigation, profile: p });
      const flaky = k > 0 && c.reproduced < c.of;
      const meta = { seed, doc: jdoc, viewport: vp, browser: b, profile: p, collab, navigation, avoid: cfg.fuzz.avoid, stepBudget: steps, baseURL: cfg.baseURL, strict, confirmed: c };
      const dir = writeRepro(cfg, meta, o);
      const out: string[] = [summary(o), `seed=${seed} viewport=${vp} browser=${b}${p ? ` profile=${p}` : ''}${collab ? ' collab' : ''} steps=${steps} actions=${o.actions.length} skipped=${o.skipped.length} ${o.ms}ms`, `repro: ${rel(dir)}  screenshot: ${rel(path.join(dir, 'failure.png'))}`];
      if (k > 0) out.push(flaky ? `FLAKY: reproduced ${c.reproduced}/${c.of} replays (timing-dependent; still a bug, likely a race)` : `stable: reproduced ${c.reproduced}/${c.of} replays`);
      let shrunk = o.actions;
      if (!v['no-shrink'] && !(flaky && c.reproduced === 0)) {
        const t = Date.now();
        const r = await shrink(runners, jdoc, o.actions, f.key!, cfg.fuzz.shrink, (n, len) => { if (process.stderr.isTTY) process.stderr.write(`\rshrink run ${n}: ${len} actions   `); }, strict, vp, navigation, p);
        if (process.stderr.isTTY) process.stderr.write('\n');
        shrunk = r.actions;
        fs.writeFileSync(path.join(dir, 'shrunk.json'), JSON.stringify({ doc: jdoc, setup: o.setup, actions: shrunk }, null, 2));
        fs.writeFileSync(path.join(dir, 'shrunk.sh'), scriptOf(o.setup, shrunk, f.invariant, vp));
        if (r.outcome?.screenshot) fs.writeFileSync(path.join(dir, 'shrunk-failure.png'), r.outcome.screenshot);
        if (r.outcome?.failure) fs.writeFileSync(path.join(dir, 'shrunk-invariant.txt'), `${r.outcome.failure.invariant} at step ${r.outcome.failure.step}\n${r.outcome.failure.message}\n`);
        out.push(`shrunk ${o.actions.length} -> ${shrunk.length} actions in ${r.runs} runs x${runners.length} workers (${Math.round((Date.now() - t) / 1000)}s), same bug (${f.key}):`, ...shrunk.map((a) => `  fz ${displayLine(a)}`));
      }
      out.push(`replay: fz replay ${rel(dir)} --shots    export: fz export ${rel(dir)}`);
      if (annotate) out.push(annotation(flaky && flakyMode === 'warn' ? 'warning' : 'error', `fz ${f.invariant}${flaky ? ' (flaky)' : ''}`, `${f.message}\nrepro: ${rel(dir)}\nseed ${seed}, ${vp}, ${b}${p ? `, ${p}` : ''}`));
      cases.push({ name: `seed ${tag(seed, vp, b, p)}`, classname: `fz.fuzz.${b}.${vp}`, ms: o.ms, flaky, failure: { message: `${f.invariant}: ${f.message}`, body: [summary(o), `repro: ${rel(dir)}`, ...shrunk.map((a) => `fz ${toLine(a)}`)].join('\n') } });
      const ok = flaky && flakyMode === 'warn';
      failureResult = { ok, text: '', data: { seed, viewport: vp, browser: b, profile: p, collab, failure: f, flaky, confirmed: c, repro: rel(dir), actions: o.actions.map(toLine), shrunk: shrunk.map(toLine), skipped: o.skipped }, errors: ok ? [] : [summary(o)], screenshot: rel(path.join(dir, 'failure.png')) };
      failLines.push(...out);
    } finally {
      await close();
    }
    if (firstFail !== Infinity) break;
  }
  // Per-run logs, coverage, corpus: in job order, so output is identical whatever the worker timing.
  const done = [...results].sort((a, b) => a[0] - b[0]);
  for (const [idx, o] of done) {
    const { seed, vp, b, p } = jobs[idx];
    const logFile = path.join(cfg.root, '.fz', 'runs', `seed-${tag(seed, vp, b, p)}.log`);
    fs.mkdirSync(path.dirname(logFile), { recursive: true });
    fs.writeFileSync(logFile, o.actions.map(toLine).join('\n') + '\n');
    if (!o.failure) {
      okLines.push(`ok seed=${seed} viewport=${vp} browser=${b}${p ? ` profile=${p}` : ''}${collab ? ' collab' : ''} steps=${steps} actions=${o.actions.length} skipped=${o.skipped.length} ${o.ms}ms${o.prefix ? ` (prefix ${o.prefix.length}${o.prefix.skipped ? `, ${o.prefix.skipped} stale` : ''})` : ''}`);
      cases.push({ name: `seed ${tag(seed, vp, b, p)}`, classname: `fz.fuzz.${b}.${vp}`, ms: o.ms });
    }
  }
  for (const [idx] of jobs.entries()) if (!results.has(idx)) cases.push({ name: `seed ${tag(jobs[idx].seed, jobs[idx].vp, jobs[idx].b, jobs[idx].p)}`, classname: `fz.fuzz.${jobs[idx].b}.${jobs[idx].vp}`, ms: 0, skipped: firstFail < Infinity ? 'not run: an earlier job failed' : 'not run: --budget reached' });
  const cov = mergeCoverage(done.map(([, o]) => o.coverage!).filter(Boolean));
  // Corpus bookkeeping: how replayed prefixes fared, and time spent replaying vs exploring.
  let added = 0;
  let replayed = 0, staleRuns = 0, prefixMs = 0, totalMs = 0;
  for (const [idx, o] of done) {
    totalMs += o.ms;
    const e = picked.get(idx);
    if (e && o.prefix) { corpusOf(jobs[idx].p).replayed(e, o.prefix.skipped); replayed++; if (o.prefix.skipped) staleRuns++; prefixMs += o.prefix.ms; }
    added += corpusOf(jobs[idx].p).absorb(o);
  }
  let pruned = 0;
  for (const c of corpora.values()) { pruned += c.prune(); c.save(); }
  const covFile = emitCoverage(cfg, cov, v['coverage-out'] as string | undefined);
  lines.push(...okLines, ...failLines);
  const corpusLine = [...corpora.values()].some((c) => c.file)
    ? `; corpus +${added} -> ${[...corpora.values()].reduce((a, c) => a + c.entries.length, 0)}${pruned ? `, ${pruned} stale pruned` : ''}${replayed ? `; ${replayed} runs replayed a prefix (${replayed - staleRuns} clean, ${staleRuns} with actions that no longer run); time: prefix replay ${(prefixMs / 1000).toFixed(1)}s, exploring ${((totalMs - prefixMs) / 1000).toFixed(1)}s` : ''}`
    : '';
  lines.push(formatCoverage(cov, defined(cfg)) + `\n  (${rel(covFile)}${corpusLine})`);
  if (budgetCut && firstFail === Infinity) { const left = jobs.length - done.length; lines.push(`--budget ${v.budget}: stopped scheduling with ${left} job${left > 1 ? 's' : ''} left`); }
  if (v.junit) writeJunit(String(v.junit), 'fz fuzz', cases);
  if (failureResult) {
    failureResult.text = lines.join('\n');
    (failureResult.data as Record<string, unknown>).coverage = cov;
    return failureResult;
  }
  // Requirements are judged on this machine's shard; for a sharded matrix, merge with `fz coverage`.
  const unmet = shard.n > 1 ? [] : unmetRequirements(cov, reqs);
  if (jobs.length > 1) lines.push(`${done.length}${done.length < jobs.length ? ` of ${jobs.length}` : ''} jobs (${runs} seeds x ${vps.length} viewport${vps.length > 1 ? 's' : ''} x ${browsers.length} browser${browsers.length > 1 ? 's' : ''}${profiles.length > 1 || profiles[0] ? ` x ${profiles.length} profile${profiles.length > 1 ? 's' : ''}` : ''}${shard.n > 1 ? `, shard ${shard.i + 1}/${shard.n}` : ''})${collab ? ' collab' : ''} x ${steps} steps, ${Math.round((Date.now() - t0) / 100) / 10}s`);
  if (unmet.length) {
    lines.push(`FAIL coverage requirements not met:`, ...unmet.map((u) => `  ${u}`));
    if (annotate) lines.push(annotation('error', 'fz coverage requirement', unmet.join('\n')));
    return { ok: false, text: lines.join('\n'), data: { coverage: cov, unmet }, errors: unmet };
  }
  return { ok: true, text: lines.join('\n'), data: { coverage: cov, runs: lines } };
}

async function replay(cfg: Cfg, args: string[]): Promise<Result> {
  const { values: v, positionals } = parseArgs({ args, options: { full: { type: 'boolean' }, strict: { type: 'boolean' }, shots: { type: 'boolean' }, json: { type: 'boolean' } }, allowPositionals: true, strict: true });
  const dir = positionals[0];
  if (!dir || !fs.existsSync(path.join(dir, 'actions.json'))) throw new Error('replay <repro-dir> (containing actions.json)');
  const file = !v.full && fs.existsSync(path.join(dir, 'shrunk.json')) ? 'shrunk.json' : 'actions.json';
  const rec = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
  const meta = JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'), 'utf8'));
  const { runners, close } = await pool(cfg, 1, 'replay', !!meta.collab, meta.browser ?? 'chromium');
  const shotsDir = path.join(dir, 'replay-steps');
  const shots: string[] = [];
  if (v.shots) { fs.rmSync(shotsDir, { recursive: true, force: true }); fs.mkdirSync(shotsDir, { recursive: true }); }
  const onStep = v.shots ? async (n: number, argv: string[], page: import('playwright').Page) => {
    const f = path.join(shotsDir, `${String(n).padStart(3, '0')}-${argv[0].replace(/[^\w-]/g, '')}.jpg`);
    await page.screenshot({ path: f, type: 'jpeg', quality: 70 }).catch(() => {});
    shots.push(`${rel(f)}  ${displayLine(argv)}`);
  } : undefined;
  try {
    const o = await runners[0].run({ doc: rec.doc, actions: rec.actions, strict: !!v.strict || !!meta.strict, viewport: meta.viewport, navigation: meta.navigation, profile: meta.profile ?? '', onStep });
    const expected: string = meta.failure.key ?? meta.failure.invariant;
    const steps = shots.length ? `\nsteps:\n${shots.map((s) => `  ${s}`).join('\n')}` : '';
    if (!o.failure) return { ok: true, text: `NOT REPRODUCED (${file}, ${rec.actions.length} actions): expected ${expected}; looks fixed${steps}`, data: { reproduced: false, shots } };
    const same = sameBug(expected, o.failure);
    const shot = path.join(dir, 'replay-failure.png');
    if (o.screenshot) fs.writeFileSync(shot, o.screenshot);
    return {
      ok: false,
      text: `${same ? 'REPRODUCED' : `DIFFERENT FAILURE (expected ${expected}, got ${o.failure.key})`} (${file}, ${rec.actions.length} actions) ${summary(o)}${o.errors?.length ? '\n' + formatErrors(o.errors) : ''}${steps}\nscreenshot: ${rel(shot)}`,
      data: { reproduced: same, failure: o.failure, shots },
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
  const { values: v, positionals } = parseArgs({ args, options: { workers: { type: 'string' }, viewport: { type: 'string' }, browser: { type: 'string' }, 'no-shrink': { type: 'boolean' }, junit: { type: 'string' }, confirm: { type: 'string' }, 'coverage-out': { type: 'string' }, json: { type: 'boolean' } }, allowPositionals: true, strict: true });
  const all = Object.keys(cfg.checks);
  if (!all.length) return { ok: false, text: 'no checks defined: add `checks` to your fuzz config (see FUZZING.md, "Outcome checks")', errors: ['no checks'] };
  const names = positionals.length ? positionals : all;
  for (const n of names) if (!cfg.checks[n]) return { ok: false, text: `unknown check ${n}; defined: ${all.join(', ')}`, errors: [`unknown check ${n}`] };
  const vps = v.viewport === 'all' ? Object.keys(cfg.viewports) : v.viewport ? [String(v.viewport)] : ['desktop'];
  const browsers = browsersOf(cfg, v.browser ?? 'chromium');
  const k = Number(v.confirm ?? 0);
  const annotate = inGitHubActions() && !v.json;
  const lines: string[] = [];
  const cases: Case[] = [];
  const covs: Coverage[] = [];
  let failed = 0;
  let total = 0;
  const data: unknown[] = [];
  for (const b of browsers) {
    const jobs = names.flatMap((n) => vps.map((vp) => ({ n, vp })));
    const workers = Math.max(1, Math.min(Number(v.workers ?? cfg.fuzz.workers), jobs.length));
    const { runners, close } = await pool(cfg, workers, 'checks', false, b);
    const results: { k: number; o: RunOutcome }[] = [];
    try {
      let next = 0;
      await Promise.all(runners.map(async (r) => {
        while (next < jobs.length) {
          const j = next++;
          const c = cfg.checks[jobs[j].n];
          results.push({ k: j, o: await r.run({ doc: checkDoc(cfg, c), actions: [[jobs[j].n]], viewport: jobs[j].vp, navigation: 'follow', profile: c.profile ?? '' }) });
        }
      }));
      results.sort((a, b) => a.k - b.k);
      for (const { k: j, o } of results) {
        total++;
        if (o.coverage) covs.push(o.coverage);
        const { n, vp } = jobs[j];
        const label = `${n}${vps.length > 1 ? ` [${vp}]` : ''}${browsers.length > 1 ? ` [${b}]` : ''}`;
        const cls = `fz.checks.${b}.${vp}`;
        data.push({ check: n, viewport: vp, browser: b, ok: !o.failure && !o.skipped.length, failure: o.failure ?? null, skipped: o.skipped });
        if (o.skipped.length && !o.failure) {
          failed++;
          const msg = `a step could not run: ${displayLine(o.skipped[0].argv)} (${o.skipped[0].reason})`;
          lines.push(`FAIL ${label}: ${msg}`);
          cases.push({ name: n, classname: cls, ms: o.ms, failure: { message: msg, body: msg } });
          if (annotate) lines.push(annotation('error', `fz check ${n}`, msg));
          continue;
        }
        if (!o.failure) { lines.push(`ok ${label} (${o.actions.length} steps, ${o.ms}ms)`); cases.push({ name: n, classname: cls, ms: o.ms }); continue; }
        failed++;
        const c = cfg.checks[n];
        const doc = checkDoc(cfg, c);
        const prof = c.profile ?? '';
        const conf = await confirm(runners, o, k, { doc, strict: false, viewport: vp, navigation: 'follow', profile: prof });
        const flaky = k > 0 && conf.reproduced < conf.of;
        const dir = writeRepro(cfg, { seed: `check-${n}`, check: n, doc, viewport: vp, browser: b, profile: prof, navigation: 'follow', baseURL: cfg.baseURL, confirmed: conf }, o);
        lines.push(`FAIL ${label}: ${o.failure.invariant}: ${o.failure.message}${flaky ? ` (FLAKY ${conf.reproduced}/${conf.of})` : ''}`, `  repro: ${rel(dir)}  screenshot: ${rel(path.join(dir, 'failure.png'))}  (fz replay ${rel(dir)})`);
        cases.push({ name: n, classname: cls, ms: o.ms, flaky, failure: { message: `${o.failure.invariant}: ${o.failure.message}`, body: `repro: ${rel(dir)}` } });
        if (annotate) lines.push(annotation('error', `fz check ${n}${flaky ? ' (flaky)' : ''}`, `${o.failure.message}\nrepro: ${rel(dir)}`));
        if (!v['no-shrink'] && o.actions.length > 1) {
          const r = await shrink(runners, doc, o.actions, o.failure.key ?? failureKey(o.failure), cfg.fuzz.shrink, undefined, false, vp, 'follow', prof);
          fs.writeFileSync(path.join(dir, 'shrunk.json'), JSON.stringify({ doc, setup: o.setup, actions: r.actions }, null, 2));
          fs.writeFileSync(path.join(dir, 'shrunk.sh'), scriptOf(o.setup, r.actions, o.failure.invariant, vp));
          if (r.actions.length < o.actions.length) lines.push(`  shrunk ${o.actions.length} -> ${r.actions.length}: ${r.actions.map((a) => displayLine(a)).join(' ; ')}`);
        }
      }
    } finally {
      await close();
    }
  }
  lines.push(`${total - failed}/${total} checks passed`);
  if (v.junit) writeJunit(String(v.junit), 'fz checks', cases);
  const cov = mergeCoverage(covs);
  emitCoverage(cfg, cov, (v['coverage-out'] as string | undefined) ?? path.join(cfg.root, '.fz', 'coverage-checks.json'));
  return { ok: failed === 0, text: lines.join('\n'), data, errors: failed ? [`${failed} check(s) failed`] : [] };
}

const checkDoc = (cfg: Cfg, c: Cfg['checks'][string]) => c.doc ?? (c.profile ? cfg.profiles[c.profile]?.doc : undefined) ?? cfg.fuzz.doc;

/** `fz corpus`: what the guided-fuzzing corpus holds, where it came from, what went stale. */
function corpusCmd(cfg: Cfg, args: string[]): Result {
  const { values: v } = parseArgs({ args, options: { prune: { type: 'boolean' }, json: { type: 'boolean' } }, strict: true });
  const dir = path.join(cfg.root, '.fz', 'corpus');
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.json')) : [];
  if (!files.length) return { ok: true, text: `no corpus yet (${rel(dir)}); fz fuzz builds one`, data: [] };
  const rows = files.map((f) => {
    const c = new Corpus(path.join(dir, f));
    const pruned = v.prune && c.load.status === 'loaded' ? c.prune() : 0;
    if (pruned) c.save();
    return { ...c.stats(), file: f, load: c.load, pruned };
  });
  const text = rows.map((r) => r.load.status === 'incompatible' ? `${r.file}: ${r.load.detail}` : `${r.file}: ${r.entries} prefixes (${r.usable} usable, ${r.stale} stale${r.pruned ? `, ${r.pruned} pruned` : ''}), ${r.replays} replays, milestones ${r.milestones.join(' ') || '-'}, from ${r.source || '?'}`).join('\n');
  return { ok: true, text, data: rows };
}

/** Merge coverage files (CI shards, fuzz + checks) and judge requirements on the whole. */
function coverageCmd(cfg: Cfg, args: string[]): Result {
  const { values: v, positionals } = parseArgs({ args, options: { require: { type: 'string', multiple: true }, out: { type: 'string' }, json: { type: 'boolean' } }, allowPositionals: true, strict: true });
  const files = positionals.length ? positionals : [path.join(cfg.root, '.fz', 'coverage.json')].filter((f) => fs.existsSync(f));
  if (!files.length) throw new Error('coverage [files...]: no .fz/coverage.json yet; run fz fuzz first');
  const cov = mergeCoverage(files.map(readCoverage));
  if (v.out) emitCoverage(cfg, cov, String(v.out));
  const reqs = [...cfg.fuzz.require, ...listOpt(v.require)];
  const unmet = unmetRequirements(cov, reqs);
  const text = formatCoverage(cov, defined(cfg)) + (unmet.length ? `\nFAIL coverage requirements not met:\n${unmet.map((u) => `  ${u}`).join('\n')}` : reqs.length ? `\nok: ${reqs.length} requirement${reqs.length > 1 ? 's' : ''} met` : '');
  return { ok: !unmet.length, text, data: { coverage: cov, unmet }, errors: unmet };
}

export async function runLocal(name: string, args: string[], configFile: string): Promise<Result> {
  try {
    const cfg = await loadConfig(configFile);
    if (name === 'checks') return await checks(cfg, args);
    if (name === 'fuzz') return await fuzz(cfg, args);
    if (name === 'replay') return await replay(cfg, args);
    if (name === 'coverage') return coverageCmd(cfg, args);
    if (name === 'corpus') return corpusCmd(cfg, args);
    if (name === 'check-prod') return checkProd(cfg);
    if (name === 'export') { const { exportRepro } = await import('./export.ts'); return exportRepro(cfg, args); }
    if (name === 'doctor') { const { doctor } = await import('./doctor.ts'); return await doctor(cfg, args); }
  } catch (e) {
    return { ok: false, text: `error: ${(e as Error).message}`, errors: [(e as Error).message] };
  }
  return { ok: false, text: `unknown local command ${name}`, errors: [name] };
}

/** Sharing one non-isolated backend between workers lets them reset each other's data. */
export function workerIsolationError(cfg: Pick<Cfg, 'app' | 'fuzz'>, n: number): string | null {
  const nURLs = cfg.fuzz.workerBaseURLs?.length ?? 0;
  if (n <= 1 || cfg.app.isolated || nURLs >= n) return null;
  return nURLs
    ? `--workers ${n} but only ${nURLs} fuzz.workerBaseURLs and the app adapter is not isolated: workers would share (and reset) one backend. Add URLs, lower --workers, or make the adapter tenant-isolated.`
    : `--workers ${n} needs isolated backend state: set isolated: true on the app adapter (tenant-scoped login/seed/reset), or fuzz.workerBaseURLs (one app instance per worker)`;
}

/** What a green run CAN cover given the config (switched on/off and why). `coverage.json` says what it DID. */
export function coverage(cfg: Cfg): { on: string[]; off: string[] } {
  const on: string[] = ['no-errors', 'xss-canary', 'overlay-hygiene'];
  const off: string[] = [];
  const ed = !!cfg.editor;
  (ed ? on : off).push(ed ? 'editor-check' : 'editor-check, undo/redo (no editor adapter)');
  if (ed) on.push('undo/redo');
  if (cfg.layout.checks.length) on.push(`layout(${cfg.layout.checks.length})`); else off.push('layout (layout.checks empty)');
  const persisted = [ed ? 'editor' : '', ...cfg.fuzz.persist.map((p) => (typeof p === 'string' ? p : p.name))].filter(Boolean);
  if (!cfg.app.settle) off.push('round-trip (app adapter has no settle())');
  else if (!persisted.length) off.push('round-trip (no editor adapter and no fuzz.persist targets: saves are never compared)');
  else on.push(`round-trip(${persisted.join(', ')})`);
  const perf = Object.entries(cfg.perf).filter(([, v]) => v !== undefined).map(([k]) => k);
  if (perf.length) on.push(`perf(${perf.join(',')})`); else off.push('perf (no budgets)');
  const invs = Object.keys(cfg.invariants ?? {});
  if (invs.length) on.push(`state invariants: ${invs.length}`);
  const checks = Object.entries(cfg.checks);
  if (checks.length) on.push(`outcome checks: ${checks.length} (${checks.filter(([, c]) => c.fuzz).length} in fuzz pool)`);
  if (!checks.length && !invs.length) off.push('outcome checks + state invariants (none defined: green means "nothing crashed", not "right result")');
  if (cfg.fuzz.weights.fault) on.push('fault-injection'); else off.push('fault-injection (weights.fault = 0)');
  return { on, off };
}

export const coverageLine = (cfg: Cfg) => {
  const c = coverage(cfg);
  return `checks: ${c.on.join(', ')}${c.off.length ? `\noff: ${c.off.join('; ')}` : ''}`;
};
