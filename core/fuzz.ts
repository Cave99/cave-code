// Seeded mechanical fuzzer: picks actions from live `inspect` output, runs
// them through the same commands agents use, checks invariants after each
// step, and shrinks failing logs with delta debugging.
import type { JSONValue } from './types.ts';
import type { PageError } from './errors.ts';
import { inspect, locate, parseTarget, type Item } from './inspect.ts';
import { Rng, pickStable } from './rng.ts';
import { argvOf, resolveViewport, type Cfg, type Session } from './session.ts';
import { displayLine } from './shell.ts';
import { drainPerf, heapMB, overBudget } from './perf.ts';
import { clockJump } from './quiesce.ts';
import { Trace, type Coverage } from './coverage.ts';
import { checkInvariants, features, helpers, normalizeRoute, reachedMilestones } from './state.ts';
import { tokenize } from './shell.ts';

export interface Failure {
  invariant: string;
  message: string;
  step: number;
  /** What failed, when it has a name: the failing expect/check line, or the state invariant. */
  subject?: string;
  /** Bug identity (see failureKey): shrink and replay keep THIS bug, not just its category. */
  key?: string;
}

const norm = (s: string) => s.replace(/\d+(?:\.\d+)?/g, '#').replace(/\s+/g, ' ').trim();
const WHEN = / \((?:late \(after the last step\)|late|before reload|after reload|during undo\/redo|while the other user acted)\)$/;

/**
 * Every identity a failure can claim. Numbers are normalized away (a 708px vs 712px overflow is
 * the same bug); multi-issue messages (layout, errors) yield one key per issue, so a shrunk
 * candidate that still shows the original first issue counts as the same bug.
 */
export function failureKeys(f: Pick<Failure, 'invariant' | 'message' | 'subject'>): string[] {
  const m = f.message.replace(/^\[user [ab]\] /, '').replace(WHEN, '');
  if (f.subject) return [`${f.invariant}|${norm(f.subject)}`];
  switch (f.invariant) {
    case 'round-trip': case 'undo-all': case 'redo-all': case 'collab-converge': case 'lost-update':
      return [`${f.invariant}|${norm(/(\$[^\s:]*)/.exec(m)?.[1] ?? '')}`];
    case 'layout': case 'editor-check': case 'no-errors': case 'overlay-hygiene': case 'xss':
      return m.split('; ').map((part) => `${f.invariant}|${norm(part.replace(/ @ .*$/, '')).slice(0, 160)}`);
    default: return [f.invariant];
  }
}
export const failureKey = (f: Pick<Failure, 'invariant' | 'message' | 'subject'>) => failureKeys(f)[0];
/** Is `f` the bug identified by `key`? Repros from before keys existed carry only the invariant. */
export const sameBug = (key: string, f: Failure | undefined) => !!f && (key.includes('|') ? failureKeys(f).includes(key) : f.invariant === key);
export interface RunOutcome {
  setup: string[][];
  actions: string[][];
  skipped: { step: number; argv: string[]; reason: string }[];
  failure?: Failure;
  stateBefore?: JSONValue;
  stateAfter?: JSONValue;
  errors?: PageError[];
  screenshot?: Buffer;
  ms: number;
  /** What this run actually exercised. */
  coverage?: Coverage;
  /** Coverage feature -> action index where it first appeared (corpus prefixes). */
  features?: [string, number][];
  /** The corpus prefix this run replayed: its length, how many of its actions no longer ran, time spent. */
  prefix?: { length: number; skipped: number; ms: number };
}

const KEYS = ['Enter', 'Backspace', 'Delete', 'Tab', 'Shift+Tab', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'Mod+B', 'Mod+I', 'Shift+Enter', 'Escape', 'ArrowDown*3', 'Backspace*4'];
const SELECT = ['left', 'right', 'up', 'down', 'word-left', 'word-right', 'home', 'end', 'all'];
const WORDS = ['hello', 'world', 'Lorem ipsum', 'x', '42', 'foo bar'];
const TRIGGERS = ['/', '- ', '1. ', '# ', '> ', '[ ] ', '```', '**b** ', '`c` ', '---'];
const UNICODE = ['👍🏽', 'שלום', 'é', '漢字', '​', 'Ω'];
/**
 * Hostile field input: injection payloads (the XSS ones set a canary the runner checks), bidi
 * and combining Unicode, numeric edge cases, whitespace-only, and long text.
 */
