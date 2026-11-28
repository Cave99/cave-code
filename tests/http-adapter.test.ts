// httpApp(): tenant forwarding (URL, body, command env), seeding, login modes,
// settle and error handling, against fake Playwright objects (no browser).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { httpApp } from '../adapters/app/http.ts';
import type { AdapterCtx } from '../core/types.ts';

type Call = { method: string; url: string; data?: unknown; headers?: Record<string, string> };

function fakeCtx(o: { status?: number; statusText?: () => string | null; url?: string; tenant?: string } = {}) {
  const calls: Call[] = [];
  const cookies: unknown[] = [];
  const inits: unknown[] = [];
  const extra: Record<string, string>[] = [];
  const gotos: string[] = [];
  const res = { ok: () => (o.status ?? 200) < 400, status: () => o.status ?? 200 };
  const loc = {
    nth: () => loc,
    waitFor: async () => { if (o.url?.includes('login')) throw new Error('timeout'); },
    textContent: async () => (o.statusText ? o.statusText() : 'Saved'),
  };
  const page = {
    goto: async (u: string) => { gotos.push(u); },
    url: () => o.url ?? 'http://app/doc/x',
    getByRole: () => loc,
    getByTestId: () => loc,
    waitForTimeout: async () => {},
    waitForLoadState: async () => {},
  };
  const context = {
    request: {
      post: async (url: string, opts: { data?: unknown; headers?: Record<string, string> }) => { calls.push({ method: 'POST', url, data: opts.data, ...(opts.headers ? { headers: opts.headers } : {}) }); return res; },
      get: async (url: string, opts: { headers?: Record<string, string> } = {}) => { calls.push({ method: 'GET', url, ...(opts.headers ? { headers: opts.headers } : {}) }); return res; },
    },
    setExtraHTTPHeaders: async (h: Record<string, string>) => { extra.push(h); },
    addCookies: async (c: unknown[]) => { cookies.push(...c); },
    addInitScript: async (_fn: unknown, arg: unknown) => { inits.push(arg); },
  };
  const fixturesDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fz-fx-'));
  fs.writeFileSync(path.join(fixturesDir, 'welcome.json'), JSON.stringify({ id: 'welcome' }));
  fs.writeFileSync(path.join(fixturesDir, 'scratch.json'), JSON.stringify({ id: 'scratch' }));
  const ctx = { page, context, baseURL: 'http://app', fixturesDir, tenant: o.tenant ?? 't-1' } as unknown as AdapterCtx;
  return { ctx, calls, cookies, inits, gotos, extra };
}

const base = { name: 'x', openDoc: { url: '/doc/{id}?t={tenant}', ready: 'textbox "Body"' } };

test('login/reset POST default body carries the tenant; {tenant} is substituted in URL and data', async () => {
  const f = fakeCtx({ tenant: 'w3' });
  const app = httpApp({ ...base, isolated: true, login: { post: '/api/{tenant}/login' }, reset: { post: '/api/reset', data: { scope: '{tenant}', keep: ['{tenant}-a', 1] } } });
  assert.equal(app.isolated, true);
  await app.login(f.ctx);
  await app.reset(f.ctx);
  assert.deepEqual(f.calls, [
    { method: 'POST', url: '/api/w3/login', data: { tenant: 'w3' } },
    { method: 'POST', url: '/api/reset', data: { scope: 'w3', keep: ['w3-a', 1] } },
  ]);
});

test('GET requests substitute the tenant too', async () => {
  const f = fakeCtx({ tenant: 'q' });
  await httpApp({ ...base, login: { get: '/auth?tenant={tenant}' } }).login(f.ctx);
  assert.deepEqual(f.calls, [{ method: 'GET', url: '/auth?tenant=q' }]);
});

test('seed posts all fixtures, or one by name, under the configured key with the tenant', async () => {
  const f = fakeCtx({ tenant: 'z' });
  const app = httpApp({ ...base, login: { post: '/l' }, seed: { post: '/seed', key: 'items' } });
  await app.seed(f.ctx);
  await app.seed(f.ctx, 'scratch');
  const [all, one] = f.calls.map((c) => c.data as { items: { id: string }[]; tenant: string });
  assert.deepEqual(all.items.map((d) => d.id).sort(), ['scratch', 'welcome']);
  assert.equal(all.tenant, 'z');
  assert.deepEqual(one.items.map((d) => d.id), ['scratch']);
  await assert.rejects(app.seed(f.ctx, 'nope'), /fixture nope not found/);
});

