#!/usr/bin/env node
// Maintainer tool: pack a Chrome for Testing headless-shell directory into
// vendor/chromium/<platform>/ as brotli-compressed tar chunks (< 50MB each).
//
//   node scripts/vendor-chromium.mjs <chrome-headless-shell-dir> [--platform linux-x64]
//
// Use the build Playwright pins (node_modules/playwright-core/browsers.json,
// "chromium-headless-shell"), e.g. from `npx playwright install chromium-headless-shell`
// (~/.cache/ms-playwright/chromium_headless_shell-<rev>/chrome-headless-shell-linux64).
// Needs `tar` at pack time only; fz unpacks with pure Node.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const src = args.find((a) => !a.startsWith('--'));
const pi = args.indexOf('--platform');
const platform = pi >= 0 ? args[pi + 1] : `${process.platform}-${process.arch}`;
if (!src || !fs.existsSync(path.join(src, 'chrome-headless-shell'))) {
  console.error('usage: vendor-chromium.mjs <dir containing chrome-headless-shell> [--platform linux-x64]');
  process.exit(1);
}
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'vendor', 'chromium', platform);
const version = execFileSync(path.join(src, 'chrome-headless-shell'), ['--version'], { encoding: 'utf8' }).trim().replace(/^.*?(\d+\.\d+\.\d+\.\d+).*$/, '$1');
const pw = JSON.parse(fs.readFileSync(path.join(root, 'node_modules', 'playwright-core', 'browsers.json'), 'utf8'));
const pin = pw.browsers.find((b) => b.name === 'chromium-headless-shell');
if (pin.browserVersion !== version) console.warn(`warning: Playwright pins ${pin.browserVersion}, packing ${version}`);

const tar = execFileSync('tar', ['-cf', '-', '-C', src, '--owner=0', '--group=0', '--numeric-owner', '--sort=name', '--exclude=*.real', '.'], { maxBuffer: 1 << 30 });
console.error(`tar ${(tar.length / 1e6).toFixed(0)}MB; compressing (brotli q11, a few minutes)...`);
const br = zlib.brotliCompressSync(tar, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11, [zlib.constants.BROTLI_PARAM_LGWIN]: 24, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: tar.length } });
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
const CHUNK = 45 * 1024 * 1024;
const parts = [];
for (let i = 0, o = 0; o < br.length; i++, o += CHUNK) {
  const name = `chrome-headless-shell.tar.br.${String(i).padStart(3, '0')}`;
  fs.writeFileSync(path.join(out, name), br.subarray(o, o + CHUNK));
  parts.push(name);
}
const manifest = { version, revision: pin.revision, executable: 'chrome-headless-shell', parts, sha256: crypto.createHash('sha256').update(br).digest('hex') };
fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
for (const f of ['LICENSE.headless_shell', 'ABOUT']) if (fs.existsSync(path.join(src, f))) fs.copyFileSync(path.join(src, f), path.join(out, f));
console.error(`wrote ${parts.length} parts (${(br.length / 1e6).toFixed(1)}MB) to ${path.relative(root, out)}`);