export const BAD_INPUTS = [
  `<img src=x onerror="window.__fzXss='img'">`, `"><svg onload="window.__fzXss='svg'">`, `javascript:window.__fzXss='js'`,
  "'; DROP TABLE notes; --", '{{7*7}} ${7*7} %s%n', '\u202Eevil\u202C', 'Z\u0337\u0322a\u0334l\u0336g\u0337o', '👩‍👩‍👧‍👦',
  '   ', '-1', '1e309', 'NaN', '9007199254740993', 'x'.repeat(300), 'line\nbreak',
];
const PASTES: [string, boolean][] = [
  ['pasted text', false], ['line one\nline two', false], ['<b>bold</b> paste', true],
  ['y'.repeat(20000), false], [`<img src=x onerror="window.__fzXss='paste'">`, true], [`<a href="javascript:window.__fzXss='href'">link</a>`, true],
  ['<table><tr><td>a</td><td>b</td></tr><tr><td>c</td><td>d</td></tr></table>', true],
  ['<ul><li>one</li><li>two</li></ul>', true], ['<h1>Head</h1><p>para</p>', true], ['<p>a</p><p></p><p>b</p>', true],
];

export const setupArgv = (doc: string) => [['reset'], ['seed'], ['login'], ['open-doc', doc]];
/** A second user on shared data: no reset/seed (that would wipe the first user's state). */
export const joinArgv = (doc: string) => [['login'], ['open-doc', doc]];

export interface RunOpts {
  doc: string;
  /**
   * Replayed before `actions`/`gen` (a corpus entry that reached an interesting state). With
   * `gen`, it counts toward the step budget: max(steps - prefix, steps/3) generated steps follow.
   */
  prefix?: string[][];
  /** Profile (role/account state) to run as; '' = none. */
  profile?: string;
  actions?: string[][];
  gen?: { rng: Rng; steps: number };
  strict?: boolean;
  viewport?: string;
  /** Override fuzz.navigation; outcome checks are scripts and always 'follow'. */
  navigation?: 'return' | 'follow';
  /** Called after every executed step (replay --shots uses it for per-step screenshots). */
  onStep?: (n: number, argv: string[], page: import('playwright').Page) => Promise<void>;
}
/** Anything that can execute a run: a single-session Runner or a CollabRunner. */
export interface RunLike { run(opts: RunOpts): Promise<RunOutcome> }

const FAULTS: string[][] = [['offline', '2'], ['offline', '4'], ['http500', '1'], ['http500', '2'], ['slow', '800', '2']];

const isDismiss = (a: string[]) => (a[0] === 'press' && a.length === 2 && a[1] === 'Escape') || a[0] === 'click-outside';

function avoidMatcher(rules: string[]) {
  const ms = rules.map((r) => {
    const d = parseTarget(r);
    if (!d) throw new Error(`bad avoid rule ${r}`);
    const re = d.name ? new RegExp(`^(?:${d.name})$`) : null;
    return (it: Item) => (d.tid ? it.desc.tid === d.tid : it.role === d.role && (!re || re.test(it.name)));
  });
  return (it: Item) => ms.some((m) => m(it));
}

function genText(rng: Rng): string {
  const parts: string[] = [];
  for (let i = 0, n = 1 + rng.int(3); i < n; i++) {
    const r = rng.next();
    parts.push(r < 0.5 ? rng.pick(WORDS) : r < 0.75 ? rng.pick(TRIGGERS) : r < 0.9 ? rng.pick(UNICODE) : rng.pick([' ', '  ', '\n']));
  }
  return parts.join(rng.chance(0.5) ? ' ' : '');
}

export class Runner {
  s: Session;
  cfg: Cfg;
  baseline: JSONValue = null;
  segmentStart = 0;
  navSeen = 0;
  doc = '';
  heapStart: number | null = null;
  navigation: 'return' | 'follow' = 'return';
  /** URL of the document under test, captured after setup. */
  docURL = '';
  trace = new Trace();
  /** inspect() output of the current state, captured by observe(), consumed by next(). */
  private cached: Item[] | null = null;
  constructor(s: Session) { this.s = s; this.cfg = s.cfg; }

  /** False on pages without the editor (navigation: 'follow'): editor invariants pause there. */
  editorOn = true;
  /** Full persisted snapshot at the start of the current segment (setup, reload, navigation). */
  segSnap: JSONValue = null;
  private ed() { return this.editorOn ? this.cfg.editor : undefined; }
  async state(): Promise<JSONValue> {
    const e = this.ed();
    return e ? e.normalize(await e.getState(this.s.page)) : null;
  }

  /** Values of fuzz.persist targets (null when absent on this page). */
  async fields(): Promise<Record<string, string | null>> {
    const out: Record<string, string | null> = {};
    for (const t of this.cfg.fuzz.persist) {
      if (typeof t !== 'string') { out[t.name] = await t.get(this.s.page).catch(() => null); continue; }
      const d = parseTarget(t);
      const loc = d ? locate(this.s.page, d) : null;
      out[t] = loc && (await loc.count().catch(() => 0))
        ? await loc.inputValue({ timeout: 300 }).catch(async () => ((await loc.textContent().catch(() => null)) ?? '').trim())
        : null;
    }
    return out;
  }

