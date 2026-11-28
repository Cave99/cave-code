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
  extraClickRoles: ['cell', 'columnheader', 'paragraph', 'heading', 'listitem'],
  overlayRoles: ['dialog', 'alertdialog', 'listbox', 'menu', 'tooltip'],
  roundTripEvery: 0,
  actionTimeout: 1500,
  outsidePoint: [2, 2],
  editorTarget: 'textbox',
  historyLimit: 400,
  strict: false,
  commandTimeout: 20000,
  quiesce: { minMs: 50, maxMs: 1000, capMs: 2000 },
  clockStepMs: 0,
  viewports: ['desktop'],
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

export function findConfig(cwd = process.cwd()): string {
  for (let d = cwd; ; d = path.dirname(d)) {
    // .mts is ESM in any package (fz init writes it when package.json isn't "type": "module").
    for (const f of ['fuzz.config.ts', 'fuzz.config.mts', 'fuzz.config.js', 'fuzz.config.mjs']) {
      const p = path.join(d, f);
      if (fs.existsSync(p)) return p;
    }
    if (path.dirname(d) === d) throw new Error('fuzz.config.ts/.mts not found (searched up from ' + cwd + ')');
  }
}

export async function loadConfig(file = findConfig()): Promise<FuzzConfig & { root: string }> {
  const mod = await import(pathToFileURL(file).href);
  const u: UserConfig = mod.default;
  const root = path.dirname(file);
  const abs = (p: string) => path.resolve(root, p);
  const cfg: FuzzConfig & { root: string } = {
    root,
    headless: true,
    viewport: { width: 1280, height: 800 },
    allowlist: [],
    macros: {},
    checks: {},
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
    cfg.macros[name] = { description: `check: ${c.description ?? name}`, steps: c.steps, fuzz: c.fuzz, atomic: true };
  }
  return cfg;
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
