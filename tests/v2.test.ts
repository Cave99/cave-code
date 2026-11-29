// Bug identity, text diffs, coverage, corpus, reporters, bundled-browser unpacking,
// config loading in CommonJS projects, prerequisites, and the Playwright exporter.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { spawnSync, execFileSync } from 'node:child_process';
import { failureKey, failureKeys, sameBug } from '../core/fuzz.ts';
import { diffTexts, textLeaves } from '../core/inspect.ts';
import { normalizeRoute, parseNum, features } from '../core/state.ts';
import { Trace, formatCoverage, mergeCoverage, unmetRequirements, skipClass, type Coverage } from '../core/coverage.ts';
import { listOpt, parseDuration } from '../core/local.ts';
import { formatLive, textLeaves as leaves } from '../core/inspect.ts';
import { CORPUS_FORMAT, isStale } from '../core/corpus.ts';
import { Corpus } from '../core/corpus.ts';
import { annotation, junit } from '../core/report.ts';
import { unpack, type VendorManifest } from '../core/browser.ts';
import { expandRequires } from '../core/config.ts';
import { translate, specOf } from '../core/export.ts';
import { docText } from '../core/expect.ts';
import type { RunOutcome } from '../core/fuzz.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const tmp = (p: string) => fs.mkdtempSync(path.join(os.tmpdir(), p));

test('failureKey: numbers normalized; distinct checks and diff paths are distinct bugs', () => {
  const a = { invariant: 'layout', message: 'page overflows horizontally: 708px > 375px; button "Save" is 0x0' };
  const b = { invariant: 'layout', message: 'page overflows horizontally: 712px > 375px' };
  assert.equal(failureKey(a), failureKey(b), 'same overflow at a different width is the same bug');
  assert.ok(sameBug(failureKey(b), { ...a, step: 1 }), 'a candidate showing the original issue among others matches');
  assert.ok(!sameBug(failureKey(a), { invariant: 'layout', message: 'image broken: /logo.png', step: 1 }), 'another layout bug does not');
  const o1 = { invariant: 'outcome', subject: `expect 'status "Total"' text=$80.00`, message: 'x' };
  const o2 = { invariant: 'outcome', subject: `expect 'link "Untitled"' visible`, message: 'x' };
  assert.notEqual(failureKey(o1), failureKey(o2));
  assert.notEqual(failureKey({ invariant: 'round-trip', message: 'state changed: $.fields.a: "1" -> "2"' }), failureKey({ invariant: 'round-trip', message: 'state changed: $.editor.content[0]: x -> y' }));
  assert.equal(failureKey({ invariant: 'no-errors', message: 'pageerror: TypeError: x is null (late (after the last step))' }), failureKey({ invariant: 'no-errors', message: 'pageerror: TypeError: x is null' }));
  assert.ok(sameBug('layout', { invariant: 'layout', message: 'anything', step: 0 }), 'old repros (invariant only) still match by category');
  assert.equal(failureKeys({ invariant: 'xss', message: 'a; b' }).length, 2);
});

const SNAP = (total: string) => `- main [ref=e1]:
  - heading "Cart" [level=1] [ref=e2]
  - table "Cart" [ref=e3]:
    - row "Widget $50.00" [ref=e4]:
      - cell "Widget" [ref=e5]
      - cell "$50.00" [ref=e6]
  - textbox "Coupon code" [ref=e7]: typed
  - status "Total" [ref=e8]: ${total}
  - paragraph [ref=e9]:
    - text: Free shipping`;

test('textLeaves + diffTexts: a changed total shows up as one paired line; typed text does not', () => {
  const b = textLeaves(SNAP('$100.00'));
  assert.ok(b.some((t) => t.text === '$100.00'));
  assert.ok(!b.some((t) => t.text === 'typed'), 'form values are not text leaves');
  assert.ok(b.some((t) => t.text === 'Free shipping'));
  const d = diffTexts(b, textLeaves(SNAP('$90.00')));
  assert.deepEqual(d, ['~ text "$100.00" -> "$90.00" in main']);
  assert.deepEqual(diffTexts(b, b), []);
  const many = Array.from({ length: 20 }, (_, i) => ({ ctx: '', role: 'cell', text: `r${i}` }));
  assert.equal(diffTexts([], many, 8).length, 9, 'capped with a "+N more" line');
});