  /** Everything that must survive save + reload: editor state and persisted fields. */
  async snap(): Promise<JSONValue> {
    return { editor: await this.state(), fields: await this.fields() } as JSONValue;
  }

  async xss(): Promise<Failure | null> {
    const hit = await this.s.page.evaluate(() => (window as unknown as { __fzXss?: string }).__fzXss).catch(() => undefined);
    return hit ? { invariant: 'xss', message: `injected markup executed script (payload "${hit}"): user input reaches the DOM unescaped`, step: 0 } : null;
  }

  async setup(doc: string, join = false): Promise<string[][]> {
    await this.s.newContext();
    this.doc = doc;
    this.trace = new Trace();
    this.cached = null;
    const steps = join ? joinArgv(doc) : setupArgv(doc);
    // A profile's own setup (make a returning customer, an admin with pending jobs) follows.
    const prof = this.s.profile ? this.cfg.profiles[this.s.profile] : undefined;
    if (!join) for (const line of prof?.setup ?? []) steps.push(tokenize(line));
    for (const a of steps) {
      const r = await this.s.run(a);
      if (!r.ok) throw new Error(`setup failed at "${a.join(' ')}": ${r.text}`);
    }
    this.s.errors.drain();
    await drainPerf(this.s.page);
    this.docURL = this.s.page.url();
    this.editorOn = !!this.cfg.editor;
    this.baseline = await this.state();
    this.segSnap = await this.snap();
    this.navSeen = this.s.navigations;
    this.heapStart = this.cfg.perf.heapGrowthMB ? await heapMB(this.s.page) : null;
    return steps;
  }

  /** Choose the next action from the live page. */
  async next(rng: Rng): Promise<string[]> {
    const f = this.cfg.fuzz;
    const fuzzMacros = Object.entries(this.cfg.macros).filter(([, m]) => m.fuzz && !(m.args ?? []).length).map(([n]) => n);
    const weights = { ...f.weights, ...(fuzzMacros.length ? {} : { macro: 0 }) };
    // `stay` targets leave the page under test: off-limits unless following navigation.
    const avoid = avoidMatcher([...f.avoid, ...(this.navigation === 'return' ? f.stay : [])]);
    const extra = new Set(f.extraClickRoles);
    const all = this.cached ?? (await this.look());
    this.cached = null;
    const overlayOpen = all.some((i) => f.overlayRoles.includes(i.role));
    // Overlay open: exercise dismissal often, since that is what the hygiene invariant checks.
    // The rng draw happens unconditionally so the stream stays aligned across runs.
    const dismissNow = rng.chance(0.35);
    const kind = overlayOpen && dismissNow ? 'dismiss' : rng.weighted(weights);
    // A user can't reach anything behind an open dialog: confine targets to it.
    const dialog = all.find((i) => i.role === 'dialog' || i.role === 'alertdialog');
    const dialogLabel = dialog ? `${dialog.role}${dialog.name ? ` ${JSON.stringify(dialog.name)}` : ''}` : null;
    const items = all
      // Extra roles (paragraphs, cells...) are selection targets inside the editor only.
      .filter((i) => !f.overlayRoles.includes(i.role) && (!extra.has(i.role) || i.inEditor) && !i.flags.includes('disabled') && i.reachable && !avoid(i))
      .filter((i) => !dialogLabel || i.container === dialogLabel);
    switch (kind) {
      case 'click': {
        // Users interact with what is open: bias toward elements inside an open overlay.
        const inOverlay = items.filter((i) => i.container && f.overlayRoles.some((r) => i.container!.startsWith(r)));
        const pool = rng.chance(0.6) && inOverlay.length ? inOverlay : items;
        return pool.length ? ['click', pickStable(rng, pool, (i) => i.target).target] : ['press', 'Tab'];
      }
      case 'hover': {
        const hs = items.filter((i) => !i.inEditor);
        return hs.length ? ['hover', pickStable(rng, hs, (i) => i.target).target] : ['press', 'Tab'];
      }
      case 'type': {
        // Form fields (not the editor) get what users type: replacements, plausible numbers,
        // submits with Enter; and hostile input: injection, bidi, numeric edges, long text.
        // Without an editor, typing into "whatever has focus" is wasted: always pick a field.
        const fields = items.filter((i) => !i.inEditor && ['textbox', 'searchbox', 'combobox', 'spinbutton'].includes(i.role));
        if (fields.length && (!this.ed() || rng.chance(0.3))) {
          const f = pickStable(rng, fields, (i) => i.target);
          const text = f.role === 'spinbutton'
            ? (rng.chance(0.6) ? String(1 + rng.int(9)) : rng.pick(BAD_INPUTS))
            : rng.chance(0.5) ? rng.pick(BAD_INPUTS) : genText(rng);
          const flags = [...(rng.chance(0.5) ? ['--replace'] : []), ...(rng.chance(0.3) ? ['--submit'] : [])];
          return argvOf('type', [f.target, text], flags);
        }
        return argvOf('type', [genText(rng)]);
      }
      case 'press': return ['press', rng.pick(KEYS)];
      case 'select': return ['select', rng.pick(SELECT), String(1 + rng.int(5))];
      case 'paste': { const [t, html] = rng.pick(PASTES); return argvOf('paste', [t], html ? ['--html'] : []); }
      case 'undo': return ['press', 'Mod+Z'];
      case 'redo': return ['press', 'Mod+Shift+Z'];
      case 'dismiss': return rng.chance(0.6) ? ['press', 'Escape'] : ['click-outside'];
      // Macros are fixed step lists that assume the main UI is reachable.
      case 'macro': return dialogLabel ? (items.length ? ['click', pickStable(rng, items, (i) => i.target).target] : ['press', 'Escape']) : [rng.pick(fuzzMacros)];
      case 'fault': return ['fault', ...rng.pick(FAULTS)];
    }
    return ['press', 'Tab'];
  }

