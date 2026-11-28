// Commands that run in the CLI process: fuzz, replay, check-prod.
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import { loadConfig } from './config.ts';
import { Session, type Result, type Cfg } from './session.ts';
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

async function fuzz(cfg: Cfg, args: string[]): Promise<Result> {
  const { values: v } = parseArgs({ args, options: { steps: { type: 'string' }, seed: { type: 'string' }, doc: { type: 'string' }, 'no-shrink': { type: 'boolean' }, runs: { type: 'string' }, json: { type: 'boolean' } }, strict: true });
  const steps = Number(v.steps ?? cfg.fuzz.steps);
  const seed0 = Number(v.seed ?? cfg.fuzz.seed);
  const runs = Number(v.runs ?? 1);
  const doc = String(v.doc ?? cfg.fuzz.doc);
  const s = new Session(cfg);
  await s.start();
  const runner = new Runner(s);
  const lines: string[] = [];
  try {
    for (let k = 0; k < runs; k++) {
      const seed = seed0 + k;
      const o = await runner.run({ doc, gen: { rng: new Rng(seed), steps } });
      const logFile = path.join(cfg.root, '.fz', 'runs', `seed-${seed}.log`);
      fs.mkdirSync(path.dirname(logFile), { recursive: true });
      fs.writeFileSync(logFile, o.actions.map(toLine).join('\n') + '\n');
      const head = `seed=${seed} steps=${steps} actions=${o.actions.length} skipped=${o.skipped.length} ${o.ms}ms log=${rel(logFile)}`;
      if (!o.failure) { lines.push(`ok ${head}`); continue; }
      lines.push(summary(o), head);
      const meta = { seed, doc, stepBudget: steps, baseURL: cfg.baseURL };
      const dir = writeRepro(cfg, meta, o);
      lines.push(`repro: ${rel(dir)}`);
      let shrunk = o.actions;
      if (!v['no-shrink']) {
        const t = Date.now();
        const r = await shrink(runner, doc, o.actions, o.failure.invariant, cfg.fuzz.shrink, (n, len) => { if (process.stderr.isTTY) process.stderr.write(`\rshrink run ${n}: ${len} actions   `); });
        if (process.stderr.isTTY) process.stderr.write('\n');
        shrunk = r.actions;
        fs.writeFileSync(path.join(dir, 'shrunk.json'), JSON.stringify({ doc, setup: o.setup, actions: shrunk }, null, 2));
        fs.writeFileSync(path.join(dir, 'shrunk.sh'), scriptOf(o.setup, shrunk, o.failure.invariant));
        if (r.outcome?.screenshot) fs.writeFileSync(path.join(dir, 'shrunk-failure.png'), r.outcome.screenshot);
        if (r.outcome?.failure) fs.writeFileSync(path.join(dir, 'shrunk-invariant.txt'), `${r.outcome.failure.invariant} at step ${r.outcome.failure.step}\n${r.outcome.failure.message}\n`);
        lines.push(`shrunk ${o.actions.length} -> ${shrunk.length} actions in ${r.runs} runs (${Math.round((Date.now() - t) / 1000)}s):`, ...shrunk.map((a) => `  fz ${toLine(a)}`));
      }
      lines.push(`replay: fz replay ${rel(dir)}`);
      return { ok: false, text: lines.join('\n'), data: { seed, failure: o.failure, repro: rel(dir), actions: o.actions.map(toLine), shrunk: shrunk.map(toLine), skipped: o.skipped }, errors: [summary(o)], screenshot: rel(path.join(dir, 'failure.png')) };
    }
    return { ok: true, text: lines.join('\n'), data: { runs: lines } };
  } finally {
    await s.close();
  }
}

async function replay(cfg: Cfg, args: string[]): Promise<Result> {
  const { values: v, positionals } = parseArgs({ args, options: { full: { type: 'boolean' }, json: { type: 'boolean' } }, allowPositionals: true, strict: true });
  const dir = positionals[0];
  if (!dir || !fs.existsSync(path.join(dir, 'actions.json'))) throw new Error('replay <repro-dir> (containing actions.json)');
  const file = !v.full && fs.existsSync(path.join(dir, 'shrunk.json')) ? 'shrunk.json' : 'actions.json';
  const rec = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
  const meta = JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'), 'utf8'));
  const s = new Session(cfg);
  await s.start();
  try {
    const o = await new Runner(s).run({ doc: rec.doc, actions: rec.actions });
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
    await s.close();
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