test('parseNum, normalizeRoute, features', () => {
  assert.equal(parseNum('$1,234.50'), 1234.5);
  assert.equal(parseNum('Total: −3 items'), -3);
  assert.equal(parseNum('€ 80'), 80);
  assert.equal(parseNum('none'), null);
  assert.equal(normalizeRoute('http://x/doc/n3fa2c1?x=1'), '/doc/:id');
  assert.equal(normalizeRoute('http://x/orders/42/items'), '/orders/:id/items');
  assert.equal(normalizeRoute('http://x/checkout/review'), '/checkout/review');
  const it = (role: string, name: string) => ({ ref: 'e1', role, name, depth: 0, flags: [], inEditor: false, desc: { role, name, nth: 0 }, target: '', reachable: true });
  const [r, ui] = features('http://x/cart', [it('button', 'Apply'), it('link', 'Typed title 1')]);
  assert.equal(r, 'route:/cart');
  assert.equal(features('http://x/cart', [it('button', 'Apply'), it('link', 'Another title')])[1], ui, 'user text in link names does not create novelty');
  assert.notEqual(features('http://x/cart', [it('button', 'Apply'), it('button', 'Remove')])[1], ui, 'a new control does');
});

test('coverage: merge, report what was NEVER reached, and enforce requirements', () => {
  const t = new Trace();
  t.routes['/cart'] = 3; t.milestones.add('cart'); t.inv('state:totals', false); t.inv('state:totals', false); t.check('checkout', true); t.skip('error: no element matches button "X"');
  const a = t.toCoverage(10, { viewport: 'desktop', browser: 'chromium', profile: '' });
  const b = new Trace().toCoverage(5, { viewport: 'mobile', browser: 'chromium', profile: '' });
  const m = mergeCoverage([a, b]);
  assert.equal(m.runs, 2);
  assert.equal(m.actions, 15);
  assert.deepEqual(m.configs, ['desktop/chromium', 'mobile/chromium']);
  const txt = formatCoverage(m, { milestones: ['cart', 'review'], invariants: ['totals', 'coupon'], checks: ['checkout', 'never'] });
  assert.match(txt, /NEVER: review/);
  assert.match(txt, /NEVER asserted: coupon/);
  assert.match(txt, /not run: never/);
  assert.deepEqual(unmetRequirements(m, ['milestone:cart', 'invariant:totals>=2', 'route:/cart', 'check:checkout']), []);
  assert.deepEqual(unmetRequirements(m, ['reached:review', 'asserted:totals>=3', 'bogus']).map((s) => s.split(':').slice(0, 2).join(':')), ['reached:review', 'asserted:totals>=3', 'bogus: bad requirement (milestone']);
  assert.equal(skipClass('error: Timeout 1500ms exceeded.'), 'timeout');
});

test('corpus: deterministic picks per seed, absorbs only new features, persists', () => {
  const dir = tmp('fz-corpus-');
  const c = new Corpus(path.join(dir, 'c.json'));
  const o = { actions: [['click', 'a'], ['click', 'b'], ['click', 'c']], features: [['route:/a', 0], ['route:/b', 2], ['ms:review', 3]] } as unknown as RunOutcome;
  assert.equal(c.absorb(o), 2);
  assert.equal(c.absorb(o), 0, 'nothing new the second time');
  assert.deepEqual(c.entries.map((e) => e.actions.length), [2, 3]);
  assert.deepEqual(c.entries[1].milestones, ['review']);
  c.save();
  const d = new Corpus(path.join(dir, 'c.json'));
  assert.equal(d.size, 2);
  assert.deepEqual(d.pick(7, 1), d.pick(7, 1));
  assert.equal(d.pick(7, 0), null);
  assert.equal(new Corpus(null).pick(1, 1), null);
});

