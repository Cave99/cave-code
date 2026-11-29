// What a run actually exercised, as opposed to what was switched on. Collected per run by the
// Runner, merged across seeds, workers and CI shards, and checked against `--require` so a
// green run that never reached checkout review, or never asserted the price, fails loudly.
import fs from 'node:fs';

export interface Coverage {
  runs: number;
  actions: number;
  /** Normalized route -> steps spent there. */
  routes: Record<string, number>;
  /** Milestone -> runs that reached it. */
  milestones: Record<string, number>;
  /** Invariant (built-in or `state:<name>`) -> times evaluated / failed. */
  invariants: Record<string, { evaluated: number; failed: number }>;
  /** Outcome check -> times run / passed / failed. */
  checks: Record<string, { run: number; passed: number; failed: number }>;
  /** Skip reason class -> count. */
  skipped: Record<string, number>;
  /** Distinct coverage features (routes, UI states) seen. */
  features: number;
  /** Viewport x browser (x profile) combos covered, "desktop/chromium" or "mobile/chromium/returning". */
  configs: string[];
  /**
   * One record per run, so requirements can demand that things happen TOGETHER (same run, same
   * viewport/browser/profile), not just somewhere in the aggregate.
   */
  perRun: RunRecord[];
}

/** What one run did, keyed by its configuration. */
export interface RunRecord {
  viewport: string;
  browser: string;
  profile: string;
  milestones: string[];
  /** State invariants evaluated at least once. */
  asserted: string[];
  /** `invariant@milestone`: evaluated while that milestone's state was on screen. */
  assertedAt: string[];
  /** Checks that passed. */
  checks: string[];
  routes: string[];
  /** App state strings from config `states`. */
  states: string[];
}

export interface RunConfig { viewport: string; browser: string; profile: string }
export const configName = (c: RunConfig) => `${c.viewport}/${c.browser}${c.profile ? `/${c.profile}` : ''}`;

export const emptyCoverage = (): Coverage => ({ runs: 0, actions: 0, routes: {}, milestones: {}, invariants: {}, checks: {}, skipped: {}, features: 0, configs: [], perRun: [] });

/** Per-run collector. */
export class Trace {
  routes: Record<string, number> = {};
  milestones = new Set<string>();
  invariants: Record<string, { evaluated: number; failed: number }> = {};
  checks: Record<string, { run: number; passed: number; failed: number }> = {};
  skipped: Record<string, number> = {};
  /** Feature -> index into the action log when first seen (for corpus prefixes). */
  firstSeen = new Map<string, number>();
  assertedAt = new Set<string>();
  states = new Set<string>();
  inv(name: string, failed = false) {
    const e = (this.invariants[name] ??= { evaluated: 0, failed: 0 });
    e.evaluated++;
    if (failed) e.failed++;
  }
  check(name: string, ok: boolean) {
    const e = (this.checks[name] ??= { run: 0, passed: 0, failed: 0 });
    e.run++;
    if (ok) e.passed++; else e.failed++;
  }
  skip(reason: string) { const k = skipClass(reason); this.skipped[k] = (this.skipped[k] ?? 0) + 1; }
  see(feature: string, at: number) { if (!this.firstSeen.has(feature)) this.firstSeen.set(feature, at); }
  toCoverage(actions: number, config: RunConfig): Coverage {
    const record: RunRecord = {
      ...config,
      milestones: [...this.milestones].sort(),
      asserted: Object.keys(this.invariants).filter((k) => k.startsWith('state:')).map((k) => k.slice(6)).sort(),
      assertedAt: [...this.assertedAt].sort(),
      checks: Object.entries(this.checks).filter(([, v]) => v.passed).map(([k]) => k).sort(),
      routes: Object.keys(this.routes).sort(),
      states: [...this.states].sort(),
    };
    return {
      runs: 1, actions, routes: { ...this.routes }, milestones: Object.fromEntries([...this.milestones].map((m) => [m, 1])),
      invariants: structuredClone(this.invariants), checks: structuredClone(this.checks), skipped: { ...this.skipped }, features: this.firstSeen.size, configs: [configName(config)], perRun: [record],
    };
  }
}

