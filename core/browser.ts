// Browser resolution. fz ships its own Chromium (Chrome for Testing headless shell, the exact
// build Playwright pins) in vendor/chromium/<platform>/ as brotli-compressed tar chunks, so a
// clone or an installed package runs with no download and no `playwright install`.
// First use unpacks it (pure Node: zlib brotli + a streaming tar reader, no system tools).
// Firefox and WebKit are optional extras that still come from `npx playwright install`.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

export type BrowserName = 'chromium' | 'firefox' | 'webkit';
export const BROWSERS: BrowserName[] = ['chromium', 'firefox', 'webkit'];

export interface VendorManifest {
  /** Chrome for Testing version, e.g. 153.0.8010.12. */
  version: string;
  /** Playwright browser revision this matches. */
  revision: string;
  /** Executable path inside the archive. */
  executable: string;
  /** Chunk files (each < 50MB so git hosts accept them), concatenated in order. */
  parts: string[];
  /** sha256 of the concatenated compressed archive. */
  sha256: string;
}

export const platformKey = () => `${process.platform}-${process.arch}`;

/** Package root: the nearest ancestor of this module with vendor/ or fz's package.json. */
export function packageRoot(from = path.dirname(fileURLToPath(import.meta.url))): string {
  for (let d = from; ; d = path.dirname(d)) {
    if (fs.existsSync(path.join(d, 'vendor', 'chromium'))) return d;
    const pj = path.join(d, 'package.json');
    if (fs.existsSync(pj)) { try { if (JSON.parse(fs.readFileSync(pj, 'utf8')).name === 'fz') return d; } catch { /* keep looking */ } }
    if (path.dirname(d) === d) return from;
  }
}

export function vendorDir(root = packageRoot()) {
  return path.join(root, 'vendor', 'chromium', platformKey());
}

export function readManifest(dir = vendorDir()): VendorManifest | null {
  const f = path.join(dir, 'manifest.json');
  return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null;
}

/** Where the bundled browser unpacks: next to the archive if writable, else the user cache. */
function extractRoot(dir: string, m: VendorManifest): string[] {
  const tag = `chromium-${m.version}-${m.sha256.slice(0, 8)}`;
  return [path.join(dir, '.extracted', tag), path.join(process.env.XDG_CACHE_HOME || path.join(os.homedir(), '.cache'), 'fz', tag)];
}

/** Resolve the Chromium executable fz will launch, unpacking the bundled one on first use. */
export async function chromiumExecutable(): Promise<{ path: string | undefined; source: string }> {
  if (process.env.FZ_CHROMIUM) return { path: process.env.FZ_CHROMIUM, source: 'FZ_CHROMIUM' };
  if (process.env.FZ_BROWSER_SOURCE === 'playwright') return { path: undefined, source: 'playwright (FZ_BROWSER_SOURCE)' };
  const dir = vendorDir();
  const m = readManifest(dir);
  if (!m) return { path: undefined, source: `playwright (no bundled Chromium for ${platformKey()})` };
  for (const root of extractRoot(dir, m)) {
    const exe = path.join(root, m.executable);
    if (fs.existsSync(path.join(root, '.complete'))) return { path: exe, source: `bundled ${m.version}` };
    try {
      await unpack(dir, m, root);
      return { path: exe, source: `bundled ${m.version} (unpacked to ${root})` };
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EACCES' && (e as NodeJS.ErrnoException).code !== 'EROFS') throw e;
    }
  }
  throw new Error('could not unpack the bundled Chromium (no writable location); set FZ_CHROMIUM to a Chrome binary');
}