test('junit escapes and counts; annotations encode newlines', () => {
  const x = junit('fz', [{ name: 'a <b>', classname: 'c', ms: 1500 }, { name: 'f', classname: 'c', ms: 1, failure: { message: 'x & "y"', body: 'line1\nline2' } }, { name: 's', classname: 'c', ms: 0, skipped: 'later' }]);
  assert.match(x, /tests="3" failures="1" skipped="1"/);
  assert.match(x, /name="a &lt;b&gt;"/);
  assert.match(x, /message="x &amp; &quot;y&quot;"/);
  assert.equal(annotation('error', 'fz: layout', 'a\nb'), '::error title=fz%3A layout::a%0Ab');
});

test('bundled browser: unpack verifies the hash and extracts a brotli tar (chunks, nested dirs, modes)', async () => {
  const src = tmp('fz-src-');
  fs.mkdirSync(path.join(src, 'locales'));
  fs.writeFileSync(path.join(src, 'chrome-headless-shell'), '#!/bin/sh\necho hi\n', { mode: 0o755 });
  fs.writeFileSync(path.join(src, 'locales', 'en-US.pak'), crypto.randomBytes(3000));
  fs.writeFileSync(path.join(src, `${'n'.repeat(120)}.bin`), 'long name');
  const tar = execFileSync('tar', ['-cf', '-', '-C', src, '.']);
  const br = zlib.brotliCompressSync(tar);
  const vdir = tmp('fz-vendor-');
  const half = Math.floor(br.length / 2);
  fs.writeFileSync(path.join(vdir, 'p0'), br.subarray(0, half));
  fs.writeFileSync(path.join(vdir, 'p1'), br.subarray(half));
  const m: VendorManifest = { version: '1', revision: '1', executable: 'chrome-headless-shell', parts: ['p0', 'p1'], sha256: crypto.createHash('sha256').update(br).digest('hex') };
  const dest = path.join(tmp('fz-dest-'), 'x');
  await unpack(vdir, m, dest);
  assert.equal(fs.readFileSync(path.join(dest, 'locales', 'en-US.pak')).length, 3000);
  assert.equal(fs.statSync(path.join(dest, 'chrome-headless-shell')).mode & 0o111, 0o111, 'executable bit kept');
  assert.equal(fs.readFileSync(path.join(dest, `${'n'.repeat(120)}.bin`), 'utf8'), 'long name');
  assert.ok(fs.existsSync(path.join(dest, '.complete')));
  await assert.rejects(unpack(vdir, { ...m, sha256: '0'.repeat(64) }, path.join(dest, '..', 'y')), /corrupt/);
});

test('fz init writes an ESM .mts config that loads in an explicitly CommonJS project', () => {
  const dir = tmp('fz-cjs-');
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'host', type: 'commonjs' }));
  const fz = (...a: string[]) => spawnSync(process.execPath, [path.join(ROOT, 'bin', 'fz.js'), ...a], { cwd: dir, encoding: 'utf8' });
  const init = fz('init', '--url', 'http://localhost:9');
  assert.equal(init.status, 0, init.stdout + init.stderr);
  assert.ok(fs.existsSync(path.join(dir, 'fuzz.config.mts')));
  assert.ok(!fs.readFileSync(path.join(dir, 'fuzz.config.mts'), 'utf8').includes('tiptap'), 'no editor unless asked');
  const cfg = fz('config', '--json');
  assert.equal(cfg.status, 0, cfg.stdout + cfg.stderr);
  assert.equal(JSON.parse(cfg.stdout).data.baseURL, 'http://localhost:9');
  assert.equal(fz('init').status, 1, 'refuses to overwrite');
  const ed = fz('init', '--force', '--editor', 'contenteditable');
  assert.equal(ed.status, 0, ed.stdout);
  assert.equal(fz('config').status, 0);
});

