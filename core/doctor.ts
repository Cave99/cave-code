// `fz doctor`: is this project wired up correctly? Walks the integration in the order it
// breaks (runtime, browser, config, app reachable, reset/seed/login/open, saved signal, oracles)
// and names a concrete fix for each failure. Exit 0 only when a fuzz run can work.
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { chromium, firefox, webkit } from 'playwright';
import { Session, launch, type Cfg, type Result } from './session.ts';
import { chromiumExecutable, missingLibraries, platformKey, readManifest, vendorDir } from './browser.ts';
import { workerIsolationError } from './local.ts';
import { parseTarget } from './inspect.ts';
import { milestoneSpec } from './state.ts';
import { tokenize } from './shell.ts';

interface Line { ok: boolean | 'warn'; what: string; detail: string; fix?: string }

const time = async <T,>(f: () => Promise<T>): Promise<[T, number]> => { const t = Date.now(); const r = await f(); return [r, Date.now() - t]; };
const first = (e: unknown) => String((e as Error).message ?? e).split('\n')[0].replace(/\x1b\[[0-9;]*m/g, '');

export async function doctor(cfg: Cfg, args: string[]): Promise<Result> {
  const { values: v } = parseArgs({ args, options: { json: { type: 'boolean' }, 'no-app': { type: 'boolean' } }, strict: true });
  const out: Line[] = [];
  const push = (l: Line) => out.push(l);

  const [maj, min] = process.versions.node.split('.').map(Number);
  push({ ok: maj > 22 || (maj === 22 && min >= 6), what: 'node', detail: process.versions.node, fix: 'install Node >= 22.6 (22.18+ recommended)' });

  // Browser: the bundled one must unpack and launch.
  let browserOk = false;
  try {
    const [exe, ms] = await time(() => chromiumExecutable());
    const m = readManifest();
    if (exe.path) {
      const libs = await missingLibraries(exe.path);
      if (libs.length) push({ ok: false, what: 'browser libs', detail: `missing ${libs.join(', ')}`, fix: `install the OS packages (Debian/Ubuntu: \`sudo npx playwright install-deps chromium\`; list: ${path.join(vendorDir(), 'deb.deps')})` });
    }
    const [b, lms] = await time(() => launch(true, 'chromium'));
    push({ ok: true, what: 'browser', detail: `chromium ${b.version()} from ${exe.source} (unpack ${ms}ms, launch ${lms}ms)${m ? '' : ` — no bundled build for ${platformKey()}`}` });
    await b.close();
    browserOk = true;
  } catch (e) {
    push({ ok: false, what: 'browser', detail: first(e), fix: readManifest() ? 'see the missing-libs line above, or set FZ_CHROMIUM=/path/to/chrome' : `no bundled Chromium for ${platformKey()}: run \`npx playwright install chromium\` or set FZ_CHROMIUM` });
  }
  for (const [name, t] of [['firefox', firefox], ['webkit', webkit]] as const) {
    const want = cfg.fuzz.browsers.includes(name) || cfg.browser === name;
    const has = fs.existsSync(t.executablePath());
    if (want || has) push({ ok: has ? true : 'warn', what: name, detail: has ? 'installed' : 'configured but not installed', fix: `npx playwright install ${name}` });
  }
  if (!cfg.headless) push({ ok: fs.existsSync(chromium.executablePath()) ? true : 'warn', what: 'headed', detail: 'headless: false needs Playwright\'s full Chromium (the bundled shell has no window)', fix: 'npx playwright install chromium' });

  const cfgFile = ['fuzz.config.ts', 'fuzz.config.mts', 'fuzz.config.mjs', 'fuzz.config.js', 'fuzz.config.cjs'].map((f) => path.join(cfg.root, f)).find((f) => fs.existsSync(f));
  push({ ok: true, what: 'config', detail: `${path.relative(process.cwd(), cfgFile ?? cfg.root) || cfgFile} (app ${cfg.app.name}${cfg.editor ? `, editor ${cfg.editor.name}` : ''})` });
  const iso = workerIsolationError(cfg, cfg.fuzz.workers);
  push({ ok: iso ? false : true, what: 'workers', detail: iso ? `${cfg.fuzz.workers} configured` : `${cfg.fuzz.workers} (${cfg.app.isolated ? 'tenant-isolated' : cfg.fuzz.workerBaseURLs?.length ? 'one base URL each' : 'single worker'})`, fix: iso ?? undefined });

  // Oracles: targets must parse; flag the "green means nothing crashed" setup.
  const bad: string[] = [];
  for (const [n, inv] of Object.entries(cfg.invariants)) {
    if (inv.when && !parseTarget(inv.when)) bad.push(`invariant ${n}: when ${inv.when}`);
    for (const l of inv.expect ?? []) if (!tokenize(l)[0]) bad.push(`invariant ${n}: ${l}`);
    if (!inv.expect?.length && !inv.assert) bad.push(`invariant ${n}: needs expect or assert`);
  }
  for (const [n, m] of Object.entries(cfg.milestones)) { const s = milestoneSpec(m); if (s.when && !parseTarget(s.when)) bad.push(`milestone ${n}: ${s.when}`); }
  if (bad.length) push({ ok: false, what: 'oracles', detail: bad.join('; '), fix: 'targets are role "name", tid=..., or role #n' });
  else push({ ok: Object.keys(cfg.checks).length + Object.keys(cfg.invariants).length ? true : 'warn', what: 'oracles', detail: `${Object.keys(cfg.checks).length} checks, ${Object.keys(cfg.invariants).length} invariants, ${Object.keys(cfg.milestones).length} milestones`, fix: 'add invariants (business rules) or checks: without them green means "nothing crashed", not "right result"' });

  if (!v['no-app'] && browserOk) {
    // App reachable at all?
    let up = false;
    try {
      const [r, ms] = await time(() => fetch(cfg.baseURL, { redirect: 'manual' }));
      up = r.status < 500;
      push({ ok: up, what: 'app', detail: `${cfg.baseURL} -> ${r.status} (${ms}ms)`, fix: 'the app answers 5xx on its base URL' });
    } catch (e) {
      push({ ok: false, what: 'app', detail: `${cfg.baseURL}: ${first((e as Error & { cause?: Error }).cause ?? e)}`, fix: 'start the app (dev/test mode), or set baseURL / FZ_BASE_URL' });
    }
    if (up) {
      const s = new Session(cfg, { id: 'doctor', tenant: `doctor-${process.pid}` });
      await s.start({ headless: true });
      const hints: Record<string, string> = {
        reset: 'reset must wipe test data: { post: "/api/test/reset" } or { command: "npm run db:reset" } (FZ_TENANT is set)',
        seed: 'seed loads fixtures/*.json: { post, key } or { command }; or remove it if the app needs no data',
        login: 'login: { post: test endpoint } | { form: {...} } | { storageState } (fz auth-save after a real login)',
        'open-doc': `openDoc/start must reach a page where its ready target is visible; check the URL and the ready target with \`fz goto <url> && fz inspect\``,
      };
      try {
        for (const step of [['reset'], ['seed'], ['login'], ['open-doc', cfg.fuzz.doc]]) {
          const [r, ms] = await time(() => s.run(step));
          push({ ok: r.ok, what: step.join(' '), detail: r.ok ? `${ms}ms` : r.text.replace(/^error: /, ''), fix: hints[step[0]] });
          if (!r.ok) break;
          if (step[0] === 'open-doc') {
            const errs = s.errors.drain();
            if (errs.length) push({ ok: 'warn', what: 'page errors', detail: `${errs.length} on load: ${errs.slice(0, 2).map((e) => `${e.kind}: ${e.message}`).join('; ')}`, fix: 'fix them, or allowlist known noise in `allowlist` (every fuzz step fails on these)' });
            if (cfg.editor) {
              const [ok, ems] = await time(() => cfg.editor!.ready(s.page).then(() => true, () => false));
              push({ ok, what: 'editor', detail: ok ? `${cfg.editor.name} ready (${ems}ms)` : `${cfg.editor.name} handle not found`, fix: 'expose the editor handle behind your dev flag (see the adapter), or remove `editor` from the config' });
            }
            if (cfg.app.settle) {
              const [r2, sms] = await time(() => s.run(['settle']));
              push({ ok: r2.ok, what: 'settle', detail: r2.ok ? `saved signal seen (${sms}ms)` : r2.text.replace(/^error: /, ''), fix: 'settle must resolve once saves persisted: point it at your "Saved" status text, or use { networkIdle: true }' });
            } else push({ ok: 'warn', what: 'settle', detail: 'no settle(): round-trip (save + reload) is off', fix: 'add settle: { status: \'status\', text: \'Saved\' } or { networkIdle: true }' });
            const lay = await s.layout();
            push({ ok: lay.length ? 'warn' : true, what: 'layout', detail: lay.length ? `${lay.length} issue(s) on the start page: ${lay[0]}` : 'clean on the start page', fix: 'the first fuzz step will fail on these: fix, or add regexes to layout.allow' });
          }
        }
      } finally {
        await s.close();
      }
    }
  }

  const failed = out.filter((l) => l.ok === false);
  const mark = (l: Line) => (l.ok === true ? 'ok  ' : l.ok === 'warn' ? 'warn' : 'FAIL');
  const text = out.map((l) => `${mark(l)} ${l.what}: ${l.detail}${l.ok !== true && l.fix ? `\n     fix: ${l.fix}` : ''}`).join('\n') + `\n${failed.length ? `${failed.length} problem(s)` : 'ready: fz checks && fz fuzz --steps 50 --seed 1'}`;
  return { ok: !failed.length, text, data: out, errors: failed.map((l) => `${l.what}: ${l.detail}`) };
}
