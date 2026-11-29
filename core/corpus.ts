// Coverage-guided fuzzing corpus (AFL-style, at the level of user actions). A run whose actions
// first reached a new route, UI state or milestone donates that action prefix; later seeds may
// start by replaying a prefix and explore onward from there, so extra compute buys depth
// instead of re-exploring the start page. The corpus is read once per `fz fuzz` and frozen for
// the run (job outcomes do not depend on worker timing), then extended and saved at the end.
import fs from 'node:fs';
import path from 'node:path';
import { Rng } from './rng.ts';
import type { RunOutcome } from './fuzz.ts';

export interface CorpusEntry {
  actions: string[][];
  /** Features this prefix was the first to reach. */
  found: string[];
  /** Milestones among them (preferred when picking). */
  milestones: string[];
  addedAt: string;
}

const MAX = 200;

export class Corpus {
  entries: CorpusEntry[] = [];
  known = new Set<string>();
  private frozen: CorpusEntry[] = [];
  readonly file: string | null;
  constructor(file: string | null) {
    this.file = file;
    if (file && fs.existsSync(file)) {
      const d = JSON.parse(fs.readFileSync(file, 'utf8'));
      this.entries = d.entries ?? [];
      for (const f of d.known ?? []) this.known.add(f);
    }
    this.frozen = [...this.entries];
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

  save() {
    if (!this.file) return;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify({ entries: this.entries, known: [...this.known].sort() }, null, 1) + '\n');
  }
}