  private look() {
    const f = this.cfg.fuzz;
    return inspect(this.s.page, { roles: new Set([...f.extraClickRoles, ...f.overlayRoles]) });
  }

  /**
   * Observe the state after a step: route, UI signature and milestones (coverage + corpus), then
   * every state invariant that applies here. The inspect result is reused by next().
   */
  async observe(at: number): Promise<Failure | null> {
    const page = this.s.page;
    const items = await this.look();
    this.cached = items;
    const t = this.trace;
    const route = normalizeRoute(page.url());
    t.routes[route] = (t.routes[route] ?? 0) + 1;
    for (const ft of features(page.url(), items)) t.see(ft, at);
    const here = await reachedMilestones(page, this.cfg.milestones);
    for (const m of here) { t.milestones.add(m); t.see(`ms:${m}`, at); }
    if (this.cfg.states) {
      // App state the controls don't show (role, account history, pending jobs): coverage + novelty.
      const st = await Promise.resolve(this.cfg.states(helpers(page))).catch(() => [] as string[]);
      for (const x of st) { t.states.add(x); t.see(`state:${route}:${x}`, at); }
    }
    const inv = await checkInvariants(page, this.cfg.invariants);
    for (const n of inv.evaluated) {
      t.inv(`state:${n}`, inv.failure?.name === n);
      for (const m of here) t.assertedAt.add(`${n}@${m}`);
    }
    if (inv.failure) {
      this.cached = null;
      return { invariant: 'state', subject: inv.failure.name, message: `${inv.failure.name}: ${inv.failure.message}`, step: 0 };
    }
    return null;
  }

  async overlays(): Promise<string[]> {
    const all = await inspect(this.s.page, { all: true, testids: false });
    return all.filter((i) => this.cfg.fuzz.overlayRoles.includes(i.role)).map((i) => `${i.role}${i.name ? ` "${i.name}"` : ''}`);
  }

  /** Invariants after every step. */
  async stepChecks(argv: string[], before: string[]): Promise<Failure | null> {
    this.cached = null;
    const t = this.trace;
    // The XSS canary first: injected markup usually also causes errors (an <img src=x> 404),
    // and "user input executed as script" is the diagnosis worth reporting.
    t.inv('xss');
    const x = await this.xss();
    if (x) { this.s.errors.drain(); return x; }
    t.inv('no-errors');
    const es = this.s.errors.drain();
    if (es.length) return { invariant: 'no-errors', message: es.map((e) => `${e.kind}: ${e.message}`).join('; '), step: 0 };
    // Any main-frame navigation (even a same-URL reload) starts a new undo segment.
    if (this.s.navigations !== this.navSeen) await this.afterNavigation();
    const ed = this.ed();
    if (ed) {
      t.inv('editor-check');
      const v = await ed.validate(this.s.page).catch((e) => ({ ok: false, errors: [`validate threw: ${e.message}`] }));
      if (!v.ok) return { invariant: 'editor-check', message: v.errors.join('; '), step: 0 };
    }
    if (this.cfg.layout.checks.length) t.inv('layout');
    const layout = await this.s.layout();
    if (layout.length) return { invariant: 'layout', message: layout.join('; '), step: 0 };
    if (hasPerf(this.cfg)) {
      const over = overBudget(this.cfg.perf, await drainPerf(this.s.page), this.s.lastActionMs);
      if (over) return { ...over, step: 0 };
    }
    if (isDismiss(argv) && before.length) {
      t.inv('overlay-hygiene');
      // Stacked overlays may need one dismissal each; then nothing may remain.
      for (let i = 1; i < before.length; i++) await this.s.run(argv, { log: false });
      const left = await this.overlays();
      if (left.length) return { invariant: 'overlay-hygiene', message: `${left.join(', ')} still open after ${argv.join(' ')} (open before: ${before.join(', ')})`, step: 0 };
      const trapped = await this.focusTrapped();
      if (trapped) return { invariant: 'overlay-hygiene', message: trapped, step: 0 };
    }
    // Any main-frame navigation (even a same-URL reload) starts a new undo segment.
    return null;
  }

