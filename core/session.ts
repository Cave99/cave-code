// A Session owns one browser context and implements every daemon-side
// command. The daemon multiplexes many Sessions (one per --session id) on one
// shared browser; fuzz/replay/workers create their own on a shared browser too.
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { chromium, firefox, webkit, type Browser, type BrowserContext, type Page } from 'playwright';
import { chromiumExecutable, type BrowserName } from './browser.ts';
import type { AdapterCtx, FuzzConfig, JSONValue } from './types.ts';
import { COMMANDS, GLOBAL_OPTS, commandHelp, helpJSON, helpText } from './spec.ts';
import { ErrorCollector, formatErrors } from './errors.ts';
import { diffData, diffItems, diffTexts, formatItems, formatLive, formatTarget, formatTexts, inspect, locate, parseTarget, type Desc, type Item, type TextLeaf } from './inspect.ts';
import { layoutIssues } from './layout.ts';
import { drainPerf, heapMB, installPerf, overBudget } from './perf.ts';
import { Faults } from './faults.ts';
import { installClockJump, installQuiesce, quiesce } from './quiesce.ts';
import { expectOn } from './expect.ts';
import { checkInvariants, reachedMilestones } from './state.ts';
import { displayLine, tokenize, toLine } from './shell.ts';

export interface Result {
  ok: boolean;
  text: string;
  data?: unknown;
  errors?: string[];
  screenshot?: string;
  /** A failed `expect`: an outcome violation, not an action that couldn't run. */
  assertion?: boolean;
  /** The argv that failed (inside a macro: the failing step). */
  failedArgv?: string[];
}
export type Cfg = FuzzConfig & { root: string };

const isRef = (s: string) => /^(f\d+)?e\d+$/.test(s);
export const SELECT_KEYS: Record<string, string> = {
  left: 'Shift+ArrowLeft', right: 'Shift+ArrowRight', up: 'Shift+ArrowUp', down: 'Shift+ArrowDown',
  'word-left': `Shift+${process.platform === 'darwin' ? 'Alt' : 'Control'}+ArrowLeft`,
  'word-right': `Shift+${process.platform === 'darwin' ? 'Alt' : 'Control'}+ArrowRight`,
  home: 'Shift+Home', end: 'Shift+End', all: 'ControlOrMeta+A',
};
export const keyName = (k: string) => k.replace(/\bMod\b/g, 'ControlOrMeta');

/** Build a replayable argv; `--` guards positionals that look like flags. */
export function argvOf(name: string, pos: string[], flags: string[] = []): string[] {
  return [name, ...flags, ...(pos.some((p) => p.startsWith('-')) ? ['--'] : []), ...pos];
}

export interface SessionOpts {
  /** Session id: namespaces screenshots and, by default, the backend tenant. */
  id?: string;
  tenant?: string;
  /** Profile (role/account state) name; '' = none. */
  profile?: string;
  baseURL?: string;
  /** Viewport preset name (cfg.viewports) or WxH. */
  viewport?: string;
  /** Multi-user run: enables allowlist rules scoped `onlyIn: 'collab'`. */
  collab?: boolean;
}

/** Resolve a preset name or "WxH" to a size. */
export function resolveViewport(cfg: Cfg, v: string): { name: string; width: number; height: number } {
  const p = cfg.viewports[v];
  if (p) return { name: v, ...p };
  const m = /^(\d{2,5})x(\d{2,5})$/.exec(v);
  if (m) return { name: v, width: Number(m[1]), height: Number(m[2]) };
  throw new Error(`unknown viewport ${v}; presets: ${Object.keys(cfg.viewports).join(', ')} (or WxH)`);
}

export class Session {
  cfg: Cfg;
  id: string;
  tenant: string;
  profile: string;
  baseURL: string;
  browser!: Browser;
  private ownsBrowser = false;
  faults: Faults;
  lastActionMs?: number;
  lastUsed = Date.now();
  viewport: { name: string; width: number; height: number };
  context!: BrowserContext;
  page!: Page;
  errors: ErrorCollector;
  refs = new Map<string, Desc>();
  log: string[][] = [];
  shots = 0;
  lastItems: Item[] = [];
  lastTexts: TextLeaf[] = [];
  /** Main-frame navigation counter (reloads included). */
  navigations = 0;
  navPending = false;

  constructor(cfg: Cfg, o: SessionOpts = {}) {
    this.cfg = cfg;
    this.id = o.id ?? 'default';
    this.tenant = o.tenant ?? this.id;
    this.profile = o.profile ?? '';
    this.baseURL = o.baseURL ?? cfg.baseURL;
    this.viewport = o.viewport ? resolveViewport(cfg, o.viewport) : { name: 'default', ...(cfg.viewport ?? { width: 1280, height: 800 }) };
    this.errors = new ErrorCollector(cfg.allowlist.filter((r) => !r.onlyIn || (r.onlyIn === 'collab' && o.collab)));
    this.faults = new Faults(cfg.fuzz.faultUrls);
  }