/** "error: no element matches button "Save"; buttons on page: ..." -> "no element matches". */
export function skipClass(reason: string): string {
  const r = reason.replace(/^error:\s*/, '');
  if (/Timeout \d+ms exceeded/.test(r)) return 'timeout';
  if (/no element matches/.test(r)) return 'target missing';
  if (/is disabled/.test(r)) return 'target disabled';
  if (/intercepts pointer events/.test(r)) return 'target covered';
  return r.replace(/"[^"]*"/g, '"…"').replace(/\d+/g, '#').slice(0, 40);
}

const add = <T extends Record<string, number>>(a: T, b: T) => { for (const [k, v] of Object.entries(b)) (a as Record<string, number>)[k] = (a[k] ?? 0) + v; };

export function mergeCoverage(cs: Coverage[]): Coverage {
  const out = emptyCoverage();
  for (const c of cs) {
    out.runs += c.runs;
    out.actions += c.actions;
    add(out.routes, c.routes);
    add(out.milestones, c.milestones);
    add(out.skipped, c.skipped);
    for (const [k, v] of Object.entries(c.invariants)) { const e = (out.invariants[k] ??= { evaluated: 0, failed: 0 }); e.evaluated += v.evaluated; e.failed += v.failed; }
    for (const [k, v] of Object.entries(c.checks)) { const e = (out.checks[k] ??= { run: 0, passed: 0, failed: 0 }); e.run += v.run; e.passed += v.passed; e.failed += v.failed; }
    out.features += c.features;
    out.configs = [...new Set([...out.configs, ...c.configs])];
    out.perRun.push(...(c.perRun ?? []));
  }
  return out;
}

/** Everything the config defines, so the report can name what was NEVER reached. */
export interface Defined { milestones: string[]; invariants: string[]; checks: string[] }

const top = (r: Record<string, number>, n: number) => Object.entries(r).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => `${k} ${v}`).join(', ');

export function formatCoverage(c: Coverage, d: Defined): string {
  const lines = [`coverage: ${c.runs} run${c.runs === 1 ? '' : 's'}, ${c.actions} actions, ${Object.keys(c.routes).length} routes, ${c.configs.join(' ')}`];
  if (Object.keys(c.routes).length) lines.push(`  routes: ${top(c.routes, 8)}${Object.keys(c.routes).length > 8 ? ', …' : ''}`);
  if (d.milestones.length) {
    const never = d.milestones.filter((m) => !c.milestones[m]);
    lines.push(`  milestones: ${d.milestones.filter((m) => c.milestones[m]).map((m) => `${m} ${c.milestones[m]}/${c.runs}`).join(', ') || 'none reached'}${never.length ? `; NEVER: ${never.join(', ')}` : ''}`);
  }
  const builtin = Object.entries(c.invariants).filter(([k]) => !k.startsWith('state:'));
  if (builtin.length) lines.push(`  invariants: ${builtin.map(([k, v]) => `${k} ${v.evaluated}${v.failed ? ` (${v.failed} failed)` : ''}`).join(', ')}`);
  if (d.invariants.length) {
    const never = d.invariants.filter((n) => !c.invariants[`state:${n}`]);
    const ran = d.invariants.filter((n) => c.invariants[`state:${n}`]).map((n) => { const v = c.invariants[`state:${n}`]; return `${n} ${v.evaluated}${v.failed ? ` (${v.failed} failed)` : ''}`; });
    lines.push(`  asserted: ${ran.join(', ') || 'none'}${never.length ? `; NEVER asserted: ${never.join(', ')}` : ''}`);
  }
  if (d.checks.length) {
    const never = d.checks.filter((n) => !c.checks[n]);
    const ran = Object.entries(c.checks).map(([k, v]) => `${k} ${v.passed}/${v.run}`);
    lines.push(`  checks: ${ran.join(', ') || 'none run'}${never.length ? `; not run: ${never.join(', ')}` : ''}`);
  }
  const states = new Map<string, number>();
  for (const r of c.perRun ?? []) for (const x of r.states) states.set(x, (states.get(x) ?? 0) + 1);
  if (states.size) lines.push(`  app states: ${[...states].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => `${k} ${v}/${c.runs}`).join(', ')}`);
  // Which configuration reached what: an aggregate can hide that mobile never got to review.
  if (c.configs.length > 1 && d.milestones.length && c.perRun?.length) {
    const by = new Map<string, RunRecord[]>();
    for (const r of c.perRun) by.set(configName(r), [...(by.get(configName(r)) ?? []), r]);
    lines.push(`  by config: ${[...by].map(([k, rs]) => `${k} ${d.milestones.map((m) => `${m} ${rs.filter((r) => r.milestones.includes(m)).length}/${rs.length}`).join(' ')}`).join(' | ')}`);
  }
  const sk = Object.values(c.skipped).reduce((a, b) => a + b, 0);
  if (sk) lines.push(`  skipped: ${sk} (${top(c.skipped, 4)})`);
  return lines.join('\n');
}