/** Concatenate the chunks, verify the hash, brotli-decompress and untar into `dest` atomically. */
export async function unpack(dir: string, m: VendorManifest, dest: string): Promise<void> {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const tmp = `${dest}.tmp-${process.pid}-${Date.now()}`;
  fs.mkdirSync(tmp, { recursive: true });
  try {
    const hash = crypto.createHash('sha256');
    const br = zlib.createBrotliDecompress();
    const tar = new TarExtractor(tmp);
    const done = new Promise<void>((res, rej) => {
      br.on('data', (c: Buffer) => { try { tar.write(c); } catch (e) { rej(e); br.destroy(); } });
      br.on('end', () => { try { tar.end(); res(); } catch (e) { rej(e); } });
      br.on('error', rej);
    });
    for (const p of m.parts) {
      const buf = fs.readFileSync(path.join(dir, p));
      hash.update(buf);
      if (!br.write(buf)) await new Promise((r) => br.once('drain', r));
    }
    br.end();
    await done;
    const got = hash.digest('hex');
    if (got !== m.sha256) throw new Error(`bundled Chromium is corrupt: sha256 ${got} != ${m.sha256} (git LFS pointer or a truncated checkout?)`);
    fs.writeFileSync(path.join(tmp, '.complete'), m.version + '\n');
    try { fs.renameSync(tmp, dest); } catch (e) {
      // Another process unpacked it first: theirs is as good as ours.
      if (!fs.existsSync(path.join(dest, '.complete'))) throw e;
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  } catch (e) {
    fs.rmSync(tmp, { recursive: true, force: true });
    throw e;
  }
}

/** Minimal streaming ustar/GNU tar reader: regular files, directories, symlinks, long names, pax (skipped). */
export class TarExtractor {
  private buf: Buffer = Buffer.alloc(0);
  private root: string;
  private cur: { fd: number | null; left: number; pad: number; kind: 'file' | 'skip' | 'longname'; acc?: Buffer[] } | null = null;
  private longName: string | null = null;
  private ended = false;
  constructor(root: string) { this.root = root; }

  write(chunk: Buffer) {
    this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : chunk;
    for (;;) {
      if (this.cur) {
        if (this.cur.left > 0) {
          if (!this.buf.length) return;
          const n = Math.min(this.cur.left, this.buf.length);
          const part = this.buf.subarray(0, n);
          if (this.cur.kind === 'file' && this.cur.fd !== null) fs.writeSync(this.cur.fd, part);
          else if (this.cur.kind === 'longname') this.cur.acc!.push(Buffer.from(part));
          this.buf = this.buf.subarray(n);
          this.cur.left -= n;
          if (this.cur.left > 0) return;
        }
        if (this.buf.length < this.cur.pad) return;
        this.buf = this.buf.subarray(this.cur.pad);
        if (this.cur.fd !== null) fs.closeSync(this.cur.fd);
        if (this.cur.kind === 'longname') this.longName = Buffer.concat(this.cur.acc!).toString('utf8').replace(/\0.*$/s, '');
        this.cur = null;
      }
      if (this.ended || this.buf.length < 512) return;
      const h = this.buf.subarray(0, 512);
      this.buf = this.buf.subarray(512);
      if (h.every((b) => b === 0)) { this.ended = true; return; }
      this.header(h);
    }
  }

  private header(h: Buffer) {
    const str = (o: number, n: number) => h.subarray(o, o + n).toString('utf8').replace(/\0.*$/s, '');
    const oct = (o: number, n: number) => parseInt(str(o, n).trim() || '0', 8);
    const type = String.fromCharCode(h[156] || 48);
    const prefix = str(345, 155);
    let name = this.longName ?? (prefix ? `${prefix}/${str(0, 100)}` : str(0, 100));
    this.longName = null;
    const size = oct(124, 12);
    const mode = oct(100, 8) & 0o777;
    const pad = (512 - (size % 512)) % 512;
    name = name.replace(/^\.\/?/, '');
    if (type === 'L') { this.cur = { fd: null, left: size, pad, kind: 'longname', acc: [] }; return; }
    if (type === 'x' || type === 'g') { this.cur = { fd: null, left: size, pad, kind: 'skip' }; return; }
    const out = path.resolve(this.root, name);
    if (name && !out.startsWith(path.resolve(this.root) + path.sep)) throw new Error(`tar entry escapes the target directory: ${name}`);
    if (type === '5') { if (name) fs.mkdirSync(out, { recursive: true, mode: mode || 0o755 }); return; }
    if (type === '2') { fs.mkdirSync(path.dirname(out), { recursive: true }); fs.symlinkSync(str(157, 100), out); return; }
    if (type === '0' || type === '7') {
      fs.mkdirSync(path.dirname(out), { recursive: true });
      const fd = fs.openSync(out, 'w', mode || 0o644);
      if (size === 0 && pad === 0) { fs.closeSync(fd); return; }
      this.cur = { fd, left: size, pad, kind: 'file' };
      return;
    }
    // Hard links, devices, fifos: not in a browser bundle; skip their data.
    this.cur = { fd: null, left: size, pad, kind: 'skip' };
  }

  end() {
    if (this.cur && this.cur.left > 0) throw new Error('tar archive truncated');
  }
}

/** Shared libraries the bundled browser needs but the OS lacks (Linux only; empty if unknown). */
export async function missingLibraries(exe: string): Promise<string[]> {
  if (process.platform !== 'linux') return [];
  const { spawnSync } = await import('node:child_process');
  const r = spawnSync('ldd', [exe], { encoding: 'utf8' });
  if (r.status !== 0 && !r.stdout) return [];
  return r.stdout.split('\n').filter((l) => /not found/.test(l)).map((l) => l.trim().split(/\s+/)[0]);
}