  /** Pass `browser` to share one Chromium between sessions/workers (contexts are the isolation unit). */
  async start(opts: { headless?: boolean; browser?: Browser } = {}) {
    this.ownsBrowser = !opts.browser;
    this.browser = opts.browser ?? (await launch(opts.headless ?? this.cfg.headless));
    await this.newContext();
  }

  /** Fresh context (cookies, storage, history) on the same browser: cheap isolation for fuzz/shrink runs. */
  async newContext() {
    if (this.context) await this.context.close().catch(() => {});
    // Clipboard permissions exist in Chromium only; Firefox/WebKit allow synthetic paste without them.
    const chromiumLike = this.browser.browserType().name() === 'chromium';
    const context = await this.browser.newContext({ baseURL: this.baseURL, viewport: { width: this.viewport.width, height: this.viewport.height }, ...(chromiumLike ? { permissions: ['clipboard-read', 'clipboard-write'] } : {}) });
    await this.wire(context);
  }

  /**
   * Instrument a context (perf, quiesce, clock, errors, faults) and open the session's page in it.
   * `page` adopts an existing page instead (Playwright Test's fixture, see core/playwright.ts).
   */
  async wire(context: BrowserContext, page?: Page) {
    this.context = context;
    this.browser ??= context.browser()!;
    this.context.setDefaultTimeout(5000);
    await installPerf(this.context);
    const q = this.cfg.fuzz.quiesce;
    if (q.capMs) await installQuiesce(this.context, q.minMs, q.maxMs, q.timeScale ?? 1);
    if (this.cfg.fuzz.clockStepMs) await installClockJump(this.context);
    this.errors.clear();
    this.faults = new Faults(this.cfg.fuzz.faultUrls);
    this.errors.exempt = (url) => this.faults.isFaulted(url);
    this.errors.attach(this.context);
    this.page = page ?? (await this.context.newPage());
    this.page.on('framenavigated', (f) => { if (f === this.page.mainFrame()) { this.navigations++; this.navPending = false; } });
    this.page.on('request', (r) => { if (r.isNavigationRequest() && r.frame() === this.page.mainFrame()) this.navPending = true; });
    this.page.on('requestfailed', (r) => { if (r.isNavigationRequest()) this.navPending = false; });
    this.refs.clear();
    this.log = [];
  }

  /** Closes this session's context; the browser too if this session launched it. */
  async close() {
    await this.context?.close().catch(() => {});
    if (this.ownsBrowser) await this.browser?.close().catch(() => {});
  }

  get ctx(): AdapterCtx {
    return { page: this.page, context: this.context, baseURL: this.baseURL, fixturesDir: this.cfg.fixturesDir, tenant: this.tenant, profile: this.profile };
  }

  /** Let the page process the event: two animation frames (falls back if the page is navigating). */
  async quiet() {
    const t0 = Date.now();
    try { await this.settleAfterInput(); } finally { this.lastQuietMs = Date.now() - t0; }
  }

  /** Time the page needed to settle after the last action's input was dispatched. */
  lastQuietMs = 0;

