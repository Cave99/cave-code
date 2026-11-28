// Public, stack-agnostic contracts. Adapters and fuzz.config.ts import from
// here; core never imports adapters. Type-only Playwright imports keep the
// thin CLI client from loading Playwright at runtime.
import type { Page, BrowserContext } from 'playwright';

export type JSONValue = null | boolean | number | string | JSONValue[] | { [k: string]: JSONValue };

export interface AdapterCtx {
  page: Page;
  context: BrowserContext;
  baseURL: string;
  fixturesDir: string;
  /**
   * Isolation key for backend state: the CLI session id, or a per-worker id in
   * `fz fuzz --workers N`. Adapters for apps with tenant-scoped test endpoints
   * pass it through so parallel agents/workers never share data.
   */
  tenant: string;
}

/** Teleports: get the app into a known state cheaply (no UI clicking). */
export interface AppAdapter {
  name: string;
  /** True if login/seed/reset scope state by `ctx.tenant`, making parallel workers safe on one backend. */
  isolated?: boolean;
  login(ctx: AdapterCtx): Promise<void>;
  /** Seed fixtures. `name` selects one fixture; omitted = all. */
  seed(ctx: AdapterCtx, name?: string): Promise<void>;
  reset(ctx: AdapterCtx): Promise<void>;
  openDoc(ctx: AdapterCtx, id: string): Promise<void>;
  /** Resolve once pending saves have persisted. Required for the round-trip invariant. */
  settle?(ctx: AdapterCtx): Promise<void>;
}

/** Read/validate editor state through a dev-only window handle. Never mutates during fuzzing. */
export interface EditorAdapter {
  name: string;
  /** Resolves when the editor handle is available on the page. */
  ready(page: Page): Promise<void>;
  getState(page: Page): Promise<JSONValue>;
  load(page: Page, fixture: JSONValue): Promise<void>;
  validate(page: Page): Promise<{ ok: boolean; errors: string[] }>;
  /** Strip ids/timestamps/attr ordering so deep-equality is meaningful. */
  normalize(state: JSONValue): JSONValue;
}

export type ErrorKind = 'pageerror' | 'console' | 'network' | 'websocket';
export interface AllowRule {
  kind?: ErrorKind;
  match: string;
  reason?: string;
  /** Only in multi-user (`--collab`) runs, e.g. an expected 409 for a stale save. */
  onlyIn?: 'collab';
}

export interface Macro {
  description?: string;
  /** Positional parameter names, substituted as {name} in steps. */
  args?: string[];
  /** CLI lines, e.g. `click 'button "Bold"'`. */
  steps: string[];
  /** Include in the fuzzer's action pool (only macros without args). */
  fuzz?: boolean;
  /** Log as one action (outcome checks): replay/shrink treat it as indivisible. */
  atomic?: boolean;
}

/**
 * A named outcome check: CLI lines ending in `expect` assertions, run from a fresh
 * seeded state by `fz checks`, and (with fuzz: true) replayed mid-fuzz from random
 * states, where a failing `expect` is a shrinkable `outcome` failure.
 */
export interface Check {
  description?: string;
  steps: string[];
  /** Document to start from (default fuzz.doc). */
  doc?: string;
  /**
   * Also run it as a fuzz action, from whatever state the fuzzer has reached. Only for
   * state-independent checks (they set an absolute state, e.g. "set title to X", not
   * "toggle the task"), since a check's expectations must hold from any starting point.
   */
  fuzz?: boolean;
}

export type ActionKind =
  | 'click' | 'type' | 'press' | 'hover' | 'select' | 'paste'
  | 'undo' | 'redo' | 'dismiss' | 'macro' | 'fault';