  /**
   * Keyboard focus can activate controls the avoid-list keeps the mouse away from
   * (Space on "Log out"). If the editor is gone, teleport back with logged actions
   * so replays stay faithful, then start a fresh undo segment.
   */
  async afterNavigation() {
    const ed = this.cfg.editor;
    const has = async () => !ed || (await Promise.race([ed.ready(this.s.page).then(() => true, () => false), new Promise<boolean>((r) => setTimeout(() => r(false), 2000))]));
    // Keyboard can follow links the avoid-list keeps the mouse off (Tab to a link, Enter):
    // leaving the document under test is as bad as losing the editor.
    const samePath = () => { try { return new URL(this.s.page.url()).pathname === new URL(this.docURL).pathname; } catch { return false; } };
    if (this.navigation === 'follow' && !new RegExp(this.cfg.fuzz.returnOn).test(this.s.page.url())) {
      // Multi-page workflows: keep fuzzing wherever the app went; editor checks pause off-editor pages.
      this.editorOn = await has();
    } else if (!samePath() || !(await has())) {
      this.editorOn = !!ed;
      this.s.faults.clear();
      // Not logged: replay re-derives the same recovery through this code path.
      let r = await this.s.run(['open-doc', this.doc], { log: false });
      if (!r.ok) { await this.s.run(['login'], { log: false }); r = await this.s.run(['open-doc', this.doc], { log: false }); }
      if (!r.ok) throw new Error(`could not return to doc ${this.doc}: ${r.text}`);
      this.s.errors.drain(); // noise from the teleport itself (e.g. 401 redirect), not from the app under test
    }
    this.navSeen = this.s.navigations;
    await this.rebaseline();
  }

  /** After dismissal, Tab must move focus (except inside the editor, where Tab is an editing key). */
  async focusTrapped(): Promise<string | null> {
    const page = this.s.page;
    const id = () => page.evaluate(() => {
      const a = document.activeElement as HTMLElement | null;
      if (!a || a === document.body) return { key: 'body', editable: false, hidden: false };
      const w = window as unknown as { __fzId?: number };
      const el = a as HTMLElement & { __fzId?: number };
      el.__fzId ??= (w.__fzId = (w.__fzId ?? 0) + 1);
      const r = a.getBoundingClientRect();
      return { key: String(el.__fzId), editable: a.isContentEditable, hidden: !a.isConnected || (r.width === 0 && r.height === 0) };
    });
    const a = await id();
    if (a.hidden) return 'focus is on a hidden/detached element after dismissal';
    if (a.editable || a.key === 'body') return null;
    await this.s.run(['press', 'Tab'], { log: false });
    const b = await id();
    return b.key === a.key ? 'focus trapped: Tab did not move focus after dismissal' : null;
  }

  /** fuzz.clockStepMs: Date.now() jumps forward at each step boundary. */
  async tickClock() {
    if (this.cfg.fuzz.clockStepMs) await clockJump(this.s.page, this.cfg.fuzz.clockStepMs);
  }

  /** Errors are never silently dropped outside the harness's own teleports. */
  errorCheck(when: string): Failure | null {
    const es = this.s.errors.drain();
    return es.length ? { invariant: 'no-errors', message: `${es.map((e) => `${e.kind}: ${e.message}`).join('; ')} (${when})`, step: 0 } : null;
  }

  async rebaseline() {
    if (this.ed()) await this.ed()!.ready(this.s.page).catch(() => {});
    this.baseline = await this.state();
    this.segSnap = await this.snap();
    if (this.cfg.perf.heapGrowthMB) this.heapStart = await heapMB(this.s.page);
  }

  /** Heap growth over the current segment, measured before the reload that ends it. */
  async heapCheck(): Promise<Failure | null> {
    const budget = this.cfg.perf.heapGrowthMB;
    if (!budget || this.heapStart === null) return null;
    const now = await heapMB(this.s.page);
    if (now !== null && now - this.heapStart > budget) return { invariant: 'perf-heap', message: `JS heap grew ${(now - this.heapStart).toFixed(1)}MB (${this.heapStart} -> ${now}MB after GC) > ${budget}MB budget`, step: 0 };
    return null;
  }