  private async settleAfterInput() {
    const frames = () => this.page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())))).catch(() => {});
    await frames();
    // An action that triggered navigation (Enter on a link, Space on a button) settles once the new document loads.
    if (this.navPending) {
      await this.page.waitForEvent('framenavigated', { timeout: 5000 }).catch(() => {});
      await this.page.waitForLoadState('domcontentloaded').catch(() => {});
    }
    // Drained work (a save that failed, a promise chain) reports errors a task later:
    // one more frame round-trip guarantees those events arrive before checks run.
    if (this.cfg.fuzz.quiesce.capMs && (await quiesce(this.page, this.cfg.fuzz.quiesce.capMs))) await frames();
  }

  resolve(t: string): Desc {
    if (isRef(t)) {
      const d = this.refs.get(t);
      if (!d) throw new Error(`unknown ref ${t}; run inspect first`);
      return d;
    }
    const d = parseTarget(t);
    if (!d) throw new Error(`bad target ${JSON.stringify(t)}; use a ref, tid=..., or role "name"`);
    return d;
  }

  /** Locate a target; fail fast with near-miss suggestions instead of a 5s timeout. */
  async find(d: Desc, wait = 1000) {
    const loc = locate(this.page, d);
    const until = Date.now() + wait;
    while ((await loc.count()) === 0) {
      if (Date.now() > until) {
        const same = (await inspect(this.page, { all: true, testids: false })).filter((i) => i.role === d.role).slice(0, 5).map((i) => i.target);
        throw new Error(`no element matches ${formatTarget(d)}${same.length ? `; ${d.role}s on page: ${same.join(', ')}` : '; run inspect'}`);
      }
      await this.page.waitForTimeout(50);
    }
    if (await loc.isDisabled().catch(() => false)) throw new Error(`${formatTarget(d)} is disabled`);
    return loc;
  }

  /**
   * Screenshot fast path for agents. Writes the image and a stable copy at
   * .fz/shots/<session>/latest.<ext> (read that path; no need to parse output).
   * - el: crop to one target (a dialog, a row) instead of the whole viewport
   * - max: downscale so the longest side is <= max px (Chromium: captured scaled, no resize pass)
   * - jpeg: smaller files; quality 75
   * - marks: draw each interactive element's ref (e12) on the image, to point at what you see
   */
  async shot(file?: string, o: { full?: boolean; el?: string; max?: number; jpeg?: boolean; marks?: Item[] } = {}): Promise<{ path: string; width: number; height: number; bytes: number }> {
    const ext = o.jpeg ? 'jpg' : 'png';
    const dir = path.join(this.cfg.root, '.fz', 'shots', this.id);
    const p = file ? path.resolve(file) : path.join(dir, `${Date.now()}-${++this.shots}.${ext}`);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    const page = this.page;
    const [sx, sy, vw, vh, dw, dh] = await page.evaluate(() => [scrollX, scrollY, innerWidth, innerHeight, document.documentElement.scrollWidth, document.documentElement.scrollHeight]).catch(() => [0, 0, this.viewport.width, this.viewport.height, this.viewport.width, this.viewport.height]);
    let clip = o.full ? { x: 0, y: 0, width: dw, height: dh } : { x: sx, y: sy, width: vw, height: vh };
    if (o.el) {
      const box = await (await this.find(this.resolve(o.el))).boundingBox();
      if (!box) throw new Error(`${o.el} has no box (hidden?)`);
      clip = { x: box.x + sx, y: box.y + sy, width: box.width, height: box.height };
    }
    if (o.marks?.length) await drawMarks(page, o.marks);
    let buf: Buffer;
    try {
      const scale = o.max ? Math.min(1, o.max / Math.max(clip.width, clip.height)) : 1;
      if (this.browser.browserType().name() === 'chromium') {
        // CDP captures at the target scale directly: a 1280px page at max=640 costs no resize.
        const cdp = await this.context.newCDPSession(page);
        try {
          const r = await cdp.send('Page.captureScreenshot', { format: o.jpeg ? 'jpeg' : 'png', ...(o.jpeg ? { quality: 75 } : {}), clip: { ...clip, scale }, captureBeyondViewport: !!o.full || !!o.el });
          buf = Buffer.from(r.data, 'base64');
        } finally { await cdp.detach().catch(() => {}); }
      } else {
        buf = await page.screenshot({ type: o.jpeg ? 'jpeg' : 'png', ...(o.jpeg ? { quality: 75 } : {}), fullPage: !!o.full, ...(o.el ? { clip: { ...clip, x: clip.x - sx, y: clip.y - sy } } : {}), scale: 'css' });
      }
      const w = Math.round(clip.width * scale);
      const h = Math.round(clip.height * scale);
      fs.writeFileSync(p, buf);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, `latest.${ext}`), buf);
      return { path: path.relative(process.cwd(), p) || p, width: w, height: h, bytes: buf.length };
    } finally {
      if (o.marks?.length) await page.evaluate(() => document.getElementById('__fz_marks')?.remove()).catch(() => {});
    }
  }

  /** Parse + run one command line. Logged commands are appended (with refs resolved to semantic targets). */
  async run(argv: string[], o: { log?: boolean; timeout?: number } = {}): Promise<Result> {
    const [name, ...rest] = argv;
    const spec = COMMANDS.find((c) => c.name === name);
    const macro = this.cfg.macros[name];
    if (!spec && !macro) return { ok: false, text: `unknown command ${name}; see fz --help`, errors: [`unknown command ${name}`] };
    const options: Record<string, { type: 'string' | 'boolean'; multiple?: boolean }> = {};
    for (const [k, v] of Object.entries({ ...GLOBAL_OPTS, ...spec?.opts })) options[k] = { type: v.type, ...(k === 'param' ? { multiple: true } : {}) };
    let parsed;
    try {
      parsed = parseArgs({ args: rest, options, allowPositionals: true, strict: true });
    } catch (e) {
      return { ok: false, text: (e as Error).message, errors: [(e as Error).message] };
    }
    const { values: v, positionals: pos } = parsed;
    if (v.help) {
      const one = commandHelp(name);
      return { ok: true, text: one ?? helpText(this.cfg.macros), data: one ? COMMANDS.find((c) => c.name === name) : helpJSON(this.cfg.macros) };
    }
    this.lastUsed = Date.now();
    try {
      // --diff on an action: snapshot before, report only what appeared/disappeared after.
      const diffAction = !!v.diff && (!!macro || !!spec?.logged);
      const beforeTexts: TextLeaf[] = [];
      const before = diffAction ? await inspect(this.page, { texts: beforeTexts }) : null;
      let r: Result;
      if (macro) r = await this.runMacro(name, pos, o);
      else r = await this.exec(name, pos, v as Record<string, unknown>, o);
      if (before && r.ok) {
        const afterTexts: TextLeaf[] = [];
        const after = await inspect(this.page, { texts: afterTexts });
        this.lastItems = after;
        this.lastTexts = afterTexts;
        this.refs = new Map(after.map((i) => [i.ref, i.desc]));
        const td = diffTexts(beforeTexts, afterTexts);
        r.text += '\n' + diffItems(before, after) + (td.length ? '\n' + td.join('\n') : '');
        r.data = { ...(r.data as object), diff: { ...diffData(before, after), text: td } };
      }
      if (v.screenshot && !r.screenshot) r.screenshot = (await this.shot()).path;
      return r;
    } catch (e) {
      const lines = (e as Error).message.replace(/\x1b\[[0-9;]*m/g, '').split('\n');
      // Keep Playwright's reason for an actionability timeout, drop the rest of its call log.
      const why = lines.find((l) => /intercepts pointer events|not visible|not stable|not enabled|detached/.test(l))?.trim().replace(/^-\s*/, '');
      const msg = lines[0] + (why ? ` (${why.slice(0, 160)})` : '');
      return { ok: false, text: `error: ${msg}`, errors: [msg] };
    }
  }

  async runMacro(name: string, pos: string[], o: { log?: boolean; timeout?: number }): Promise<Result> {
    const m = this.cfg.macros[name];
    const args = m.args ?? [];
    if (pos.length < args.length) throw new Error(`${name} needs ${args.map((a) => `<${a}>`).join(' ')}`);
    const out: string[] = [];
    // Atomic macros (outcome checks) log as ONE action: replay re-runs the whole check and
    // shrinking can only keep or drop it, never strip its setup and leave a bare `expect`.
    const inner = m.atomic ? { ...o, log: false } : o;
    for (const step of m.steps) {
      // Substitute after tokenizing so argument values never need quoting.
      const argvStep = tokenize(step).map((t) => t.replace(/\{(\w+)\}/g, (_, k) => (args.includes(k) ? pos[args.indexOf(k)] : `{${k}}`)));
      const line = displayLine(argvStep);
      const r = await this.run(argvStep, inner);
      out.push(`${r.ok ? 'ok' : 'FAIL'} ${line}${r.ok ? '' : ': ' + r.text}`);
      if (!r.ok) return { ok: false, text: out.join('\n'), errors: r.errors, assertion: r.assertion, failedArgv: m.atomic ? [name, ...pos] : r.failedArgv ?? argvStep };
    }
    if (m.atomic && o.log !== false) this.log.push([name, ...pos]);
    return { ok: true, text: out.join('\n') };
  }

  private actionStart = 0;
  private record(argv: string[], o: { log?: boolean }) {
    if (o.log !== false) this.log.push(argv);
    if (argv[0] !== 'fault') this.faults.tick();
    // Settle time only: typing 300 characters takes seconds to *dispatch*, which measures
    // the harness, not the app.
    if (this.actionStart) this.lastActionMs = this.lastQuietMs;
  }

  private notice(r: Result): Result {
    const n = this.errors.pending;
    if (n) { r.text += `\n! ${n} new page error${n > 1 ? 's' : ''} (fz errors)`; r.data = { ...(r.data as object), newErrors: n }; }
    const budget = this.cfg.perf.actionMs;
    if (budget && this.lastActionMs !== undefined && this.lastActionMs > budget) r.text += `\n! slow: ${this.lastActionMs}ms > ${budget}ms budget`;
    return r;
  }

  /** Overlay roles currently open on the page. */
  async openOverlays(): Promise<string[]> {
    const all = await inspect(this.page, { all: true, testids: false });
    return all.filter((i) => this.cfg.fuzz.overlayRoles.includes(i.role)).map((i) => `${i.role}${i.name ? ` "${i.name}"` : ''}`);
  }

  async layout(): Promise<string[]> {
    return layoutIssues(this.page, this.cfg.layout, (await this.openOverlays()).length > 0);
  }

  async exec(name: string, pos: string[], v: Record<string, unknown>, o: { log?: boolean; timeout?: number }): Promise<Result> {
    const page = this.page;
    const timeout = o.timeout;
    const app = this.cfg.app;
    const ed = this.cfg.editor;
    const needEditor = () => { if (!ed) throw new Error('no editor adapter configured'); return ed; };
    if (COMMANDS.find((c) => c.name === name)?.logged) this.actionStart = Date.now();
    switch (name) {
      case 'status': {
        const data = { url: page.url(), title: await page.title().catch(() => ''), pendingErrors: this.errors.pending, logged: this.log.length, session: this.id, tenant: this.tenant, viewport: this.viewport };
        return { ok: true, text: `${data.url} "${data.title}" errors=${data.pendingErrors} log=${data.logged} session=${this.id} tenant=${this.tenant} viewport=${this.viewport.name}`, data };
      }
      case 'inspect': {
        const roles = new Set(String(v.roles ?? '').split(',').filter(Boolean));
        const texts: TextLeaf[] = [];
        let items = await inspect(page, { all: !!v.all, roles, texts });
        const prev = this.lastItems;
        const prevTexts = this.lastTexts;
        this.lastItems = items;
        this.lastTexts = texts;
        this.refs = new Map(items.map((i) => [i.ref, i.desc]));
        if (v.in) items = items.filter((i) => i.container?.startsWith(String(v.in)));
        if (v.diff) {
          const td = diffTexts(prevTexts, texts);
          return { ok: true, text: diffItems(prev, this.lastItems) + (td.length ? '\n' + td.join('\n') : ''), data: { ...diffData(prev, this.lastItems), text: td } };
        }
        const data = items.map(({ ref, role, name, flags, target, container, reachable, desc }) => ({ ref, role, name, tid: desc.tid, flags, target, container, reachable }));
        const shown = v.in ? texts.filter((t) => t.ctx.startsWith(String(v.in))) : texts;
        // Live values (status/alert/meter...) always: they are what the app announces as a result.
        const live = v.values ? '' : formatLive(shown);
        return { ok: true, text: formatItems(items) + (live ? `\n${live}` : '') + (v.values && shown.length ? `\ntext:\n${formatTexts(shown)}` : ''), data: v.values ? { items: data, texts: shown } : data };
      }
      case 'layout': {
        if (!v.viewports) {
          const issues = await this.layout();
          return { ok: issues.length === 0, text: issues.join('\n') || 'ok', data: issues };
        }
        // Sweep every preset, then restore: responsive bugs in one call.
        const orig = this.viewport;
        const out: Record<string, string[]> = {};
        try {
          for (const name of Object.keys(this.cfg.viewports)) {
            const vp = resolveViewport(this.cfg, name);
            await page.setViewportSize({ width: vp.width, height: vp.height });
            await this.quiet();
            out[name] = await this.layout();
          }
        } finally {
          await page.setViewportSize({ width: orig.width, height: orig.height });
        }
        const lines = Object.entries(out).map(([n, is]) => (is.length ? is.map((i) => `[${n}] ${i}`).join('\n') : `[${n}] ok`));
        return { ok: Object.values(out).every((is) => !is.length), text: lines.join('\n'), data: out };
      }
      case 'viewport': {
        if (!pos[0]) return { ok: true, text: `${this.viewport.name} ${this.viewport.width}x${this.viewport.height}; presets: ${Object.entries(this.cfg.viewports).map(([n, s]) => `${n}=${s.width}x${s.height}`).join(' ')}`, data: this.viewport };
        this.viewport = resolveViewport(this.cfg, pos[0]);
        await page.setViewportSize({ width: this.viewport.width, height: this.viewport.height });
        await this.quiet();
        this.record(argvOf('viewport', pos), o);
        return this.notice({ ok: true, text: `${this.viewport.name} ${this.viewport.width}x${this.viewport.height}`, data: this.viewport });
      }
      case 'perf': {
        const p = await drainPerf(page);
        const heap = await heapMB(page);
        const data = { lastActionMs: this.lastActionMs ?? null, longTasks: p.longTasks, maxLongTaskMs: Math.max(0, ...p.longTasks), cls: p.cls, heapMB: heap };
        const over = overBudget(this.cfg.perf, p, this.lastActionMs);
        const text = `action=${data.lastActionMs ?? '-'}ms longtasks=${p.longTasks.length} max=${data.maxLongTaskMs}ms cls=${p.cls} heap=${heap ?? '-'}MB${over ? `\n! ${over.invariant}: ${over.message}` : ''}`;
        return { ok: !over, text, data };
      }
      case 'fault': {
        const [kind, a, b] = pos;
        await this.faults.install(this.context);
        if (kind === 'offline') this.faults.offlineSteps = Number(a ?? 3);
        else if (kind === 'http500') this.faults.failRequests = Number(a ?? 1);
        else if (kind === 'slow') { if (!a) throw new Error('fault slow <ms> [steps]'); this.faults.slowMs = Number(a); this.faults.slowSteps = Number(b ?? 3); }
        else if (kind === 'clear') this.faults.clear();
        else throw new Error('fault <offline [steps]|http500 [requests]|slow <ms> [steps]|clear>');
        this.record(argvOf('fault', pos), o);
        return { ok: true, text: `faults: ${this.faults.describe()}` };
      }
      case 'auth-save': {
        if (!pos[0]) throw new Error('auth-save <file>');
        const file = path.resolve(pos[0]);
        fs.mkdirSync(path.dirname(file), { recursive: true });
        await this.context.storageState({ path: file });
        return { ok: true, text: `saved ${path.relative(process.cwd(), file)} (contains session cookies: keep it out of git)` };
      }
      case 'errors': {
        const es = this.errors.drain();
        return { ok: es.length === 0, text: formatErrors(es), data: es };
      }
      case 'screenshot': {
        let marks: Item[] | undefined;
        if (v.marks) {
          marks = await inspect(page, {});
          this.lastItems = marks;
          this.refs = new Map(marks.map((i) => [i.ref, i.desc]));
        }
        const r = await this.shot(pos[0], { full: !!v.full, el: v.el as string | undefined, max: v.max ? Number(v.max) : undefined, jpeg: !!v.jpeg, marks });
        const latest = path.relative(process.cwd(), path.join(this.cfg.root, '.fz', 'shots', this.id, `latest.${v.jpeg ? 'jpg' : 'png'}`));
        const text = `${r.path} ${r.width}x${r.height} ${Math.round(r.bytes / 1024)}KB (also ${latest})${marks ? `\n${formatItems(marks)}` : ''}`;
        return { ok: true, text, data: { ...r, latest, ...(marks ? { refs: marks.map((i) => ({ ref: i.ref, target: i.target })) } : {}) }, screenshot: r.path };
      }
      case 'check': {
        const problems: string[] = [];
        const es = this.errors.drain();
        problems.push(...es.map((e) => `${e.kind}: ${e.message}`));
        if (ed) { const r = await ed.validate(page).catch((e) => ({ errors: [`validate threw: ${e.message}`] })); problems.push(...r.errors.map((e) => `editor: ${e}`)); }
        problems.push(...(await this.layout()));
        const over = overBudget(this.cfg.perf, await drainPerf(page), this.lastActionMs);
        if (over) problems.push(`${over.invariant}: ${over.message}`);
        const inv = await checkInvariants(page, this.cfg.invariants);
        if (inv.failure) problems.push(`state ${inv.failure.name}: ${inv.failure.message}`);
        const milestones = await reachedMilestones(page, this.cfg.milestones);
        const overlays = await this.openOverlays();
        const text = problems.length ? problems.join('\n') : 'ok';
        const extra = (overlays.length ? `\nopen overlays: ${overlays.join(', ')}` : '') + (this.faults.active ? `\nfaults active: ${this.faults.describe()}` : '')
          + (inv.evaluated.length ? `\nasserted: ${inv.evaluated.join(', ')}` : '') + (milestones.length ? `\nmilestones: ${milestones.join(', ')}` : '');
        return { ok: problems.length === 0, text: text + extra, data: { problems, overlays, faults: this.faults.describe(), asserted: inv.evaluated, milestones } };
      }
      case 'goto': {
        if (!pos[0]) throw new Error('goto <url|path>');
        await page.goto(pos[0], { waitUntil: 'domcontentloaded' });
        this.record(argvOf('goto', pos), o);
        return this.notice({ ok: true, text: page.url(), data: { url: page.url() } });
      }
      case 'click':
      case 'hover': {
        if (!pos[0]) throw new Error(`${name} <target>`);
        const d = this.resolve(pos[0]);
        const loc = await this.find(d);
        if (name === 'click') await loc.click({ timeout }); else await loc.hover({ timeout });
        await this.quiet();
        this.record(argvOf(name, [formatTarget(d)]), o);
        return this.notice({ ok: true, text: 'ok' });
      }
      case 'click-outside': {
        const [x, y] = this.cfg.fuzz.outsidePoint;
        await page.mouse.click(x, y);
        await this.quiet();
        this.record(['click-outside'], o);
        return this.notice({ ok: true, text: 'ok' });
      }
      case 'type': {
        if (!pos.length) throw new Error('type [target] <text>');
        let tgt: string[] = [];
        if (pos.length > 1) {
          const d = this.resolve(pos[0]);
          await (await this.find(d)).click({ timeout });
          tgt = [formatTarget(d)];
        }
        const text = pos[pos.length - 1];
        // --replace: select what is there first (how users change a quantity or a name);
        // --submit: Enter afterwards (how users submit a one-field form).
        if (v.replace) await page.keyboard.press('ControlOrMeta+A');
        // A newline is an Enter that may submit and navigate: let that settle before typing on,
        // as a user's later keystrokes would land on the new page.
        const parts = text.split('\n');
        for (let i = 0; i < parts.length; i++) {
          if (i) { await page.keyboard.press('Enter'); await this.quiet(); }
          if (parts[i]) await page.keyboard.type(parts[i]);
        }
        if (v.submit) await page.keyboard.press('Enter');
        await this.quiet();
        this.record(argvOf('type', [...tgt, text], [...(v.replace ? ['--replace'] : []), ...(v.submit ? ['--submit'] : [])]), o);
        return this.notice({ ok: true, text: 'ok' });
      }
      case 'press': {
        if (!pos.length) throw new Error('press <key[*n]>...');
        for (const k of pos) {
          const [key, n] = k.split('*');
          for (let i = 0; i < Number(n || 1); i++) await page.keyboard.press(keyName(key));
        }
        await this.quiet();
        this.record(argvOf('press', pos), o);
        return this.notice({ ok: true, text: 'ok' });
      }
      case 'select': {
        const key = SELECT_KEYS[pos[0]];
        if (!key) throw new Error(`select <${Object.keys(SELECT_KEYS).join('|')}> [n]`);
        const n = Number(pos[1] || 1);
        for (let i = 0; i < n; i++) await page.keyboard.press(key);
        await this.quiet();
        this.record(argvOf('select', pos), o);
        return this.notice({ ok: true, text: 'ok' });
      }
      case 'paste': {
        if (pos[0] === undefined) throw new Error('paste <text>');
        const html = !!v.html;
        // Clipboard setup is not a document mutation; the paste itself is a real Mod+V keypress.
        await page.evaluate(async ({ t, html }) => {
          const items: Record<string, Blob> = { 'text/plain': new Blob([html ? t.replace(/<[^>]*>/g, '') : t], { type: 'text/plain' }) };
          if (html) items['text/html'] = new Blob([t], { type: 'text/html' });
          await navigator.clipboard.write([new ClipboardItem(items)]);
        }, { t: pos[0], html });
        await page.keyboard.press('ControlOrMeta+V');
        await this.quiet();
        this.record(argvOf('paste', pos, html ? ['--html'] : []), o);
        return this.notice({ ok: true, text: 'ok' });
      }
      case 'expect': {
        if (pos.length < 2) throw new Error('expect <target|url|editor> <assertion>... e.g. expect \'textbox "Title"\' value=Hello');
        const fail = await expectOn(page, pos[0], pos.slice(1), { timeout: v.timeout ? Number(v.timeout) : undefined, editor: ed });
        const argv = argvOf('expect', pos, v.timeout ? [`--timeout=${v.timeout}`] : []);
        if (fail) return { ok: false, text: `FAIL ${fail}`, errors: [fail], assertion: true, failedArgv: argv };
        this.record(argv, o);
        return { ok: true, text: 'ok' };
      }
      case 'settle': {
        if (!app.settle) throw new Error('the app adapter has no settle(); nothing to wait for');
        const t = Date.now();
        await app.settle(this.ctx);
        this.record(['settle'], o);
        return { ok: true, text: `saved (${Date.now() - t}ms)` };
      }
      case 'reload': {
        await page.reload({ waitUntil: 'domcontentloaded' });
        if (ed) await ed.ready(page).catch(() => {});
        await this.quiet();
        this.record(['reload'], o);
        return this.notice({ ok: true, text: page.url() });
      }
      case 'login': await app.login(this.ctx); this.record(['login'], o); return this.notice({ ok: true, text: 'ok' });
      case 'reset': await app.reset(this.ctx); this.record(['reset'], o); return { ok: true, text: 'ok' };
      case 'seed': await app.seed(this.ctx, pos[0]); this.record(argvOf('seed', pos), o); return { ok: true, text: 'ok' };
      case 'open-doc': {
        if (!pos[0]) throw new Error('open-doc <id>');
        await app.openDoc(this.ctx, pos[0]);
        if (ed) await ed.ready(page);
        this.record(argvOf('open-doc', pos), o);
        return this.notice({ ok: true, text: page.url(), data: { url: page.url() } });
      }
      case 'editor-state': {
        const e = needEditor();
        let s = await e.getState(page);
        if (v.normalized) s = e.normalize(s);
        return { ok: true, text: JSON.stringify(s), data: s };
      }
      case 'editor-load': {
        const e = needEditor();
        if (!pos[0]) throw new Error('editor-load <fixture.json>');
        const file = [path.resolve(pos[0]), path.join(this.cfg.fixturesDir, pos[0]), path.join(this.cfg.fixturesDir, pos[0] + '.json')].find((f) => fs.existsSync(f));
        if (!file) throw new Error(`fixture not found: ${pos[0]}`);
        await e.load(page, JSON.parse(fs.readFileSync(file, 'utf8')) as JSONValue);
        this.record(argvOf('editor-load', [path.relative(this.cfg.root, file)]), o);
        return { ok: true, text: 'ok' };
      }
      case 'editor-check': {
        const r = await needEditor().validate(page);
        return { ok: r.ok, text: r.ok ? 'ok' : r.errors.join('\n'), data: r };
      }
      case 'log': {
        const n = v.last ? Number(v.last) : this.log.length;
        const start = Math.max(0, this.log.length - n);
        const lines = this.log.slice(start).map((a, i) => `${start + i + 1} ${toLine(a)}`);
        return { ok: true, text: lines.join('\n') || '(empty)', data: this.log.slice(start).map(toLine) };
      }
      case 'flow-save': {
        const fname = pos[0];
        if (!fname || !/^[\w-]+$/.test(fname)) throw new Error('flow-save <name> (letters, digits, - _)');
        if (COMMANDS.some((c) => c.name === fname)) throw new Error(`${fname} is a built-in command`);
        const from = Number(v.from ?? 1) - 1;
        const to = v.to ? Number(v.to) : this.log.length;
        let steps = this.log.slice(from, to).map(toLine);
        if (!steps.length) throw new Error('nothing in log range; see fz log');
        const args: string[] = [];
        for (const p of (v.param as string[] | undefined) ?? []) {
          const [k, ...lit] = p.split('=');
          const literal = lit.join('=');
          args.push(k);
          steps = steps.map((s) => s.split(literal).join(`{${k}}`));
        }
        const macro = { description: (v.desc as string) ?? `recorded flow (${steps.length} steps)`, args, steps, ...(v.fuzz ? { fuzz: true } : {}) };
        fs.mkdirSync(this.cfg.flowsDir, { recursive: true });
        const file = path.join(this.cfg.flowsDir, `${fname}.json`);
        fs.writeFileSync(file, JSON.stringify(macro, null, 2) + '\n');
        this.cfg.macros[fname] = macro;
        return { ok: true, text: `saved ${path.relative(process.cwd(), file)}: ${steps.length} steps${args.length ? ` args=${args.join(',')}` : ''}`, data: macro };
      }
      case 'flows': {
        const ms = Object.entries(this.cfg.macros);
        return { ok: true, text: ms.map(([n, m]) => `${n}${(m.args ?? []).map((a) => ` <${a}>`).join('')} - ${m.description ?? ''} (${m.steps.length} steps)`).join('\n') || '(none)', data: this.cfg.macros };
      }
    }
    throw new Error(`${name} is not a daemon command`);
  }
}

