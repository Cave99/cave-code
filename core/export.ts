// `fz export <repro-dir>`: turn a fuzz finding into a permanent @playwright/test spec for the
// team's existing suite. UI actions and expectations become native Playwright; teleports and
// fz-only oracles go through the small `fzFixture` runtime (core/playwright.ts).
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import type { Cfg, Result } from './session.ts';
import { SELECT_KEYS, keyName } from './session.ts';
import { parseTarget, type Desc } from './inspect.ts';
import { parseAssertions } from './expect.ts';
import { tokenize } from './shell.ts';
import { CONFIG_NAMES } from './config.ts';

const q = (s: string) => JSON.stringify(s);
const TEXT_INPUTS = new Set(['textbox', 'searchbox', 'combobox', 'spinbutton']);

export function locatorCode(d: Desc): string {
  const root = d.frame ? `page.frames()[${d.frame}]` : 'page';
  if (d.tid) return `${root}.getByTestId(${q(d.tid)})${d.tidNth ? `.nth(${d.tidNth})` : ''}`;
  const base = d.name ? `${root}.getByRole(${q(d.role)}, { name: ${q(d.name)}, exact: true })` : `${root}.getByRole(${q(d.role)})`;
  return d.nth ? `${base}.nth(${d.nth})` : base;
}

const target = (t: string) => {
  const d = parseTarget(t);
  if (!d) throw new Error(`cannot export target ${t}`);
  return d;
};

/** One fz argv -> lines of Playwright code. Macros/checks expand into their steps. */
export function translate(argv: string[], cfg: Pick<Cfg, 'macros' | 'fuzz'>, depth = 0): string[] {
  const [name, ...rawPos] = argv;
  const flags = rawPos.filter((p) => p.startsWith('--') && p !== '--');
  const pos = rawPos.filter((p) => !(p.startsWith('--') && p !== '--')).filter((p, i, a) => !(p === '--' && i === a.indexOf('--')));
  if (/^@[ab]$/.test(name)) throw new Error('multi-user (collab) repros cannot be exported yet: replay them with fz replay');
  const m = cfg.macros[name];
  if (m) {
    if (depth > 8) throw new Error(`macro nesting too deep at ${name}`);
    const args = m.args ?? [];
    const out = [`// ${name}${pos.length ? ` ${pos.join(' ')}` : ''}${m.description ? `: ${m.description}` : ''}`];
    for (const st of m.steps) out.push(...translate(tokenize(st).map((t) => t.replace(/\{(\w+)\}/g, (_, k) => (args.includes(k) ? pos[args.indexOf(k)] : `{${k}}`))), cfg, depth + 1));
    return out;
  }
  const quiet = 'await fz.quiet();';
  switch (name) {
    case 'click': return [`await ${locatorCode(target(pos[0]))}.click();`, quiet];
    case 'hover': return [`await ${locatorCode(target(pos[0]))}.hover();`, quiet];
    case 'click-outside': return [`await page.mouse.click(${cfg.fuzz.outsidePoint.join(', ')});`, quiet];
    case 'type': return [
      ...(pos.length > 1 ? [`await ${locatorCode(target(pos[0]))}.click();`] : []),
      ...(flags.includes('--replace') ? ['await page.keyboard.press("ControlOrMeta+A");'] : []),
      `await page.keyboard.type(${q(pos[pos.length - 1])});`,
      ...(flags.includes('--submit') ? ['await page.keyboard.press("Enter");'] : []),
      quiet,
    ];
    case 'press': {
      const out: string[] = [];
      for (const k of pos) { const [key, n] = k.split('*'); out.push(Number(n || 1) > 1 ? `for (let i = 0; i < ${Number(n)}; i++) await page.keyboard.press(${q(keyName(key))});` : `await page.keyboard.press(${q(keyName(key))});`); }
      return [...out, quiet];
    }
    case 'select': { const n = Number(pos[1] || 1); const k = SELECT_KEYS[pos[0]]; return [n > 1 ? `for (let i = 0; i < ${n}; i++) await page.keyboard.press(${q(k)});` : `await page.keyboard.press(${q(k)});`, quiet]; }
    case 'paste': return [`await fz.paste(${q(pos[0])}${flags.includes('--html') ? ', true' : ''});`];
    case 'goto': return [`await page.goto(${q(pos[0])});`, quiet];
    case 'reload': return [`await page.reload();`, quiet];
    case 'viewport': return [`await fz.viewport(${q(pos[0])});`];
    case 'reset': case 'login': case 'settle': return [`await fz.${name}();`];
    case 'seed': return [`await fz.seed(${pos[0] ? q(pos[0]) : ''});`];
    case 'open-doc': return [`await fz.openDoc(${q(pos[0])});`];
    case 'expect': return expectCode(pos[0], pos.slice(1));
    default: return [`await fz.run(${JSON.stringify(argv)});`];
  }
}