  async focusEditor() {
    const d = parseTarget(this.cfg.fuzz.editorTarget);
    if (d) await locate(this.s.page, d).focus().catch(() => {});
  }

  async editorHasFocus(): Promise<boolean> {
    const d = parseTarget(this.cfg.fuzz.editorTarget);
    if (!d) return true;
    return locate(this.s.page, d).evaluate((el) => el.contains(document.activeElement)).catch(() => false);
  }

  /** Press `key` until the normalized state stops changing. Throws if a keypress moves focus out of the editor. */
  async unwind(key: string): Promise<JSONValue> {
    let prev = JSON.stringify(await this.state());
    let stable = 0;
    for (let i = 0; i < this.cfg.fuzz.historyLimit && stable < 3; i++) {
      await this.s.page.keyboard.press(key.replace('Mod', 'ControlOrMeta'));
      if (!(await this.editorHasFocus())) throw new FocusLeft(`${key} #${i + 1} moved focus out of the editor (unhandled shortcut fell through to the browser's native undo stack?)`);
      const cur = JSON.stringify(await this.state());
      stable = cur === prev ? stable + 1 : 0;
      prev = cur;
    }
    return JSON.parse(prev);
  }

  async undoRedo(): Promise<Failure | null> {
    if (!this.ed()) return null;
    this.trace.inv('undo-all');
    try {
      return await this.undoRedoInner();
    } catch (e) {
      if (e instanceof FocusLeft) return { invariant: 'undo-all', message: e.message, step: 0 };
      throw e;
    }
  }

  private async undoRedoInner(): Promise<Failure | null> {
    await this.focusEditor();
    // If the run ended mid-history (last actions were undos), "final" is the head of
    // the redo stack, not the current state. Redo to the head first.
    const final = await this.unwind('Mod+Shift+Z');
    const undone = await this.unwind('Mod+Z');
    if (!eq(undone, this.baseline)) return { invariant: 'undo-all', message: `undo-all did not return to initial state: ${diff(this.baseline, undone)}`, step: 0 };
    const redone = await this.unwind('Mod+Shift+Z');
    if (!eq(redone, final)) return { invariant: 'redo-all', message: `redo-all did not return to the head of history: ${diff(final, redone)}`, step: 0 };
    return this.errorCheck('during undo/redo');
  }

  async roundTrip(): Promise<Failure | null> {
    const ed = this.ed();
    const app = this.cfg.app;
    // Needs a way to know saves landed, and something to compare (editor state or persisted fields).
    if (!app.settle || (!ed && !this.cfg.fuzz.persist.length)) return null;
    // Faults end before persistence is judged: the app must recover (retry) on its own.
    this.s.faults.clear();
    const late = this.errorCheck('late (after the last step)');
    if (late) return late;
    const heap = await this.heapCheck();
    if (heap) return heap;
    const t = Date.now();
    try {
      await app.settle(this.s.ctx);
    } catch (e) {
      return { invariant: 'settle', message: `save never settled: ${(e as Error).message}`, step: 0 };
    }
    const settleMs = Date.now() - t;
    if (this.cfg.perf.settleMs && settleMs > this.cfg.perf.settleMs) return { invariant: 'perf-settle', message: `save took ${settleMs}ms to settle > ${this.cfg.perf.settleMs}ms budget`, step: 0 };
    const before = await this.snap();
    const pre = this.errorCheck('before reload');
    if (pre) return pre;
    await this.s.page.reload({ waitUntil: 'domcontentloaded' });
    if (ed) await ed.ready(this.s.page);
    await this.s.quiet();
    const after = await this.snap();
    const post = this.errorCheck('after reload') ?? (await this.xss());
    if (post) return post;
    this.baseline = (after as { editor: JSONValue }).editor;
    this.segSnap = after;
    this.navSeen = this.s.navigations;
    this.cached = null;
    this.trace.inv('round-trip', !eq(before, after));
    if (!eq(before, after)) return { invariant: 'round-trip', message: `state changed across save+reload: ${diff(before, after)}`, step: 0 };
    return null;
  }