test('requires: prerequisites run first, recursively; unknown and cyclic ones are errors', () => {
  const ms = { a: { steps: ['goto /a'] }, b: { steps: ['click x'], requires: ['a'] }, c: { steps: ['expect y visible'], requires: ['b'] } };
  assert.deepEqual(expandRequires(ms, 'c'), ['goto /a', 'click x', 'expect y visible']);
  assert.throws(() => expandRequires({ a: { steps: [], requires: ['zz'] } }, 'a'), /unknown flow zz/);
  assert.throws(() => expandRequires({ a: { steps: [], requires: ['b'] }, b: { steps: [], requires: ['a'] } }, 'a'), /cycle/);
});

test('export: fz actions become native Playwright; macros expand; collab is refused', () => {
  const cfg = { macros: { 'apply': { args: ['code'], steps: [`type 'textbox "Coupon code"' {code}`, `click 'button "Apply"'`] } }, fuzz: { outsidePoint: [2, 2] } } as never;
  assert.deepEqual(translate(['click', 'button "Add Widget to cart" #2'], cfg), [`await page.getByRole("button", { name: "Add Widget to cart", exact: true }).nth(1).click();`, 'await fz.quiet();']);
  assert.deepEqual(translate(['expect', 'textbox "Title"', 'value=Q3'], cfg), [`await expect(page.getByRole("textbox", { name: "Title", exact: true })).toHaveValue("Q3");`]);
  assert.deepEqual(translate(['expect', 'status "Total"', 'text~=^\\$80'], cfg), [`await expect(page.getByRole("status", { name: "Total", exact: true })).toHaveText(new RegExp("^\\\\$80"));`]);
  assert.deepEqual(translate(['expect', 'row', 'count=3'], cfg), [`await expect(page.getByRole("row").filter({ visible: true })).toHaveCount(3);`]);
  assert.deepEqual(translate(['press', 'Mod+B', 'ArrowLeft*3'], cfg), [`await page.keyboard.press("ControlOrMeta+B");`, `for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowLeft");`, 'await fz.quiet();']);
  const exp = translate(['apply', 'SAVE20'], cfg);
  assert.ok(exp.some((l) => l.includes('keyboard.type("SAVE20")')), exp.join('\n'));
  assert.deepEqual(translate(['fault', 'offline', '2'], cfg), [`await fz.run(["fault","offline","2"]);`]);
  assert.throws(() => translate(['@a', 'click', 'x'], cfg), /collab/);
  const spec = specOf({ title: 't', failure: { invariant: 'layout', message: 'overflow' }, viewport: 'mobile', setup: [['reset'], ['login'], ['open-doc', 'products']], actions: [['click', 'button "A"']], configImport: './fuzz.config.mts', helperImport: 'fz/playwright', source: 'repro/x' }, cfg);
  assert.match(spec, /await fz\.viewport\("mobile"\);/);
  assert.match(spec, /await fz\.openDoc\("products"\);/);
  assert.match(spec, /await fz\.verify\(\);\n\}\);/);
});

test('docText reads DOM-tree editor states too', () => {
  assert.equal(docText([{ t: 'p', c: ['Hello ', { t: 'b', c: ['world'] }] }, { t: 'p', c: ['two'] }]).trim(), 'Hello world\ntwo');
});

const runOf = (viewport: string, profile: string, ms: string[], asserted: string[], at: string[] = []) => {
  const t = new Trace();
  for (const m of ms) t.milestones.add(m);
  for (const a of asserted) t.inv(`state:${a}`);
  for (const x of at) t.assertedAt.add(x);
  return t.toCoverage(5, { viewport, browser: 'chromium', profile });
};

