#!/usr/bin/env node
// Pack fz WITHOUT the bundled browser (~1MB instead of ~79MB) for consumers whose CI already
// manages browsers: fz then launches Playwright's Chromium (`npx playwright install chromium`)
// or FZ_CHROMIUM. Writes fz-lean-<version>.tgz next to package.json.
//   npm run build && node scripts/pack-lean.mjs
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pj = path.join(root, 'package.json');
const orig = fs.readFileSync(pj, 'utf8');
const pkg = JSON.parse(orig);
try {
  pkg.files = pkg.files.filter((f) => !f.startsWith('vendor/'));
  fs.writeFileSync(pj, JSON.stringify(pkg, null, 2) + '\n');
  const out = execFileSync('npm', ['pack', '--ignore-scripts', '--json'], { cwd: root, encoding: 'utf8' });
  const [{ filename, size }] = JSON.parse(out);
  const lean = `fz-lean-${pkg.version}.tgz`;
  fs.renameSync(path.join(root, filename), path.join(root, lean));
  console.log(`${lean} (${(size / 1e6).toFixed(1)}MB, no bundled browser)`);
} finally {
  fs.writeFileSync(pj, orig);
}