  /**
   * Execute a fixed action list (fuzz generation passes `gen` instead).
   * The same code path serves fuzz, replay and shrink, so invariants fire identically.
   */
  async run(opts: RunOpts): Promise<RunOutcome> {
    const strict = opts.strict ?? this.cfg.fuzz.strict;
    this.navigation = opts.navigation ?? this.cfg.fuzz.navigation;
    const t0 = Date.now();
    if (opts.viewport) this.s.viewport = resolveViewport(this.cfg, opts.viewport);
    this.s.profile = opts.profile ?? '';
    const setup = await this.setup(opts.doc);
    const out: RunOutcome = { setup, actions: [], skipped: [], ms: 0 };
    const prefix = opts.prefix ?? [];
    const genSteps = opts.gen ? (prefix.length ? Math.max(opts.gen.steps - prefix.length, Math.ceil(opts.gen.steps / 3)) : opts.gen.steps) : 0;
    const total = prefix.length + (opts.gen ? genSteps : opts.actions!.length);
    const config = { viewport: this.s.viewport.name === 'default' ? 'desktop' : this.s.viewport.name, browser: this.s.browser.browserType().name(), profile: this.s.profile };
    let tPrefix = prefix.length ? 0 : -1;
    const finish = () => {
      out.ms = Date.now() - t0;
      if (prefix.length) out.prefix = { length: prefix.length, skipped: out.skipped.filter((x) => x.step <= prefix.length).length, ms: tPrefix > 0 ? tPrefix - t0 : out.ms };
      out.coverage = this.trace.toCoverage(out.actions.length, config);
      out.features = [...this.trace.firstSeen];
      return out;
    };
    const every = this.cfg.fuzz.roundTripEvery;
    const fail = async (f: Failure, before: JSONValue) => {
      out.failure = { ...f, key: failureKey(f) };
      out.stateBefore = before;
      out.stateAfter = this.ed() ? await this.ed()!.getState(this.s.page).catch(() => null) : null;
      out.errors = this.s.errors.drain();
      out.screenshot = await this.s.page.screenshot().catch(() => undefined);
    };
    // Static layout problems exist before any action: report them at step 0 so the repro is empty.
    const initial = await this.s.layout();
    if (initial.length) {
      await fail({ invariant: 'layout', message: `${initial.join('; ')} (present on load, before any action)`, step: 0 }, null);
      return finish();
    }
    const first = await this.observe(0);
    if (first) { await fail(first, null); return finish(); }
    for (let i = 0; i < total; i++) {
      if (i === prefix.length && tPrefix === 0) tPrefix = Date.now();
      const argv = i < prefix.length ? prefix[i] : opts.gen ? await this.next(opts.gen.rng) : opts.actions![i - prefix.length];
      const check = this.cfg.checks[argv[0]] ? argv[0] : null;
      const before = this.ed() ? await this.ed()!.getState(this.s.page).catch(() => null) : null;
      const overlaysBefore = isDismiss(argv) ? await this.overlays() : [];
      const logLen = this.s.log.length;
      const r = await this.s.run(argv, { timeout: this.cfg.fuzz.actionTimeout });
      if (!r.ok && r.assertion) {
        // A failed `expect` (directly, or inside a check/macro): the app produced the wrong outcome.
        if (check) this.trace.check(check, false);
        out.actions.push(...this.s.log.slice(logLen), r.failedArgv ?? argv);
        const subject = displayLine(r.failedArgv ?? argv);
        await fail({ invariant: 'outcome', subject, message: `${subject}: ${r.errors?.[0] ?? r.text}`, step: out.actions.length }, before);
        break;
      }
      if (!r.ok) {
        // Fast-fail errors (missing/disabled target) are always skips; real actionability
        // timeouts (covered, never stable) become failures in strict mode.
        if (strict && /Timeout \d+ms exceeded/.test(r.text)) {
          out.actions.push(argv); // the repro must replay the action that could not be performed
          await fail({ invariant: 'actionability', subject: displayLine(argv), message: `${displayLine(argv)}: ${r.text.replace(/^error: /, '')}`, step: out.actions.length }, before);
          break;
        }
        if (check) this.trace.check(check, false);
        this.trace.skip(r.text);
        out.skipped.push({ step: i + 1, argv, reason: r.text });
        this.s.errors.drain();
        continue;
      }
      out.actions.push(...this.s.log.slice(logLen));
      if (check) {
        this.trace.check(check, true);
        const ms = this.cfg.checks[check].milestone;
        if (ms) { this.trace.milestones.add(ms); this.trace.see(`ms:${ms}`, out.actions.length); }
      }
      await this.tickClock();
      if (opts.onStep) await opts.onStep(out.actions.length, argv, this.s.page);
      const f = (await this.stepChecks(argv, overlaysBefore)) ?? (await this.observe(out.actions.length));
      if (f) { await fail({ ...f, step: out.actions.length }, before); break; }
      if (every && (i + 1) % every === 0 && i + 1 < total) {
        const rt = await this.roundTrip();
        if (rt) { await fail({ ...rt, step: out.actions.length }, before); break; }
      }
    }
    if (!out.failure) {
      const before = this.ed() ? await this.ed()!.getState(this.s.page).catch(() => null) : null;
      this.s.faults.clear();
      const f = this.errorCheck('late (after the last step)') ?? (await this.undoRedo()) ?? (await this.roundTrip());
      if (f) await fail({ ...f, step: out.actions.length }, before);
    }
    return finish();
  }
}

