// The comparison arm: one conventional happy-path e2e test, the kind most teams already have.
// Plain Playwright (no fz), the same bundled Chromium. Exit 0 = pass, 1 = fail.
//   SHOP_URL=http://localhost:5180 node bench/baseline.mjs
import { chromium } from 'playwright';
import { chromiumExecutable } from '../core/browser.ts';

const base = process.env.SHOP_URL ?? 'http://localhost:5180';
const exe = await chromiumExecutable();
const browser = await chromium.launch({ executablePath: exe.path, args: ['--disable-dev-shm-usage'] });
const fail = (m) => { console.log(`FAIL ${m}`); process.exitCode = 1; };
try {
  const context = await browser.newContext({ baseURL: base });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/login');
  await page.getByLabel('Email').fill('buyer@example.com');
  await page.getByLabel('Password').fill('pw');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByRole('button', { name: 'Add Widget to cart' }).click();
  await page.getByRole('textbox', { name: 'Coupon code' }).fill('SAVE20');
  await page.getByRole('button', { name: 'Apply' }).click();
  const cartTotal = await page.getByRole('status', { name: 'Total', exact: true }).innerText();
  if (cartTotal !== '$40.00') fail(`cart total ${cartTotal}, expected $40.00`);
  await page.getByRole('link', { name: 'Checkout' }).click();
  await page.getByRole('heading', { name: 'Review order' }).waitFor();
  const reviewTotal = await page.getByRole('status', { name: 'Total', exact: true }).innerText();
  if (reviewTotal !== '$40.00') fail(`review total ${reviewTotal}, expected $40.00`);
  await page.getByRole('button', { name: 'Place order' }).click();
  await page.getByRole('heading', { name: 'Order confirmed' }).waitFor();
  if (errors.length) fail(`page errors: ${errors.join('; ')}`);
  if (!process.exitCode) console.log('ok happy path');
} catch (e) {
  fail(e.message.split('\n')[0]);
} finally {
  await browser.close();
}
