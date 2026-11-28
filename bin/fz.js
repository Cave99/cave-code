#!/usr/bin/env node
// Entry point. Installed as a package (node_modules), fz runs its compiled JS build; in a
// source checkout it runs core/*.ts directly. Either way the app's fuzz.config.ts is
// TypeScript, so Node's type stripping must be on.
import { existsSync } from 'node:fs';
// Quiet Node's notices about running TypeScript (type stripping, and a fuzz.config.ts in a
// package without "type": "module"); real warnings still print.
const QUIET = new Set(['ExperimentalWarning', 'MODULE_TYPELESS_PACKAGE_JSON']);
process.removeAllListeners('warning');
process.on('warning', (w) => { if (!QUIET.has(w.name) && !QUIET.has(w.code)) console.warn(w); });

const [maj, min] = process.versions.node.split('.').map(Number);
if (maj < 22 || (maj === 22 && min < 6)) {
  console.error(`fz needs Node >= 22.6 (found ${process.versions.node}); 22.18+ recommended.`);
  process.exit(1);
}
if (!process.features.typescript && !process.env.FZ_TS_REEXEC) {
  // Node 22.6-22.17: type stripping exists but is behind a flag. Re-exec once with it.
  const { spawnSync } = await import('node:child_process');
  const r = spawnSync(process.execPath, ['--experimental-strip-types', '--disable-warning=ExperimentalWarning', ...process.argv.slice(1)], { stdio: 'inherit', env: { ...process.env, FZ_TS_REEXEC: '1' } });
  process.exit(r.status ?? 1);
}
const compiled = new URL('../dist/core/cli.js', import.meta.url);
if (import.meta.url.includes('/node_modules/') && existsSync(compiled)) await import(compiled.href);
else await import('../core/cli.ts');
