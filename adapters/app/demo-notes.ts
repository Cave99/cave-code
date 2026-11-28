// AppAdapter for examples/demo-notes. Teleports use test-only HTTP
// endpoints that share the browser context's cookie jar.
import fs from 'node:fs';
import path from 'node:path';
import type { AdapterCtx, AppAdapter } from '../../core/types.ts';

function fixtures(dir: string, name?: string) {
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json') && (!name || f === `${name}.json`));
  if (name && !files.length) throw new Error(`fixture ${name} not found in ${dir}`);
  return files.map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));
}

async function post(ctx: AdapterCtx, url: string, data?: unknown) {
  const r = await ctx.context.request.post(url, { data: data ?? {} });
  if (!r.ok()) throw new Error(`${url} -> ${r.status()} (is the app running in dev/test mode at ${ctx.baseURL}?)`);
}

export const demoNotes: AppAdapter = {
  name: 'demo-notes',
  login: (ctx) => post(ctx, '/api/test/login'),
  reset: (ctx) => post(ctx, '/api/test/reset'),
  seed: (ctx, name) => post(ctx, '/api/test/seed', { docs: fixtures(ctx.fixturesDir, name) }),
  async openDoc(ctx, id) {
    await ctx.page.goto(`/doc/${encodeURIComponent(id)}`, { waitUntil: 'domcontentloaded' });
    await ctx.page.getByRole('textbox', { name: 'Note body' }).waitFor({ timeout: 10000 }).catch((e) => {
      throw new Error(ctx.page.url().endsWith('/login') ? 'redirected to /login: run `fz login` first' : `editor did not appear for doc ${id}: ${e.message.split('\n')[0]}`);
    });
  },
  async settle(ctx) {
    const status = ctx.page.getByRole('status');
    const deadline = Date.now() + 5000;
    while (Date.now() < deadline) {
      if ((await status.textContent().catch(() => null)) === 'Saved') return;
      await ctx.page.waitForTimeout(50);
    }
    throw new Error('save did not settle within 5s');
  },
};