/** Overlay each item's ref on the page (removed right after the capture). */
async function drawMarks(page: Page, items: Item[]) {
  const boxes = (await Promise.all(items.map(async (i) => {
    const b = await page.locator(`aria-ref=${i.ref}`).boundingBox({ timeout: 300 }).catch(() => null);
    return b && b.width > 0 && b.height > 0 ? { ref: i.ref, ...b } : null;
  }))).filter(Boolean) as { ref: string; x: number; y: number; width: number; height: number }[];
  await page.evaluate((bs) => {
    const root = document.createElement('div');
    root.id = '__fz_marks';
    root.style.cssText = 'position:absolute;left:0;top:0;pointer-events:none;z-index:2147483647';
    for (const b of bs) {
      const box = document.createElement('div');
      box.style.cssText = `position:absolute;left:${b.x + scrollX}px;top:${b.y + scrollY}px;width:${b.width}px;height:${b.height}px;outline:2px solid #e11d48;outline-offset:-1px`;
      const tag = document.createElement('span');
      tag.textContent = b.ref;
      tag.style.cssText = 'position:absolute;left:0;top:0;transform:translateY(-100%);background:#e11d48;color:#fff;font:bold 11px/1.2 monospace;padding:0 3px';
      box.appendChild(tag);
      root.appendChild(box);
    }
    document.body.appendChild(root);
  }, boxes);
}

/**
 * Launch a browser. Chromium is the bundled headless shell (vendor/chromium, no download) unless
 * FZ_CHROMIUM / FZ_BROWSER_SOURCE=playwright say otherwise, or a headed window is wanted (the
 * headless shell has no UI, so headed runs use Playwright's full Chromium if installed).
 * Firefox and WebKit come from `npx playwright install firefox webkit`.
 */
export async function launch(headless = true, name: BrowserName = 'chromium'): Promise<Browser> {
  if (name === 'firefox') return firefox.launch({ headless });
  if (name === 'webkit') return webkit.launch({ headless });
  if (!headless) return chromium.launch({ headless });
  const exe = await chromiumExecutable();
  // --disable-dev-shm-usage: small /dev/shm in containers (Docker's 64MB default) crashes renderers.
  return chromium.launch({ headless, executablePath: exe.path, args: ['--disable-dev-shm-usage'] });
}