test('non-2xx responses fail loudly with the endpoint and status', async () => {
  const f = fakeCtx({ status: 404 });
  await assert.rejects(httpApp({ ...base, login: { post: '/api/test/login' } }).login(f.ctx), /login: \/api\/test\/login -> 404/);
});

test('shell commands get FZ_TENANT, FZ_BASE_URL, FZ_FIXTURE and {tenant} substitution', async () => {
  const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'fz-cmd-')), 'env.txt');
  const cmd = `node -e "require('fs').appendFileSync('${out}', [process.env.FZ_TENANT, process.env.FZ_BASE_URL, process.env.FZ_FIXTURE || '-', process.argv[1]].join(' ') + '\\n')" {tenant}`;
  const f = fakeCtx({ tenant: 'cmd-t' });
  const app = httpApp({ ...base, login: { post: '/l' }, reset: { command: cmd }, seed: { command: cmd } });
  await app.reset(f.ctx);
  await app.seed(f.ctx, 'welcome');
  assert.deepEqual(fs.readFileSync(out, 'utf8').trim().split('\n'), ['cmd-t http://app - cmd-t', 'cmd-t http://app welcome cmd-t']);
});

test('a failing shell command rejects', async () => {
  const f = fakeCtx();
  await assert.rejects(Promise.resolve().then(() => httpApp({ ...base, login: { post: '/l' }, reset: { command: 'node -e "process.exit(3)"' } }).reset(f.ctx)));
});

test('storageState login restores cookies and per-origin localStorage', async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'fz-ss-')), 'auth.json');
  fs.writeFileSync(file, JSON.stringify({ cookies: [{ name: 'sid', value: 'v', domain: 'app', path: '/' }], origins: [{ origin: 'http://app', localStorage: [{ name: 'k', value: '1' }] }] }));
  const f = fakeCtx();
  await httpApp({ ...base, login: { storageState: file } }).login(f.ctx);
  assert.equal((f.cookies[0] as { name: string }).name, 'sid');
  assert.deepEqual(f.inits, [{ origin: 'http://app', items: [{ name: 'k', value: '1' }] }]);
  assert.equal(f.calls.length, 0, 'no HTTP login');
});

test('optional reset/seed are no-ops when not configured', async () => {
  const f = fakeCtx();
  const app = httpApp({ ...base, login: { post: '/l' } });
  await app.reset(f.ctx);
  await app.seed(f.ctx);
  assert.equal(f.calls.length, 0);
  assert.equal(app.settle, undefined);
});

test('openDoc substitutes {id} (URL-encoded) and {tenant}; a login redirect gets a clear message', async () => {
  const f = fakeCtx({ tenant: 'tt' });
  await httpApp(base as never).openDoc(f.ctx, 'a b/c');
  assert.deepEqual(f.gotos, ['/doc/a%20b%2Fc?t=tt']);
  const g = fakeCtx({ url: 'http://app/login' });
  await assert.rejects(httpApp(base as never).openDoc(g.ctx, 'x'), /redirected to \/login: run `fz login` first/);
});

test('settle polls the status target until it reads the saved text, or times out with what it saw', async () => {
  let n = 0;
  const f = fakeCtx({ statusText: () => (++n < 3 ? 'Saving…' : 'Saved') });
  await httpApp({ ...base, login: { post: '/l' }, settle: { status: 'status', text: 'Saved' } }).settle!(f.ctx);
  assert.ok(n >= 3);
  const g = fakeCtx({ statusText: () => 'Offline, retrying…' });
  await assert.rejects(httpApp({ ...base, login: { post: '/l' }, settle: { status: 'status', text: 'Saved', timeoutMs: 100 } }).settle!(g.ctx), /still reads "Offline, retrying…"/);
});

test('tenant headers: per-request headers substitute {tenant}; tenantHeader stamps the whole context before any teleport', async () => {
  const f = fakeCtx({ tenant: 'hx' });
  const app = httpApp({ ...base, tenantHeader: 'X-Tenant', login: { post: '/l', headers: { 'X-Org': 'org-{tenant}' } }, reset: { post: '/r' } });
  await app.reset(f.ctx);
  await app.login(f.ctx);
  assert.deepEqual(f.extra[0], { 'X-Tenant': 'hx' }, 'header set before reset (reset can precede login)');
  assert.deepEqual(f.calls[1], { method: 'POST', url: '/l', data: { tenant: 'hx' }, headers: { 'X-Org': 'org-hx' } });
});