function expectCode(subject: string, tokens: string[]): string[] {
  const as = parseAssertions(tokens);
  const re = (s: string) => `new RegExp(${q(s)})`;
  if (subject === 'url') return as.map((a) => `await expect(page).toHaveURL(${a.op === '~=' ? re(a.want!) : q(a.want!)});`);
  if (subject === 'editor') return as.map((a) => `await expect.poll(() => fz.editorText()).${a.op === '~=' ? `toMatch(${re(a.want!)})` : `toBe(${q(a.want!)})`};`);
  const d = target(subject);
  const L = locatorCode(d);
  const all = locatorCode({ ...d, nth: 0, tidNth: 0 });
  return as.map((a) => {
    switch (a.key) {
      case 'visible': return `await expect(${L}).toBeVisible();`;
      case 'hidden': return `await expect(${L}).toBeHidden();`;
      case 'checked': return `await expect(${L}).toBeChecked();`;
      case 'unchecked': return `await expect(${L}).not.toBeChecked();`;
      case 'enabled': return `await expect(${L}).toBeEnabled();`;
      case 'disabled': return `await expect(${L}).toBeDisabled();`;
      case 'count': return `await expect(${all}.filter({ visible: true })).toHaveCount(${Number(a.want)});`;
      case 'value': if (!d.tid && TEXT_INPUTS.has(d.role)) return `await expect(${L}).toHaveValue(${a.op === '~=' ? re(a.want!) : q(a.want!)});`;
      // falls through: fz's value= reads text content for non-inputs
      case 'text': return `await expect(${L}).toHaveText(${a.op === '~=' ? re(a.want!) : q(a.want!)});`;
    }
  });
}

const END_INVARIANTS = new Set(['round-trip', 'undo-all', 'redo-all', 'settle', 'perf-settle', 'perf-heap']);

export function specOf(o: { title: string; failure: { invariant: string; message: string }; viewport?: string; setup: string[][]; actions: string[][]; configImport: string; helperImport: string; source: string }, cfg: Pick<Cfg, 'macros' | 'fuzz'>): string {
  const body: string[] = [];
  if (o.viewport && o.viewport !== 'desktop') body.push(`await fz.viewport(${q(o.viewport)});`);
  for (const a of [...o.setup, ...o.actions]) body.push(...translate(a, cfg));
  // The oracle that caught it, as the final assertion (an outcome failure already ends in its expect).
  if (o.failure.invariant !== 'outcome') body.push(END_INVARIANTS.has(o.failure.invariant) ? 'await fz.verifyEnd();' : 'await fz.verify();');
  return [
    `// Generated by \`fz export ${o.source}\`.`,
    `// Found by fz: ${o.failure.invariant}: ${o.failure.message.split('\n')[0].slice(0, 200)}`,
    `import { test, expect } from '@playwright/test';`,
    `import config from ${q(o.configImport)};`,
    `import { fzFixture } from ${q(o.helperImport)};`,
    '',
    `test(${q(o.title)}, async ({ page, context }) => {`,
    `  const fz = await fzFixture(page, context, config, { root: ${q('.')} });`,
    ...body.map((l) => `  ${l}`),
    '});',
    '',
  ].join('\n');
}

export function exportRepro(cfg: Cfg, args: string[]): Result {
  const { values: v, positionals } = parseArgs({ args, options: { out: { type: 'string' }, full: { type: 'boolean' }, json: { type: 'boolean' } }, allowPositionals: true, strict: true });
  const dir = positionals[0];
  if (!dir || !fs.existsSync(path.join(dir, 'meta.json'))) throw new Error('export <repro-dir> [--out file.spec.ts]');
  const file = !v.full && fs.existsSync(path.join(dir, 'shrunk.json')) ? 'shrunk.json' : 'actions.json';
  const rec = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
  const meta = JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'), 'utf8'));
  const out = path.resolve(String(v.out ?? path.join(cfg.root, 'fz-exports', `${path.basename(dir)}.spec.ts`)));
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const cfgFile = CONFIG_NAMES.map((n) => path.join(cfg.root, n)).find((f) => fs.existsSync(f))!;
  const relImport = (to: string) => { const r = path.relative(path.dirname(out), to).split(path.sep).join('/'); return r.startsWith('.') ? r : `./${r}`; };
  const installed = import.meta.url.includes('/node_modules/');
  const helperImport = installed ? 'fz/playwright' : relImport(path.join(path.dirname(new URL(import.meta.url).pathname), 'playwright.ts'));
  const title = `fz ${meta.failure.invariant}: ${meta.check ? `check ${meta.check}` : `seed ${meta.seed}`}${meta.viewport && meta.viewport !== 'desktop' ? ` @${meta.viewport}` : ''}`;
  const spec = specOf({ title, failure: meta.failure, viewport: meta.viewport, setup: rec.setup, actions: rec.actions, configImport: relImport(cfgFile), helperImport, source: path.relative(process.cwd(), dir) }, cfg);
  fs.writeFileSync(out, spec);
  const relOut = path.relative(process.cwd(), out);
  return { ok: true, text: `wrote ${relOut} (${rec.actions.length} actions from ${file}; needs @playwright/test)\nrun: npx playwright test ${relOut}`, data: { file: relOut } };
}
