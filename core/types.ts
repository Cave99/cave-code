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
}

/** Teleports: get the app into a known state cheaply (no UI clicking). */
export interface AppAdapter {
  name: string;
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
export interface AllowRule { kind?: ErrorKind; match: string; reason?: string }

export interface Macro {
  description?: string;
  /** Positional parameter names, substituted as {name} in steps. */
  args?: string[];
  /** CLI lines, e.g. `click 'button "Bold"'`. */
  steps: string[];
  /** Include in the fuzzer's action pool (only macros without args). */
  fuzz?: boolean;
}

export type ActionKind =
  | 'click' | 'type' | 'press' | 'hover' | 'select' | 'paste'
  | 'undo' | 'redo' | 'dismiss' | 'macro';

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
  /** Per-action timeout in ms. A timed-out action is logged as skipped, not a failure. */
  actionTimeout: number;
  shrink: { maxRuns: number; maxSeconds: number };
}

export interface FuzzConfig {
  baseURL: string;
  app: AppAdapter;
  editor?: EditorAdapter;
  fixturesDir: string;
  flowsDir: string;
  reproDir: string;
  headless?: boolean;
  viewport?: { width: number; height: number };
  allowlist: AllowRule[];
  macros: Record<string, Macro>;
  fuzz: FuzzOptions;
  /** Prod-bundle leak check: build, then grep outDir for forbidden strings. */
  prodCheck?: { build: string; outDir: string; forbid: string[] };
}

export type UserConfig = Omit<Partial<FuzzConfig>, 'fuzz'> & { baseURL: string; app: AppAdapter; fuzz?: Partial<FuzzOptions> };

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
