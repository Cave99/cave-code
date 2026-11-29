// Thin client. Daemon commands go over localhost HTTP (~tens of ms);
// fuzz/replay/check-prod/init run in-process. Never imports Playwright itself
// for daemon commands.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { COMMANDS, commandHelp, helpJSON, helpText } from './spec.ts';
import { findConfig, loadConfig } from './config.ts';
import type { Envelope } from './types.ts';

let argv = process.argv.slice(2);
const json = argv.includes('--json');
// --session <id> / FZ_SESSION: isolated browser context + backend tenant per agent.
let session = process.env.FZ_SESSION || 'default';
const si = argv.indexOf('--session');
if (si >= 0) { session = argv[si + 1] ?? ''; argv = [...argv.slice(0, si), ...argv.slice(si + 2)]; }
// --tenant <id> / FZ_TENANT: backend tenant for a new session. Sessions sharing one see each other's data.
let tenant = process.env.FZ_TENANT || undefined;
const ti = argv.indexOf('--tenant');
if (ti >= 0) { tenant = argv[ti + 1] ?? ''; argv = [...argv.slice(0, ti), ...argv.slice(ti + 2)]; }
// --profile <name> / FZ_PROFILE: the role/account state a new session plays (config `profiles`).
let profile = process.env.FZ_PROFILE || undefined;
const pi = argv.indexOf('--profile');
// fuzz/checks take --profile themselves (a list); elsewhere it selects the session's profile.
const localProfile = ['fuzz', 'checks'].includes(argv.find((a) => !a.startsWith('-')) ?? '');
if (pi >= 0 && !localProfile) { profile = argv[pi + 1] ?? ''; argv = [...argv.slice(0, pi), ...argv.slice(pi + 2)]; }
const name = argv.find((a) => !a.startsWith('-'));

function emit(env: Envelope, text: string) {
  if (json) process.stdout.write(JSON.stringify(env) + '\n');
  else process.stdout.write(text + (env.screenshot && !text.includes(env.screenshot) ? `\nscreenshot: ${env.screenshot}` : '') + '\n');
  process.exitCode = env.ok ? 0 : 1;
}
const fail = (msg: string) => emit({ ok: false, command: name ?? '', data: null, errors: [msg] }, `error: ${msg}`);

/** Node 22.6-22.17 needs the flag; 22.18+ strips types by default. */
export const tsFlags = (process.features as { typescript?: string }).typescript && !process.env.FZ_TS_REEXEC ? [] : ['--experimental-strip-types'];

async function daemonAddr(stateFile: string): Promise<string | null> {
  if (!fs.existsSync(stateFile)) return null;
  const { port } = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
  const base = `http://127.0.0.1:${port}`;
  try { await fetch(base + '/health'); return base; } catch { fs.rmSync(stateFile, { force: true }); return null; }
}

async function ensureDaemon(configFile: string, stateFile: string, headed = false): Promise<string> {
  const have = await daemonAddr(stateFile);
  if (have) return have;
  const root = path.dirname(configFile);
  fs.mkdirSync(path.dirname(stateFile), { recursive: true });
  // Concurrent first calls from parallel agents: one spawns, the rest wait for it.
  const lock = path.join(root, '.fz', 'daemon.lock');
  let owner = false;
  try { fs.writeFileSync(lock, String(process.pid), { flag: 'wx' }); owner = true; } catch {
    if (Date.now() - fs.statSync(lock).mtimeMs > 20000) { fs.rmSync(lock, { force: true }); return ensureDaemon(configFile, stateFile, headed); }
  }
  if (owner) {
    const log = fs.openSync(path.join(root, '.fz', 'daemon.log'), 'a');
    // daemon.ts in a source checkout, daemon.js in the installed (compiled) package.
    const self = fileURLToPath(import.meta.url);
    const script = path.join(path.dirname(self), `daemon${path.extname(self)}`);
    spawn(process.execPath, [...tsFlags, '--disable-warning=ExperimentalWarning', '--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', script, configFile, headed ? '--headed' : ''], { detached: true, stdio: ['ignore', log, log], cwd: root }).unref();
  }
  try {
    for (let i = 0; i < 200; i++) {
      await new Promise((r) => setTimeout(r, 100));
      const a = await daemonAddr(stateFile);
      if (a) return a;
    }
  } finally {
    if (owner) fs.rmSync(lock, { force: true });
  }
  throw new Error('daemon failed to start; see .fz/daemon.log');
}

