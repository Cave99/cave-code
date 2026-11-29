// The strong comparison arm: a parameterized Playwright suite of the kind a careful team writes
// for checkout. 4 baskets x coupon on/off x quantity edit after the coupon on/off x desktop/mobile
// = 32 scenarios, each asserting totals against the test's own pricing model at cart and review,
// that an edited quantity survives reload, that no page errors occur, and removing an item.
// It does not check layout or injection (typical suites don't). Plain Playwright, 4 workers,
// the same bundled Chromium. Prints one JSON line: { ok, failures, scenarios, secs }.
//   SHOP_URL=http://localhost:5180 node bench/param-suite.mjs
import { chromium } from 'playwright';
import { chromiumExecutable } from '../core/browser.ts';

const base = process.env.SHOP_URL ?? 'http://localhost:5180';
const PRICE = { Widget: 5000, Gadget: 3000, Gizmo: 2000 };
const BASKETS = [['Widget'], ['Widget', 'Gadget'], ['Gizmo', 'Gizmo', 'Gizmo'], ['Gadget', 'Gizmo']];
const VIEWPORTS = { desktop: { width: 1280, height: 800 }, mobile: { width: 375, height: 812 } };
const money = (c) => `$${(c / 100).toFixed(2)}`;
const scenarios = [];
for (const [bi, basket] of BASKETS.entries()) for (const coupon of [false, true]) for (const edit of [false, true]) for (const vp of Object.keys(VIEWPORTS)) scenarios.push({ name: `basket${bi}${coupon ? '+SAVE20' : ''}${edit ? '+edit' : ''}@${vp}`, basket, coupon, edit, vp });

const t0 = Date.now();
const browser = await chromium.launch({ executablePath: (await chromiumExecutable()).path, args: ['--disable-dev-shm-usage'] });
const failures = [];
async function run(sc, i) {
  const context = await browser.newContext({ baseURL: base, viewport: VIEWPORTS[sc.vp] });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const status = (n) => page.getByRole('status', { name: n, exact: true });
  const expectTotals = async (where, qty) => {
    const sub = Object.entries(qty).reduce((a, [p, q]) => a + PRICE[p] * q, 0);
    const disc = sc.coupon ? Math.round(sub * 0.2) : 0;
    for (const [n, want] of [['Subtotal', sub], ['Discount', disc], ['Total', sub - disc]]) {
      const got = await status(n).innerText({ timeout: 3000 });
      if (got !== money(want)) throw new Error(`${where}: ${n} ${got}, expected ${money(want)}`);
    }
  };
  try {
    await context.request.post('/api/test/reset', { data: { tenant: `param-${i}` } });
    await context.request.post('/api/test/login', { data: { tenant: `param-${i}` } });
    const qty = {};
    for (const p of sc.basket) {
      await page.goto('/products');
      await page.getByRole('button', { name: `Add ${p} to cart`, exact: true }).click();
      qty[p] = (qty[p] ?? 0) + 1;
    }
    if (sc.coupon) {
      await page.getByRole('textbox', { name: 'Coupon code', exact: true }).fill('SAVE20');
      await page.getByRole('button', { name: 'Apply', exact: true }).click();
    }
    await expectTotals('cart', qty);
    if (sc.edit) {
      const p = sc.basket[0];
      const box = page.getByRole('spinbutton', { name: `Quantity for ${p}`, exact: true });
      qty[p] += 1;
      await box.fill(String(qty[p]));
      await page.getByRole('status', { name: 'Save state', exact: true }).filter({ hasText: 'Saved' }).waitFor({ timeout: 3000 });
      await expectTotals('cart after quantity edit', qty);
      await page.reload();
      const kept = await box.inputValue();
      if (kept !== String(qty[p])) throw new Error(`quantity after reload ${kept}, expected ${qty[p]}`);
      await expectTotals('cart after reload', qty);
    }
    await page.getByRole('link', { name: 'Checkout', exact: true }).click();
    await page.getByRole('heading', { name: 'Review order', exact: true }).waitFor();
    await expectTotals('review', qty);
    await page.getByRole('link', { name: 'Back to cart', exact: true }).click();
    await page.getByRole('button', { name: `Remove ${Object.keys(qty)[0]}`, exact: true }).click();
    await page.waitForLoadState('load');
    if (errors.length) throw new Error(`page errors: ${errors.join('; ')}`);
  } catch (e) {
    failures.push(`${sc.name}: ${e.message.split('\n')[0]}`);
  } finally {
    await context.close();
  }
}
let next = 0;
await Promise.all(Array.from({ length: 4 }, async () => { while (next < scenarios.length) { const i = next++; await run(scenarios[i], i); } }));
await browser.close();
console.log(JSON.stringify({ ok: !failures.length, failures, scenarios: scenarios.length, secs: (Date.now() - t0) / 1000 }));
process.exitCode = failures.length ? 1 : 0;