test('qualified requirements: all terms in ONE run, in the named configuration', () => {
  // Pieces exist, but in different runs/configs: the aggregate would pass, the per-run check must not.
  const c: Coverage = mergeCoverage([
    runOf('mobile', 'returning', ['confirmed'], []),
    runOf('desktop', 'returning', ['confirmed'], ['final-total'], ['final-total@confirmed']),
    runOf('mobile', 'new', ['confirmed'], ['final-total'], ['final-total@confirmed']),
  ]);
  assert.deepEqual(unmetRequirements(c, ['milestone:confirmed', 'invariant:final-total']), [], 'aggregate is satisfied');
  const r = '[viewport=mobile,profile=returning]milestone:confirmed+invariant:final-total@confirmed';
  const [miss] = unmetRequirements(c, [r]);
  assert.match(miss, /got 0 runs with all of it \(of 1 matching runs; separately: milestone:confirmed 1, invariant:final-total@confirmed 0\)/);
  assert.deepEqual(unmetRequirements(c, ['[profile=returning]milestone:confirmed+invariant:final-total@confirmed']), []);
  assert.deepEqual(unmetRequirements(c, ['[viewport=mobile]milestone:confirmed>=2']), []);
  assert.equal(unmetRequirements(c, ['[viewport=mobile]milestone:confirmed>=3']).length, 1);
  assert.deepEqual(unmetRequirements(c, ['invariant:final-total@confirmed>=2']), [], '@milestone works in aggregate form too (runs)');
  assert.match(unmetRequirements(c, ['[colour=red]milestone:x'])[0], /bad requirement/);
  const txt = formatCoverage(c, { milestones: ['confirmed'], invariants: [], checks: [] });
  assert.match(txt, /by config: mobile\/chromium\/returning confirmed 1\/1 \| desktop\/chromium\/returning confirmed 1\/1 \| mobile\/chromium\/new confirmed 1\/1/);
});

test('listOpt keeps qualifier commas; parseDuration', () => {
  assert.deepEqual(listOpt(['[viewport=mobile,profile=a]milestone:x+check:y,route:/a', 'milestone:z']), ['[viewport=mobile,profile=a]milestone:x+check:y', 'route:/a', 'milestone:z']);
  assert.equal(parseDuration('90s'), 90000);
  assert.equal(parseDuration('2m'), 120000);
  assert.equal(parseDuration('250ms'), 250);
  assert.throws(() => parseDuration('soon'));
});

test('corpus: format-versioned, provenance recorded, stale prefixes pruned and their features forgotten', () => {
  const dir = tmp('fz-corpus2-');
  const f = path.join(dir, 'c.json');
  fs.writeFileSync(f, JSON.stringify({ entries: [{ actions: [['x']], found: ['route:/a'], milestones: [] }], known: ['route:/a'] }));
  const old = new Corpus(f);
  assert.equal(old.load.status, 'incompatible', 'format 1 files are ignored, not misread');
  assert.equal(old.size, 0);
  const c = new Corpus(f);
  c.absorb({ actions: [['a'], ['b']], features: [['route:/b', 1], ['ms:review', 2]] } as unknown as RunOutcome);
  const [e1, e2] = c.entries;
  for (let i = 0; i < 3; i++) c.replayed(e1, 2);
  c.replayed(e2, 0);
  assert.ok(isStale(e1) && !isStale(e2));
  process.env.FZ_CORPUS_SOURCE = 'main@abc1234';
  c.save();
  delete process.env.FZ_CORPUS_SOURCE;
  const d = new Corpus(f);
  assert.equal(d.load.status, 'loaded');
  assert.match(d.load.detail, /from main@abc1234/);
  assert.equal(d.size, 1, 'stale entries are not picked');
  assert.equal(d.prune(), 1);
  assert.ok(!d.known.has('route:/b'), 'a fresh run can donate a working prefix for what the stale one found');
  assert.ok(d.known.has('ms:review'));
  assert.equal(JSON.parse(fs.readFileSync(f, 'utf8')).format, CORPUS_FORMAT);
});

test('inspect: live values are shown; empty live regions are not', () => {
  const ts = leaves(`- main [ref=e1]:
  - status "Total" [ref=e2]: $90.00
  - status "Save state" [ref=e3]
  - alert [ref=e4]: Unknown coupon`);
  assert.equal(formatLive(ts), '= status "Total" "$90.00"\n= alert "Unknown coupon"');
});