class FocusLeft extends Error {}

export const eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** First differing path, compact. */
export function diff(a: unknown, b: unknown, p = '$'): string {
  if (eq(a, b)) return 'equal';
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b || Array.isArray(a) !== Array.isArray(b)) {
    return `${p}: ${trunc(JSON.stringify(a))} -> ${trunc(JSON.stringify(b))}`;
  }
  const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])];
  for (const k of keys) {
    const x = (a as Record<string, unknown>)[k];
    const y = (b as Record<string, unknown>)[k];
    if (!eq(x, y)) return diff(x, y, Array.isArray(a) ? `${p}[${k}]` : `${p}.${k}`);
  }
  return `${p}: differs`;
}
const trunc = (s: string | undefined) => (s && s.length > 120 ? s.slice(0, 117) + '...' : String(s));

const hasPerf = (c: Cfg) => !!(c.perf.actionMs || c.perf.longTaskMs || c.perf.cls !== undefined);

/**
 * Delta debugging (ddmin) with a batch-parallel predicate: candidates of one
 * round are tested `parallel` at a time and the lowest-index failing one wins,
 * so the result is identical to the sequential algorithm.
 */
export async function ddmin<T>(items: T[], fails: (cand: T[]) => Promise<boolean>, parallel = 1, budget = () => true): Promise<T[]> {
  const firstFailing = async (cands: T[][]): Promise<number> => {
    for (let i = 0; i < cands.length; i += parallel) {
      const batch = cands.slice(i, i + parallel);
      const res = await Promise.all(batch.map((c) => (budget() ? fails(c) : Promise.resolve(false))));
      const hit = res.indexOf(true);
      if (hit >= 0) return i + hit;
      if (!budget()) return -1;
    }
    return -1;
  };
  let cur = items;
  let n = 2;
  while (cur.length >= 2 && budget()) {
    const size = Math.ceil(cur.length / n);
    const comps: T[][] = [];
    for (let i = 0; i < n; i++) {
      const comp = [...cur.slice(0, i * size), ...cur.slice((i + 1) * size)];
      if (comp.length && comp.length < cur.length) comps.push(comp);
    }
    const hit = await firstFailing(comps);
    if (hit >= 0) { cur = comps[hit]; n = Math.max(n - 1, 2); continue; }
    if (n >= cur.length) break;
    n = Math.min(n * 2, cur.length);
  }
  // 1-minimality pass: try removing each remaining element (from the end).
  for (let i = cur.length - 1; i >= 0 && cur.length > 1 && budget(); ) {
    const idx: number[] = [];
    for (let j = i; j > i - parallel && j >= 0; j--) idx.push(j);
    const hit = await firstFailing(idx.map((j) => [...cur.slice(0, j), ...cur.slice(j + 1)]));
    if (hit >= 0) { const j = idx[hit]; cur = [...cur.slice(0, j), ...cur.slice(j + 1)]; i = Math.min(j, cur.length) - 1; }
    else i -= idx.length;
  }
  return cur;
}

/** Shrink a failing action log with a pool of runners (one per worker); keeps the same bug (failureKey). */
export async function shrink(runners: RunLike[], doc: string, actions: string[][], key: string, budget: { maxRuns: number; maxSeconds: number }, onProgress?: (n: number, len: number) => void, strict?: boolean, viewport?: string, navigation?: 'return' | 'follow', profile?: string) {
  const deadline = Date.now() + budget.maxSeconds * 1000;
  let runs = 0;
  let last: { len: number; o: RunOutcome } | null = null;
  const free = [...runners];
  const waiters: ((r: RunLike) => void)[] = [];
  const acquire = () => new Promise<RunLike>((res) => { const r = free.pop(); if (r) res(r); else waiters.push(res); });
  const release = (r: RunLike) => { const w = waiters.shift(); if (w) w(r); else free.push(r); };
  const within = () => runs < budget.maxRuns && Date.now() < deadline;
  const fails = async (cand: string[][]) => {
    runs++;
    const r = await acquire();
    try {
      const o = await r.run({ doc, actions: cand, strict, viewport, navigation, profile });
      onProgress?.(runs, cand.length);
      const ok = sameBug(key, o.failure);
      if (ok && (!last || cand.length <= last.len)) last = { len: cand.length, o };
      return ok;
    } finally { release(r); }
  };
  const result = await ddmin(actions, fails, runners.length, within);
  return { actions: result, runs, outcome: (last as { o: RunOutcome } | null)?.o ?? null };
}
