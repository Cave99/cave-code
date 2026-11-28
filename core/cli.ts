// Thin client. Daemon commands go over localhost HTTP (~tens of ms);
// fuzz/replay/check-prod run in-process. Never imports Playwright itself
// for daemon commands.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { COMMANDS, helpJSON, helpText } from './spec.ts';
import { findConfig, loadConfig } from './config.ts';
import type { Envelope } from './types.ts';

const argv = process.argv.slice(2);
const json = argv.includes('--json');
const name = argv.find((a) => !a.startsWith('-'));

function emit(env: Envelope, text: string) {
  if (json) process.stdout.write(JSON.stringify(env) + '\n');
  else process.stdout.write(text + (env.screenshot && !text.includes(env.screenshot) ? `\nscreenshot: ${env.screenshot}` : '') + '\n');
  process.exitCode = env.ok ? 0 : 1;
}

const configFile = findConfig();
const root = path.dirname(configFile);
const stateFile = path.join(root, '.fz', 'daemon.json');

async function daemonAddr(): Promise<string | null> {
  if (!fs.existsSync(stateFile)) return null;
  const { port } = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
  const base = `http://127.0.0.1:${port}`;
  try { await fetch(base + '/health'); return base; } catch { fs.rmSync(stateFile, { force: true }); return null; }
}

async function ensureDaemon(headed = false): Promise<string> {
  const have = await daemonAddr();
  if (have) return have;
  fs.mkdirSync(path.dirname(stateFile), { recursive: true });
  const log = fs.openSync(path.join(root, '.fz', 'daemon.log'), 'a');
  const script = path.join(path.dirname(fileURLToPath(import.meta.url)), 'daemon.ts');
  spawn(process.execPath, ['--disable-warning=ExperimentalWarning', script, configFile, headed ? '--headed' : ''], { detached: true, stdio: ['ignore', log, log], cwd: root }).unref();
  for (let i = 0; i < 150; i++) {
    await new Promise((r) => setTimeout(r, 100));
    const a = await daemonAddr();
    if (a) return a;
  }
  throw new Error('daemon failed to start; see .fz/daemon.log');
}

async function main() {
  if (!name || (argv.includes('--help') && name === undefined) || name === 'help') {
    const cfg = await loadConfig(configFile);
    return emit({ ok: true, command: 'help', data: helpJSON(cfg.macros), errors: [] }, helpText(cfg.macros));
  }
  const spec = COMMANDS.find((c) => c.name === name);
  if (spec?.local) {
    if (name === 'start') { const a = await ensureDaemon(argv.includes('--headed')); return emit({ ok: true, command: name, data: { addr: a }, errors: [] }, `daemon ${a}`); }
    if (name === 'stop') {
      const a = await daemonAddr();
      if (a) await fetch(a + '/stop').catch(() => {});
      return emit({ ok: true, command: name, data: null, errors: [] }, a ? 'stopped' : 'not running');
    }
    const { runLocal } = await import('./local.ts');
    const r = await runLocal(name, argv.slice(argv.indexOf(name) + 1), configFile);
    return emit({ ok: r.ok, command: name, data: r.data ?? null, errors: r.errors ?? [], ...(r.screenshot ? { screenshot: r.screenshot } : {}) }, r.text);
  }
  const addr = await ensureDaemon();
  const cmdArgv = [name, ...argv.slice(argv.indexOf(name) + 1)];
  const res = await fetch(addr + '/run', { method: 'POST', body: JSON.stringify({ argv: cmdArgv }) });
  const r = await res.json();
  emit({ ok: r.ok, command: name, data: r.data ?? null, errors: r.errors ?? [], ...(r.screenshot ? { screenshot: r.screenshot } : {}) }, r.text);
}

main().catch((e) => emit({ ok: false, command: name ?? '', data: null, errors: [String(e.message ?? e)] }, `error: ${e.message ?? e}`));
