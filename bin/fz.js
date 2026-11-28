#!/usr/bin/env node
// Entry point. core/ is plain .ts run natively by Node's type stripping.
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
// Silence the type-stripping ExperimentalWarning only.
process.removeAllListeners('warning');
process.on('warning', (w) => { if (w.name !== 'ExperimentalWarning') console.warn(w); });
await import('../core/cli.ts');