async function main() {
  if (!/^[\w-]{1,64}$/.test(session)) return fail(`bad session id ${JSON.stringify(session)} (letters, digits, - _)`);
  if (tenant !== undefined && !/^[\w-]{1,64}$/.test(tenant)) return fail(`bad tenant ${JSON.stringify(tenant)} (letters, digits, - _)`);
  if (name === 'init') {
    const { init } = await import('./init.ts');
    const r = init(argv.slice(argv.indexOf(name) + 1));
    return emit({ ok: r.ok, command: name, data: r.data ?? null, errors: r.errors ?? [] }, r.text);
  }
  let configFile: string;
  try { configFile = findConfig(); } catch (e) { return fail(`${(e as Error).message}. Run \`fz init\` to create one.`); }
  const stateFile = path.join(path.dirname(configFile), '.fz', 'daemon.json');
  if (!name || name === 'help') {
    const cfg = await loadConfig(configFile);
    return emit({ ok: true, command: 'help', data: helpJSON(cfg.macros), errors: [] }, helpText(cfg.macros));
  }
  const spec = COMMANDS.find((c) => c.name === name);
  if (spec && argv.includes('--help')) {
    return emit({ ok: true, command: name, data: spec, errors: [] }, commandHelp(name)!);
  }
  if (spec?.local) {
    if (name === 'config') {
      const cfg = await loadConfig(configFile);
      const { coverage } = await import('./local.ts');
      const show = { coverage: coverage(cfg), baseURL: cfg.baseURL, app: { name: cfg.app.name, isolated: !!cfg.app.isolated }, editor: cfg.editor?.name ?? null, viewports: cfg.viewports, fuzz: cfg.fuzz, layout: cfg.layout, perf: cfg.perf, allowlist: cfg.allowlist, checks: Object.keys(cfg.checks), macros: Object.keys(cfg.macros).filter((m) => !cfg.checks[m]), dirs: { fixtures: path.relative(cfg.root, cfg.fixturesDir), flows: path.relative(cfg.root, cfg.flowsDir), repro: path.relative(cfg.root, cfg.reproDir) } };
      return emit({ ok: true, command: name, data: show, errors: [] }, JSON.stringify(show, null, 1).replace(/\n\s*/g, ' '));
    }
    if (name === 'start') { const a = await ensureDaemon(configFile, stateFile, argv.includes('--headed')); return emit({ ok: true, command: name, data: { addr: a }, errors: [] }, `daemon ${a}`); }
    if (name === 'stop') {
      const a = await daemonAddr(stateFile);
      if (!a) return emit({ ok: true, command: name, data: null, errors: [] }, 'not running');
      const r = await (await fetch(`${a}/stop?${argv.includes('--all') ? 'all=1' : `session=${session}`}`)).json();
      return emit({ ok: true, command: name, data: null, errors: [] }, r.text);
    }
    const { runLocal } = await import('./local.ts');
    const r = await runLocal(name, argv.slice(argv.indexOf(name) + 1), configFile);
    return emit({ ok: r.ok, command: name, data: r.data ?? null, errors: r.errors ?? [], ...(r.screenshot ? { screenshot: r.screenshot } : {}) }, r.text);
  }
  const addr = await ensureDaemon(configFile, stateFile);
  const cmdArgv = [name, ...argv.slice(argv.indexOf(name) + 1)];
  const res = await fetch(addr + '/run', { method: 'POST', body: JSON.stringify({ argv: cmdArgv, session, tenant, profile }) });
  const r = await res.json();
  emit({ ok: r.ok, command: name, data: r.data ?? null, errors: r.errors ?? [], ...(r.screenshot ? { screenshot: r.screenshot } : {}) }, r.text);
}

main().catch((e) => fail(String(e.message ?? e)));
