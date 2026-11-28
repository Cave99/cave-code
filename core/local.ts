// Commands that run in the CLI process: fuzz, replay, check-prod.
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import { loadConfig } from './config.ts';
import { Session, launch, type Result, type Cfg } from './session.ts';
import { Runner, shrink, type RunOutcome } from './fuzz.ts';
import { Rng } from './rng.ts';
import { toLine } from './shell.ts';
import { formatErrors } from './errors.ts';

const rel = (p: string) => path.relative(process.cwd(), p) || '.';
const stamp = () => new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);

function writeRepro(cfg: Cfg, meta: Record<string, unknown>, o: RunOutcome): string {
  const dir = path.join(cfg.reproDir, `${stamp()}-seed${meta.seed}`);
  fs.mkdirSync(dir, { recursive: true });
  const w = (f: string, d: string | Buffer) => fs.writeFileSync(path.join(dir, f), d);
  w('meta.json', JSON.stringify({ ...meta, failure: o.failure, steps: o.actions.length, createdAt: new Date().toISOString() }, null, 2));
  w('actions.json', JSON.stringify({ doc: meta.doc, setup: o.setup, actions: o.actions }, null, 2));
  w('actions.sh', scriptOf(o.setup, o.actions, o.failure!.invariant));
  w('invariant.txt', `${o.failure!.invariant} at step ${o.failure!.step}\n${o.failure!.message}\n`);
  w('state-before.json', JSON.stringify(o.stateBefore ?? null, null, 2));
  w('state-after.json', JSON.stringify(o.stateAfter ?? null, null, 2));
  w('errors.json', JSON.stringify(o.errors ?? [], null, 2));
  if (o.screenshot) w('failure.png', o.screenshot);
  return dir;
}

function scriptOf(setup: string[][], actions: string[][], inv: string) {
  return ['#!/bin/sh', `# expected failure: ${inv}. Run each line, then: fz check`, 'set -e', ...setup.map((a) => `fz ${toLine(a)}`), ...actions.map((a) => `fz ${toLine(a)}`), 'fz check', ''].join('\n');
}

function summary(o: RunOutcome): string {
  const f = o.failure!;
  return `FAIL ${f.invariant} at step ${f.step}/${o.actions.length}: ${f.message}`;
}

/** One Chromium, N isolated workers. Each gets its own context and backend tenant (or base URL). */
async function pool(cfg: Cfg, n: number, tag: string) {
  if (n > 1 && !cfg.app.isolated && !cfg.fuzz.workerBaseURLs?.length) {
    throw new Error(`--workers ${n} needs isolated backend state: set isolated: true on the app adapter (tenant-scoped login/seed/reset), or fuzz.workerBaseURLs (one app instance per worker)`);
  }
  const browser = await launch(cfg.headless);
  const urls = cfg.fuzz.workerBaseURLs;
  const runners: Runner[] = [];
  for (let i = 0; i < n; i++) {
    const s = new Session(cfg, { id: `${tag}-w${i}`, tenant: `${tag}-${process.pid}-w${i}`, baseURL: urls?.length ? urls[i % urls.length] : undefined });
    await s.start({ browser });
    runners.push(new Runner(s));
  }
  return { runners, close: () => browser.close().catch(() => {}) };
}