export interface FuzzOptions {
  steps: number;
  seed: number;
  /** Fixture/doc the run starts from. */
  doc: string;
  weights: Partial<Record<ActionKind, number>>;
  /** Targets never clicked/hovered: `role` or `role "name regex"` or `tid=...`. */
  avoid: string[];
  /** Roles the fuzzer may click/hover in addition to standard interactive roles. */
  extraClickRoles: string[];
  /** Roles counted as overlays for the hygiene invariant. */
  overlayRoles: string[];
  /** Run the round-trip invariant every N steps (and always at the end). 0 = end only. */
  roundTripEvery: number;
  /** Viewport point that is empty in the app (for outside clicks). */
  outsidePoint: [number, number];
  /** Target focused (programmatically, no doc change) before undo/redo checks. */
  editorTarget: string;
  /** Max undo/redo presses when unwinding history. */
  historyLimit: number;
  /**
   * After each action, wait for app timers with delays in [min, max] ms and in-flight
   * requests to drain (capped at capMs), so timer-driven work is deterministic per step.
   * capMs 0 disables. timeScale (<1) shortens those timers (a 300ms debounce at 0.2 fires
   * after 60ms) for throughput; ordering is kept but real-time races are compressed. Default 1.
   */
  quiesce: { minMs: number; maxMs: number; capMs: number; timeScale?: number };
  /**
   * Clock jump: Date.now() keeps flowing but jumps forward this many ms at each step
   * boundary. Set it above the app's time windows (ProseMirror groups undo history within
   * 500ms) so edits from different steps never merge, whatever the machine speed. 0 = off.
   */
  clockStepMs: number;
  /**
   * Multi-user runs (`fz fuzz --collab`): two sessions on one tenant edit the same doc.
   * - 'no-lost-update': a user's saved edits may only disappear if that user was shown
   *   `conflict` (a target, e.g. 'alert'). For apps without real-time sync.
   * - 'converge': live states must match without a reload (real-time / CRDT apps).
   */
  collab: { expect: 'no-lost-update' | 'converge'; conflict?: string };
  /**
   * Targets whose values must survive save + reload (e.g. 'textbox "Title"'): part of the
   * round-trip invariant alongside editor state, and enough on their own when there is no editor.
   */
  persist: string[];
  /**
   * When an action navigates elsewhere: 'return' teleports back to the doc under test (focused
   * fuzzing); 'follow' keeps fuzzing wherever the app went (multi-page workflows), returning
   * only when the URL matches `returnOn`.
   */
  navigation: 'return' | 'follow';
  returnOn: string;
  /** Viewport presets each fuzz seed runs at (`--viewport name|all` overrides). */
  viewports: string[];
  /** Hard deadline for any single command (watchdog against browser calls that never return). 0 = off. */
  commandTimeout: number;
  /** Per-action timeout in ms. A timed-out action is skipped, unless `strict`. */
  actionTimeout: number;
  /** Fail (invariant `actionability`) when an action times out instead of skipping it. */
  strict: boolean;
  /** Parallel workers for `fz fuzz` (one browser, one context + tenant each). */
  workers: number;
  /** Per-worker base URLs for apps without tenant isolation (one app instance per worker). */
  workerBaseURLs?: string[];
  /** Request URL regexes that `fault` actions may break (offline / HTTP 500 / slow). */
  faultUrls: string[];
  shrink: { maxRuns: number; maxSeconds: number };
}

export type LayoutCheck = 'overflow' | 'zero-size' | 'occluded' | 'broken-image' | 'clipped-label' | 'contrast';
export interface LayoutOptions {
  /** Checks run by `fz check` and after every fuzz step. Empty disables. */
  checks: LayoutCheck[];
  /** WCAG AA: 4.5 normal text (large text uses 3). */
  minContrast: number;
  /** Issue-message regexes to ignore (known, accepted issues). */
  allow: string[];
}

/** Opt-in budgets; unset = not checked. Timing budgets should be generous: CI machines vary. */
export interface PerfBudgets {
  /** Time for the page to settle after an action's input is dispatched (rendering, timers, requests). */
  actionMs?: number;
  /** Longest main-thread task (PerformanceObserver 'longtask'). */
  longTaskMs?: number;
  /** Cumulative layout shift per page load. */
  cls?: number;
  /** JS heap growth after GC over an undo segment (Chromium only). */
  heapGrowthMB?: number;
  /** Time for AppAdapter.settle() (save persistence). */
  settleMs?: number;
}

export interface FuzzConfig {
  baseURL: string;
  app: AppAdapter;
  editor?: EditorAdapter;
  fixturesDir: string;
  flowsDir: string;
  reproDir: string;
  headless?: boolean;
  /** Default viewport for agent sessions. */
  viewport?: { width: number; height: number };
  /** Named viewport presets: `fz viewport mobile`, `fz layout --viewports`, `fz fuzz --viewport all`. */
  viewports: Record<string, { width: number; height: number }>;
  allowlist: AllowRule[];
  macros: Record<string, Macro>;
  /** Named outcome checks (see Check). Also callable as commands: `fz <name>`. */
  checks: Record<string, Check>;
  fuzz: FuzzOptions;
  layout: LayoutOptions;
  perf: PerfBudgets;
  /** Prod-bundle leak check: build, then grep outDir for forbidden strings. */
  prodCheck?: { build: string; outDir: string; forbid: string[] };
}

export type UserConfig = Omit<Partial<FuzzConfig>, 'fuzz' | 'layout'> & {
  baseURL: string;
  app: AppAdapter;
  fuzz?: Partial<FuzzOptions>;
  layout?: Partial<LayoutOptions>;
};

export function defineConfig(c: UserConfig): UserConfig {
  return c;
}

/** One envelope for every command in --json mode. */
export interface Envelope {
  ok: boolean;
  command: string;
  data: unknown;
  errors: string[];
  screenshot?: string;
}
