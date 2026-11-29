import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { FuzzConfig, Macro, UserConfig } from './types.ts';

const DEFAULT_FUZZ: FuzzConfig['fuzz'] = {
  steps: 50,
  seed: 1,
  doc: 'welcome',
  weights: { click: 5, type: 5, press: 4, select: 2, paste: 1, hover: 1, undo: 1, redo: 1, dismiss: 2, macro: 1, fault: 0 },
  avoid: [],
  stay: [],
  extraClickRoles: ['cell', 'columnheader', 'paragraph', 'heading', 'listitem'],
  overlayRoles: ['dialog', 'alertdialog', 'listbox', 'menu', 'tooltip'],
  roundTripEvery: 0,
  actionTimeout: 1500,
  outsidePoint: [2, 2],
  editorTarget: 'textbox',
  historyLimit: 400,
  strict: false,
  quiesce: { minMs: 50, maxMs: 1000, capMs: 2000 },
  clockStepMs: 0,
  viewports: ['desktop'],
  browsers: ['chromium'],
  profiles: [],
  guided: 0.5,
  require: [],
  confirm: 2,
  persist: [],
  navigation: 'return',
  returnOn: '/(login|sign-?in)\\b',
  collab: { expect: 'no-lost-update', conflict: 'alert' },
  workers: 1,
  faultUrls: ['/api/'],
  shrink: { maxRuns: 80, maxSeconds: 180 },
};

const DEFAULT_LAYOUT: FuzzConfig['layout'] = {
  checks: ['overflow', 'zero-size', 'occluded', 'broken-image', 'clipped-label', 'contrast'],
  minContrast: 4.5,
  allow: [],
};

export const CONFIG_NAMES = ['fuzz.config.ts', 'fuzz.config.mts', 'fuzz.config.mjs', 'fuzz.config.js', 'fuzz.config.cjs'];

export function findConfig(cwd = process.cwd()): string {
  for (let d = cwd; ; d = path.dirname(d)) {
    // .mts/.mjs are ESM whatever the host package's "type" (a CommonJS app can't load a .ts config).
    for (const f of CONFIG_NAMES) {
      const p = path.join(d, f);
      if (fs.existsSync(p)) return p;
    }
    if (path.dirname(d) === d) throw new Error(`no fuzz config (${CONFIG_NAMES.join(', ')}) found searching up from ${cwd}`);
  }
}

export async function loadConfig(file = findConfig()): Promise<FuzzConfig & { root: string }> {
  const mod = await import(pathToFileURL(file).href);
  return resolveConfig(mod.default as UserConfig, path.dirname(file));
}

/** Apply defaults to a user config (what `defineConfig` returned), relative to its directory. */
export function resolveConfig(u: UserConfig, root: string): FuzzConfig & { root: string } {
  const abs = (p: string) => path.resolve(root, p);
  const cfg: FuzzConfig & { root: string } = {
    root,
    headless: true,
    viewport: { width: 1280, height: 800 },
    allowlist: [],
    macros: {},
    checks: {},
    invariants: {},
    milestones: {},
    profiles: {},
    perf: {},
    viewports: { desktop: { width: 1280, height: 800 }, mobile: { width: 375, height: 812 }, ...u.viewports },
    fixturesDir: 'fixtures',
    flowsDir: 'fuzz/flows',
    reproDir: 'repro',
    ...u,
    fuzz: { ...DEFAULT_FUZZ, ...u.fuzz, weights: { ...DEFAULT_FUZZ.weights, ...u.fuzz?.weights }, shrink: { ...DEFAULT_FUZZ.shrink, ...u.fuzz?.shrink }, quiesce: { ...DEFAULT_FUZZ.quiesce, ...u.fuzz?.quiesce } },
    layout: { ...DEFAULT_LAYOUT, ...u.layout },
  } as FuzzConfig & { root: string };
  cfg.fixturesDir = abs(cfg.fixturesDir);
  cfg.flowsDir = abs(cfg.flowsDir);
  cfg.reproDir = abs(cfg.reproDir);
  if (process.env.FZ_BASE_URL) cfg.baseURL = process.env.FZ_BASE_URL;
  if (process.env.FZ_HEADED) cfg.headless = false;
  cfg.macros = { ...loadFlows(cfg.flowsDir), ...cfg.macros };
  // Checks are callable like macros (`fz title-persists`) and fuzzable when fuzz: true.
  for (const [name, c] of Object.entries(cfg.checks)) {
    if (cfg.macros[name]) throw new Error(`check ${name} clashes with a macro/flow of the same name`);
    cfg.macros[name] = { description: `check: ${c.description ?? name}`, steps: c.steps, fuzz: c.fuzz, atomic: true, requires: c.requires };
  }
  // `requires` prepends prerequisite flows (recursively, each once) so a check states only its own steps.
  const expanded = Object.fromEntries(Object.keys(cfg.macros).map((n) => [n, expandRequires(cfg.macros, n)]));
  for (const [n, steps] of Object.entries(expanded)) cfg.macros[n] = { ...cfg.macros[n], steps, requires: undefined };
  for (const p of [...cfg.fuzz.profiles, ...Object.values(cfg.checks).map((c) => c.profile).filter(Boolean) as string[]]) {
    if (!cfg.profiles[p]) throw new Error(`profile ${p} is not defined in profiles`);
  }
  for (const ms of Object.values(cfg.checks).map((c) => c.milestone).filter(Boolean)) {
    if (!cfg.milestones[ms!]) throw new Error(`check milestone ${ms} is not defined in milestones`);
  }
  return cfg;
}

/** A macro's steps with its `requires` flows' steps in front (cycle-safe, each prerequisite once). */
export function expandRequires(macros: Record<string, Macro>, name: string, seen = new Set<string>()): string[] {
  const m = macros[name];
  if (!m) throw new Error(`requires: unknown flow ${name}`);
  if (seen.has(name)) throw new Error(`requires: cycle through ${name}`);
  seen.add(name);
  const pre: string[] = [];
  for (const r of m.requires ?? []) {
    if (!macros[r]) throw new Error(`${name} requires unknown flow ${r}`);
    pre.push(...expandRequires(macros, r, new Set(seen)));
  }
  return [...pre, ...m.steps];
}

/** Recorded flows live as JSON files and behave exactly like config macros. */
export function loadFlows(dir: string): Record<string, Macro> {
  const out: Record<string, Macro> = {};
  if (!fs.existsSync(dir)) return out;
  for (const f of fs.readdirSync(dir)) {
    if (!f.endsWith('.json')) continue;
    out[path.basename(f, '.json')] = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
  }
  return out;
}