async function fuzz(cfg: Cfg, args: string[]): Promise<Result> {
  const { values: v } = parseArgs({ args, options: { steps: { type: 'string' }, seed: { type: 'string' }, doc: { type: 'string' }, 'no-shrink': { type: 'boolean' }, runs: { type: 'string' }, workers: { type: 'string' }, strict: { type: 'boolean' }, json: { type: 'boolean' } }, strict: true });
  const steps = Number(v.steps ?? cfg.fuzz.steps);
  const seed0 = Number(v.seed ?? cfg.fuzz.seed);
  const runs = Number(v.runs ?? 1);
  const doc = String(v.doc ?? cfg.fuzz.doc);
  const strict = !!v.strict || cfg.fuzz.strict;
  const workers = Math.max(1, Math.min(Number(v.workers ?? cfg.fuzz.workers), runs > 1 ? runs : 8));
  const { runners, close } = await pool(cfg, workers, 'fuzz');
  const lines: string[] = [];
  const t0 = Date.now();
  try {
    // Work queue of seeds; the lowest failing seed is reported so results don't depend on scheduling.
    const results = new Map<number, Awaited<ReturnType<Runner['run']>>>();
    let next = 0;
    let firstFail = Infinity;
    await Promise.all(runners.map(async (r) => {
      while (next < runs) {
        const k = next++;
        if (seed0 + k > firstFail) break;
        const o = await r.run({ doc, gen: { rng: new Rng(seed0 + k), steps }, strict });
        results.set(seed0 + k, o);
        if (o.failure) firstFail = Math.min(firstFail, seed0 + k);
      }
    }));
    for (const [seed, o] of [...results].sort((a, b) => a[0] - b[0])) {
      const logFile = path.join(cfg.root, '.fz', 'runs', `seed-${seed}.log`);
      fs.mkdirSync(path.dirname(logFile), { recursive: true });
      fs.writeFileSync(logFile, o.actions.map(toLine).join('\n') + '\n');
      const head = `seed=${seed} steps=${steps} actions=${o.actions.length} skipped=${o.skipped.length} ${o.ms}ms log=${rel(logFile)}`;
      if (!o.failure) { lines.push(`ok ${head}`); continue; }
      lines.push(summary(o), head);
      const meta = { seed, doc, stepBudget: steps, baseURL: cfg.baseURL, strict };
      const dir = writeRepro(cfg, meta, o);
      lines.push(`repro: ${rel(dir)}`);
      let shrunk = o.actions;
      if (!v['no-shrink']) {
        const t = Date.now();
        const r = await shrink(runners, doc, o.actions, o.failure.invariant, cfg.fuzz.shrink, (n, len) => { if (process.stderr.isTTY) process.stderr.write(`\rshrink run ${n}: ${len} actions   `); }, strict);
        if (process.stderr.isTTY) process.stderr.write('\n');
        shrunk = r.actions;
        fs.writeFileSync(path.join(dir, 'shrunk.json'), JSON.stringify({ doc, setup: o.setup, actions: shrunk }, null, 2));
        fs.writeFileSync(path.join(dir, 'shrunk.sh'), scriptOf(o.setup, shrunk, o.failure.invariant));
        if (r.outcome?.screenshot) fs.writeFileSync(path.join(dir, 'shrunk-failure.png'), r.outcome.screenshot);
        if (r.outcome?.failure) fs.writeFileSync(path.join(dir, 'shrunk-invariant.txt'), `${r.outcome.failure.invariant} at step ${r.outcome.failure.step}\n${r.outcome.failure.message}\n`);
        lines.push(`shrunk ${o.actions.length} -> ${shrunk.length} actions in ${r.runs} runs x${runners.length} workers (${Math.round((Date.now() - t) / 1000)}s):`, ...shrunk.map((a) => `  fz ${toLine(a)}`));
      }
      lines.push(`replay: fz replay ${rel(dir)}`);
      return { ok: false, text: lines.join('\n'), data: { seed, failure: o.failure, repro: rel(dir), actions: o.actions.map(toLine), shrunk: shrunk.map(toLine), skipped: o.skipped }, errors: [summary(o)], screenshot: rel(path.join(dir, 'failure.png')) };
    }
    if (runs > 1) lines.push(`${runs} seeds x ${steps} steps, ${workers} worker${workers > 1 ? 's' : ''}, ${Math.round((Date.now() - t0) / 100) / 10}s`);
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
  const { runners, close } = await pool(cfg, 1, 'replay');
  try {
    const o = await runners[0].run({ doc: rec.doc, actions: rec.actions, strict: !!v.strict || !!meta.strict });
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
