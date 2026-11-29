// Declarative AppAdapter: wire most apps from config, no adapter code.
// Every string may contain {tenant}, {profile} (and {id} for openDoc); commands also get
// FZ_TENANT / FZ_BASE_URL in their environment.
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import type { AdapterCtx, AppAdapter } from '../../core/types.ts';
import { locate, parseTarget } from '../../core/inspect.ts';

type Req = ({ post: string; data?: unknown } | { get: string }) & { headers?: Record<string, string> };
type Cmd = { command: string };

export interface HttpAppSpec {
  name: string;
  /** Set when login/seed/reset honour {tenant}: enables parallel workers/sessions on one backend. */
  isolated?: boolean;
  /**
   * Send the tenant as this header on EVERY request from the browser context (page
   * fetches included), for backends that scope data by header, e.g. 'X-Tenant'.
   */
  tenantHeader?: string;
  /** Omit for apps without auth. */
  login?:
    | Req
    | { storageState: string }
    | { form: { url: string; fields: Record<string, string>; submit: string; waitForURL?: string } };
  reset?: Req | Cmd;
  /** POST all (or one named) fixtures as `{ [key]: fixtures, tenant }`, or run a command (FZ_FIXTURE set). */
  seed?: { post: string; key?: string } | Cmd;
  /**
   * The page under test: `url` may contain {id} (the fixture/doc id `fz open-doc <id>` and
   * fuzz.doc pass); `ready` is a target that proves it rendered. For apps that are not
   * document editors, `start` is the same thing under a plainer name.
   */
  openDoc?: { url: string; ready?: string };
  start?: { url: string; ready?: string };
  /** Saved indicator: a target whose text must equal `text`; or wait for network idle. */
  settle?: { status: string; text: string; timeoutMs?: number } | { networkIdle: true };
}

const sub = (v: unknown, vars: Record<string, string>): unknown =>
  typeof v === 'string' ? v.replace(/\{(\w+)\}/g, (m, k) => vars[k] ?? m)
    : Array.isArray(v) ? v.map((x) => sub(x, vars))
      : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, sub(x, vars)])) : v;

async function request(ctx: AdapterCtx, r: Req, label: string) {
  const vars = { tenant: ctx.tenant, profile: ctx.profile ?? '' };
  const headers = r.headers ? (sub(r.headers, vars) as Record<string, string>) : undefined;
  const res = 'post' in r
    ? await ctx.context.request.post(sub(r.post, vars) as string, { data: sub(r.data ?? { tenant: '{tenant}', ...(ctx.profile ? { profile: '{profile}' } : {}) }, vars), headers })
    : await ctx.context.request.get(sub(r.get, vars) as string, { headers });
  if (!res.ok()) throw new Error(`${label}: ${'post' in r ? r.post : r.get} -> ${res.status()} (app running in dev/test mode at ${ctx.baseURL}?)`);
}

function command(ctx: AdapterCtx, c: Cmd, env: Record<string, string> = {}) {
  execSync(sub(c.command, { tenant: ctx.tenant, profile: ctx.profile ?? '' }) as string, { stdio: 'pipe', env: { ...process.env, FZ_TENANT: ctx.tenant, FZ_PROFILE: ctx.profile ?? '', FZ_BASE_URL: ctx.baseURL, ...env } });
}

function fixtures(dir: string, name?: string) {
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json') && (!name || f === `${name}.json`));
  if (name && !files.length) throw new Error(`fixture ${name} not found in ${dir}`);
  return files.map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));
}

const target = (t: string) => {
  const d = parseTarget(t);
  if (!d) throw new Error(`bad target in adapter spec: ${t}`);
  return d;
};

export function httpApp(spec: HttpAppSpec): AppAdapter {
  const open = spec.openDoc ?? spec.start;
  if (!open) throw new Error(`httpApp ${spec.name}: set start: { url, ready } (or openDoc for document apps)`);
  return {
    name: spec.name,
    isolated: spec.isolated,
    async login(ctx) {
      if (spec.tenantHeader) await ctx.context.setExtraHTTPHeaders({ [spec.tenantHeader]: ctx.tenant });
      const l = spec.login;
      if (!l) return;
      if ('storageState' in l) {
        // Captured once with `fz auth-save` after a real (SSO/MFA) login.
        const st = JSON.parse(fs.readFileSync(l.storageState, 'utf8'));
        await ctx.context.addCookies(st.cookies ?? []);
        for (const o of st.origins ?? []) {
          await ctx.context.addInitScript(({ origin, items }) => {
            if (location.origin === origin) for (const { name, value } of items) localStorage.setItem(name, value);
          }, { origin: o.origin, items: o.localStorage ?? [] });
        }
      } else if ('form' in l) {
        const f = l.form;
        await ctx.page.goto(f.url);
        for (const [t, val] of Object.entries(f.fields)) await locate(ctx.page, target(t)).fill(sub(val, { tenant: ctx.tenant, profile: ctx.profile ?? '' }) as string);
        await locate(ctx.page, target(f.submit)).click();
        if (f.waitForURL) await ctx.page.waitForURL(new RegExp(f.waitForURL));
        else await ctx.page.waitForLoadState('networkidle');
      } else await request(ctx, l, 'login');
    },
    async reset(ctx) {
      // reset/seed may run before login: make sure the tenant header is already in place.
      if (spec.tenantHeader) await ctx.context.setExtraHTTPHeaders({ [spec.tenantHeader]: ctx.tenant });
      if (!spec.reset) return;
      if ('command' in spec.reset) command(ctx, spec.reset);
      else await request(ctx, spec.reset, 'reset');
    },
    async seed(ctx, name) {
      const sd = spec.seed;
      if (spec.tenantHeader) await ctx.context.setExtraHTTPHeaders({ [spec.tenantHeader]: ctx.tenant });
      if (!sd) return;
      if ('command' in sd) return command(ctx, sd, name ? { FZ_FIXTURE: name } : {});
      await request(ctx, { post: sd.post, data: { [sd.key ?? 'docs']: fixtures(ctx.fixturesDir, name), tenant: ctx.tenant } }, 'seed');
    },
    async openDoc(ctx, id) {
      await ctx.page.goto(sub(open.url, { id: encodeURIComponent(id), tenant: ctx.tenant, profile: ctx.profile ?? '' }) as string, { waitUntil: 'domcontentloaded' });
      if (!open.ready) return void (await ctx.page.waitForLoadState('load'));
      await locate(ctx.page, target(open.ready)).waitFor({ timeout: 10000 }).catch((e) => {
        throw new Error(/login|sign-?in/i.test(ctx.page.url()) ? `redirected to ${new URL(ctx.page.url()).pathname}: run \`fz login\` first` : `${open.ready} did not appear for ${id}: ${e.message.split('\n')[0]}`);
      });
    },
    settle: spec.settle
      ? async (ctx) => {
          const st = spec.settle!;
          if ('networkIdle' in st) return void (await ctx.page.waitForLoadState('networkidle'));
          const loc = locate(ctx.page, target(st.status));
          const deadline = Date.now() + (st.timeoutMs ?? 5000);
          let last: string | null = null;
          while (Date.now() < deadline) {
            last = await loc.textContent({ timeout: 500 }).catch(() => null);
            if (last?.trim() === st.text) return;
            await ctx.page.waitForTimeout(50);
          }
          throw new Error(`${st.status} still reads ${JSON.stringify(last)} after ${st.timeoutMs ?? 5000}ms (expected ${JSON.stringify(st.text)})`);
        }
      : undefined,
  };
}