const TERM = /^(milestone|reached|invariant|asserted|route|check|state):(.+)$/;

/** Does one run satisfy a term? `invariant:x@ms` = asserted while milestone ms was on screen. */
function runHas(r: RunRecord, term: string): boolean {
  const [, kind, name] = TERM.exec(term)!;
  if (kind === 'milestone' || kind === 'reached') return r.milestones.includes(name);
  if (kind === 'invariant' || kind === 'asserted') return name.includes('@') ? r.assertedAt.includes(name) : r.asserted.includes(name);
  if (kind === 'route') return r.routes.includes(name);
  if (kind === 'state') return r.states.includes(name);
  return r.checks.includes(name);
}

/**
 * Requirement strings. Aggregate (any run, summed over runs):
 *   `milestone:review`, `invariant:price-total>=3` (alias asserted:), `route:/checkout/review`,
 *   `check:title-persists`, `reached:review` (alias milestone:), `state:cart-items:2`.
 * Per run, everything in ONE run, optionally in one configuration: qualifiers in brackets,
 * terms joined with `+`, `>=N` = at least N such runs:
 *   `[viewport=mobile,profile=returning]milestone:confirmed+invariant:final-total@confirmed`
 * Returns the unmet ones, each with what was actually seen.
 */
export function unmetRequirements(c: Coverage, reqs: string[]): string[] {
  const bad: string[] = [];
  for (const raw0 of reqs) {
    const raw = raw0.trim();
    const q = /^(?:\[([^\]]*)\])?(.+?)(?:>=(\d+))?$/.exec(raw);
    const quals = q?.[1] !== undefined ? q[1].split(',').map((x) => x.trim()).filter(Boolean).map((x) => x.split('=')) : null;
    const terms = q ? q[2].split('+').map((t) => t.trim()) : [];
    if (quals || terms.length > 1) {
      const badQ = quals?.find(([k, v]) => !['viewport', 'browser', 'profile'].includes(k) || v === undefined);
      if (!q || badQ || terms.some((t) => !TERM.test(t))) { bad.push(`${raw}: bad requirement ([viewport=..,browser=..,profile=..]term+term>=N)`); continue; }
      const want = Number(q[3] ?? 1);
      const pool = (c.perRun ?? []).filter((r) => (quals ?? []).every(([k, v]) => String(r[k as keyof RunConfig]) === v));
      const got = pool.filter((r) => terms.every((t) => runHas(r, t))).length;
      if (got < want) {
        const near = terms.map((t) => `${t} ${pool.filter((r) => runHas(r, t)).length}`).join(', ');
        bad.push(`${raw}: got ${got} run${got === 1 ? '' : 's'} with all of it (of ${pool.length} matching runs; separately: ${near})`);
      }
      continue;
    }
    const m = /^(milestone|reached|invariant|asserted|route|check|state):(.+?)(?:>=(\d+))?$/.exec(raw);
    if (!m) { bad.push(`${raw}: bad requirement (milestone:<name>, invariant:<name>[@milestone], route:<path>, check:<name>, state:<s>, optional >=N; or [viewport=..,profile=..]a+b>=N)`); continue; }
    const [, kind, name, n] = m;
    const want = Number(n ?? 1);
    const got = kind === 'milestone' || kind === 'reached' ? c.milestones[name] ?? 0
      : kind === 'invariant' || kind === 'asserted' ? (name.includes('@') ? (c.perRun ?? []).filter((r) => r.assertedAt.includes(name)).length : c.invariants[`state:${name}`]?.evaluated ?? c.invariants[name]?.evaluated ?? 0)
        : kind === 'route' ? c.routes[name] ?? 0
          : kind === 'state' ? (c.perRun ?? []).filter((r) => r.states.includes(name)).length
            : c.checks[name]?.passed ?? 0;
    if (got < want) bad.push(`${raw}: got ${got}`);
  }
  return bad;
}

export function readCoverage(file: string): Coverage {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}
