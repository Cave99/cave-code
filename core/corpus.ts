// Coverage-guided fuzzing corpus (AFL-style, at the level of user actions). A run whose actions
// first reached a new route, UI state, app state or milestone donates that action prefix; later
// seeds may start by replaying a prefix and explore onward from there, so extra compute buys
// depth instead of re-exploring the start page.
//
// The corpus is read once per `fz fuzz` and frozen for the run (job outcomes do not depend on
// worker timing), then extended and saved. It is versioned and carries its provenance, so CI can
// restore the one a trusted main run published into a PR run (see .github/workflows/fuzz.yml),
// and it tracks how each prefix fares on replay: prefixes whose actions keep failing to run
// (the UI changed under them) are stale and get pruned.
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { Rng } from './rng.ts';
import type { RunOutcome } from './fuzz.ts';

/** Bump when the entry format or the meaning of features changes; older files are ignored. */
export const CORPUS_FORMAT = 2;

export interface CorpusEntry {
  actions: string[][];
  /** Features this prefix was the first to reach. */
  found: string[];
  /** Milestones among them (preferred when picking). */
  milestones: string[];
  addedAt: string;
  /** Times replayed as a prefix / times some of its actions could not run. */
  replays?: number;
  stale?: number;
}

export interface CorpusFile {
  format: number;
  /** Where it was last written from: FZ_CORPUS_SOURCE, else GITHUB_REF@sha, else git HEAD. */
  source: string;
  updatedAt: string;
  entries: CorpusEntry[];
  known: string[];
}

export interface CorpusLoad { status: 'new' | 'loaded' | 'incompatible'; detail: string }

const MAX = 200;
/** Replayed at least this often with failing actions more than half the time = stale. */
const STALE_MIN = 3;

export const isStale = (e: CorpusEntry) => (e.stale ?? 0) >= STALE_MIN && (e.stale ?? 0) * 2 > (e.replays ?? 0);

function sourceLabel(): string {
  if (process.env.FZ_CORPUS_SOURCE) return process.env.FZ_CORPUS_SOURCE;
  if (process.env.GITHUB_SHA) return `${process.env.GITHUB_REF_NAME ?? 'ci'}@${process.env.GITHUB_SHA.slice(0, 7)}`;
  try { return `local@${execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()}`; } catch { return 'local'; }
}

export class Corpus {
  entries: CorpusEntry[] = [];
  known = new Set<string>();
  load: CorpusLoad = { status: 'new', detail: 'no corpus yet' };
  source = '';
  private frozen: CorpusEntry[] = [];
  readonly file: string | null;
  constructor(file: string | null) {
    this.file = file;
    if (file && fs.existsSync(file)) {
      const d = JSON.parse(fs.readFileSync(file, 'utf8')) as Partial<CorpusFile>;
      if ((d.format ?? 1) !== CORPUS_FORMAT) {
        this.load = { status: 'incompatible', detail: `format ${d.format ?? 1} != ${CORPUS_FORMAT}: starting fresh` };
      } else {
        this.entries = d.entries ?? [];
        for (const f of d.known ?? []) this.known.add(f);
        this.source = d.source ?? '';
        this.load = { status: 'loaded', detail: `${this.entries.length} prefixes from ${d.source ?? '?'} (${(d.updatedAt ?? '').slice(0, 10)})` };
      }
    }
    this.frozen = this.entries.filter((e) => !isStale(e));
  }

  get size() { return this.frozen.length; }

  /** Deterministic per seed: same corpus + same seed = same prefix (or none). */
  pick(seed: number, p: number): CorpusEntry | null {
    if (!this.frozen.length || p <= 0) return null;
    const rng = new Rng((seed * 2654435761) ^ 0x5bd1e995);
    if (!rng.chance(p)) return null;
    const w = this.frozen.map((e) => (e.milestones.length ? 3 : 1));
    let r = rng.next() * w.reduce((a, b) => a + b, 0);
    for (let i = 0; i < w.length; i++) if ((r -= w[i]) < 0) return this.frozen[i];
    return this.frozen[this.frozen.length - 1];
  }

  /** Record how a replayed prefix fared. */
  replayed(e: CorpusEntry, skipped: number) {
    e.replays = (e.replays ?? 0) + 1;
    if (skipped > 0) e.stale = (e.stale ?? 0) + 1;
  }

  /** Add the prefixes of `o` that first reached features nobody had reached. Returns how many. */
  absorb(o: RunOutcome): number {
    const byAt = new Map<number, string[]>();
    for (const [f, at] of o.features ?? []) {
      if (this.known.has(f)) continue;
      this.known.add(f);
      if (at <= 0 || at > o.actions.length) continue; // reached at the start state: nothing to replay
      byAt.set(at, [...(byAt.get(at) ?? []), f]);
    }
    for (const [at, found] of byAt) {
      this.entries.push({ actions: o.actions.slice(0, at), found, milestones: found.filter((f) => f.startsWith('ms:')).map((f) => f.slice(3)), addedAt: new Date().toISOString() });
    }
    // Keep it bounded: drop the oldest entries that reached no milestone first.
    while (this.entries.length > MAX) {
      const i = this.entries.findIndex((e) => !e.milestones.length);
      this.entries.splice(i >= 0 ? i : 0, 1);
    }
    return byAt.size;
  }

  /** Remove stale prefixes. Their features stay known (a fresh run re-donates if still reachable... */
  prune(): number {
    const before = this.entries.length;
    const stale = this.entries.filter(isStale);
    this.entries = this.entries.filter((e) => !isStale(e));
    // ...so forget what only stale prefixes found: a fresh run can donate a working prefix for it.
    for (const e of stale) for (const f of e.found) this.known.delete(f);
    return before - this.entries.length;
  }

  stats() {
    const ms = new Set(this.entries.flatMap((e) => e.milestones));
    return { entries: this.entries.length, usable: this.entries.filter((e) => !isStale(e)).length, stale: this.entries.filter(isStale).length, milestones: [...ms].sort(), replays: this.entries.reduce((a, e) => a + (e.replays ?? 0), 0), source: this.source, file: this.file };
  }

  save() {
    if (!this.file) return;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const d: CorpusFile = { format: CORPUS_FORMAT, source: sourceLabel(), updatedAt: new Date().toISOString(), entries: this.entries, known: [...this.known].sort() };
    fs.writeFileSync(this.file, JSON.stringify(d, null, 1) + '\n');
  }
}
