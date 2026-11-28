// mulberry32: tiny, fast, seedable. Same seed => same sequence, everywhere.
export class Rng {
  private s: number;
  constructor(seed: number) { this.s = seed >>> 0 || 0x9e3779b9; }
  next(): number {
    let t = (this.s = (this.s + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  int(n: number): number { return Math.floor(this.next() * n); }
  pick<T>(xs: readonly T[]): T { return xs[this.int(xs.length)]; }
  chance(p: number): boolean { return this.next() < p; }
  weighted<K extends string>(w: Partial<Record<K, number>>): K {
    const entries = Object.entries(w).filter(([, v]) => (v as number) > 0) as [K, number][];
    let r = this.next() * entries.reduce((a, [, v]) => a + v, 0);
    for (const [k, v] of entries) { if ((r -= v) < 0) return k; }
    return entries[entries.length - 1][0];
  }
}

/** FNV-1a 32-bit. */
export function hash32(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}

/**
 * Rendezvous (highest-random-weight) choice: one rng draw salts a hash of each
 * candidate's stable key; the top score wins. Unlike `pick(list)[index]`, an
 * unrelated element appearing/disappearing does not change the choice, so runs
 * stay aligned when the page differs slightly (e.g. a button's enabled state).
 */
export function pickStable<T>(rng: Rng, xs: readonly T[], key: (x: T) => string): T {
  const salt = String(rng.int(2 ** 31));
  let best = xs[0];
  let bestH = -1;
  for (const x of xs) { const h = hash32(salt + '|' + key(x)); if (h > bestH) { bestH = h; best = x; } }
  return best;
}
