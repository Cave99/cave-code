// Multi-user fuzzing: two sessions (two users / two tabs) on ONE tenant edit
// the same document. Each step one of them acts; both pages are quiesced so
// background saves land deterministically. At the end both settle and reload,
// then the collab invariant decides whether anyone's work vanished silently.
//
// Actions are stored as ['@a' | '@b', ...argv] so the same shrink/replay
// machinery works; repro scripts render them as `fz --session ... --tenant ...`.
import type { JSONValue } from './types.ts';
import { locateAll, parseTarget } from './inspect.ts';
import { Runner, diff, eq, failureKey, type Failure, type RunLike, type RunOpts, type RunOutcome } from './fuzz.ts';
import { mergeCoverage } from './coverage.ts';
import { displayLine } from './shell.ts';
import { resolveViewport, type Session } from './session.ts';

export const COLLAB_IDS = ['a', 'b'] as const;

export class CollabRunner implements RunLike {
  r: Record<'a' | 'b', Runner>;
  constructor(a: Session, b: Session) {
    this.r = { a: new Runner(a), b: new Runner(b) };
  }

  private async conflictShown(who: 'a' | 'b'): Promise<boolean> {
    const t = this.r[who].cfg.fuzz.collab.conflict;
    const d = t ? parseTarget(t) : null;
    if (!d) return false;
    // Any visible match counts: apps often keep empty (invisible) live regions with the same role.
    return locateAll(this.r[who].s.page, d).filter({ visible: true }).count().then((n) => n > 0, () => false);
  }

  async run(opts: RunOpts): Promise<RunOutcome> {
    const t0 = Date.now();
    const { a, b } = this.r;
    const cfg = a.cfg;
    if (opts.viewport) for (const x of [a, b]) x.s.viewport = resolveViewport(cfg, opts.viewport);
    for (const x of [a, b]) x.s.profile = opts.profile ?? '';
    // User A sets the data up; user B joins it.
    const setup = [
      ...(await a.setup(opts.doc)).map((s) => ['@a', ...s]),
      ...(await b.setup(opts.doc, true)).map((s) => ['@b', ...s]),
    ];
    const out: RunOutcome = { setup, actions: [], skipped: [], ms: 0 };
    const fail = async (f: Failure, who: 'a' | 'b', before: JSONValue) => {
      const x = this.r[who];
      out.failure = { ...f, message: `[user ${who}] ${f.message}`, key: failureKey(f) };
      out.stateBefore = before;
      out.stateAfter = x.cfg.editor ? await x.cfg.editor.getState(x.s.page).catch(() => null) : null;
      out.errors = [...a.s.errors.drain(), ...b.s.errors.drain()];
      out.screenshot = await x.s.page.screenshot().catch(() => undefined);
    };
    const prefix = opts.prefix ?? [];
    const total = prefix.length + (opts.gen ? opts.gen.steps : opts.actions!.length);
    for (let i = 0; i < total; i++) {
      let who: 'a' | 'b';
      let argv: string[];
      if (opts.gen && i >= prefix.length) {
        who = opts.gen.rng.chance(0.5) ? 'a' : 'b';
        argv = await this.r[who].next(opts.gen.rng);
      } else {
        const [tag, ...rest] = i < prefix.length ? prefix[i] : opts.actions![i - prefix.length];
        who = tag === '@b' ? 'b' : 'a';
        argv = rest;
      }
      const x = this.r[who];
      const other = this.r[who === 'a' ? 'b' : 'a'];
      const before = cfg.editor ? await cfg.editor.getState(x.s.page).catch(() => null) : null;
      const overlaysBefore = argv[0] === 'click-outside' || (argv[0] === 'press' && argv[1] === 'Escape') ? await x.overlays() : [];
      const logLen = x.s.log.length;
      const res = await x.s.run(argv, { timeout: cfg.fuzz.actionTimeout });
      // The idle user's page keeps running (autosave timers, retries): settle it too.
      await other.s.quiet();
      if (!res.ok && res.assertion) {
        out.actions.push(...x.s.log.slice(logLen).map((l) => [`@${who}`, ...l]), [`@${who}`, ...(res.failedArgv ?? argv)]);
        const subject = displayLine(res.failedArgv ?? argv);
        await fail({ invariant: 'outcome', subject, message: `${subject}: ${res.errors?.[0] ?? res.text}`, step: out.actions.length }, who, before);
        break;
      }
      if (!res.ok) {
        if ((opts.strict ?? cfg.fuzz.strict) && /Timeout \d+ms exceeded/.test(res.text)) {
          out.actions.push([`@${who}`, ...argv]);
          await fail({ invariant: 'actionability', message: `${argv.join(' ')}: ${res.text.replace(/^error: /, '')}`, step: out.actions.length }, who, before);
          break;
        }
        out.skipped.push({ step: i + 1, argv: [`@${who}`, ...argv], reason: res.text });
        x.s.errors.drain();
        continue;
      }
      out.actions.push(...x.s.log.slice(logLen).map((l) => [`@${who}`, ...l]));
      await x.tickClock();
      const f = (await x.stepChecks(argv, overlaysBefore)) ?? other.errorCheck('while the other user acted') ?? (await x.observe(out.actions.length));
      if (f) { await fail({ ...f, step: out.actions.length }, f.message.includes('other user') ? (who === 'a' ? 'b' : 'a') : who, before); break; }
    }
    if (!out.failure) {
      const f = await this.finish();
      if (f) await fail(f.failure, f.who, null);
    }
    out.ms = Date.now() - t0;
    const cfgName = { viewport: a.s.viewport.name === 'default' ? 'desktop' : a.s.viewport.name, browser: a.s.browser.browserType().name(), profile: a.s.profile };
    const merged = mergeCoverage([a.trace.toCoverage(0, cfgName), b.trace.toCoverage(0, cfgName)]);
    // Two users, one run: one per-run record with the union of what either user reached.
    const [ra, rb] = merged.perRun;
    const u = (x: string[], y: string[]) => [...new Set([...x, ...y])].sort();
    out.coverage = { ...merged, runs: 1, actions: out.actions.length, perRun: [{ ...ra, milestones: u(ra.milestones, rb.milestones), asserted: u(ra.asserted, rb.asserted), assertedAt: u(ra.assertedAt, rb.assertedAt), checks: u(ra.checks, rb.checks), routes: u(ra.routes, rb.routes), states: u(ra.states, rb.states) }] };
    return out;
  }

  /** Settle both users, reload both, and judge what survived. */
  private async finish(): Promise<{ failure: Failure; who: 'a' | 'b' } | null> {
    const cfg = this.r.a.cfg;
    const ed = cfg.editor;
    const app = cfg.app;
    const pre: Record<string, { state: JSONValue; conflict: boolean }> = {};
    for (const who of COLLAB_IDS) {
      const x = this.r[who];
      x.s.faults.clear();
      const late = x.errorCheck('late (after the last step)');
      if (late) return { failure: late, who };
      let conflict = await this.conflictShown(who);
      // A user told about a conflict legitimately has unsaved work: don't wait for "Saved".
      // A retry that was pending during a fault can hit the conflict *while* settling,
      // so race the two outcomes instead of checking once up front.
      if (!conflict && app.settle) {
        let done = false;
        const watch = (async () => {
          while (!done) { if (await this.conflictShown(who)) return 'conflict' as const; await x.s.page.waitForTimeout(100); }
          return 'stopped' as const;
        })();
        const r = await Promise.race([app.settle(x.s.ctx).then(() => 'saved' as const, (e: Error) => e), watch]);
        done = true;
        if (r === 'conflict' || (r instanceof Error && (await this.conflictShown(who)))) conflict = true;
        else if (r instanceof Error) return { failure: { invariant: 'settle', message: `save never settled: ${r.message}`, step: 0 }, who };
      }
      pre[who] = { state: await x.snap(), conflict };
    }
    if (cfg.fuzz.collab.expect === 'converge' && !eq(pre.a.state, pre.b.state)) {
      return { failure: { invariant: 'collab-converge', message: `live states differ after both settled: ${diff(pre.a.state, pre.b.state)}`, step: 0 }, who: 'b' };
    }
    const post: Record<string, JSONValue> = {};
    for (const who of COLLAB_IDS) {
      const x = this.r[who];
      await x.s.page.reload({ waitUntil: 'domcontentloaded' });
      if (ed) await ed.ready(x.s.page);
      await x.s.quiet();
      const e = x.errorCheck('after reload');
      if (e) return { failure: e, who };
      post[who] = await x.snap();
    }
    if (!eq(post.a, post.b)) {
      return { failure: { invariant: 'collab-converge', message: `after reload the users see different documents: ${diff(post.a, post.b)}`, step: 0 }, who: 'b' };
    }
    if (cfg.fuzz.collab.expect === 'no-lost-update') {
      for (const who of COLLAB_IDS) {
        // Only a user who changed the document since their last page load has work to
        // lose (Runner.baseline = state at setup or at the latest navigation/reload).
        // Seeing the other user's saved edits after a reload is correct.
        const edited = !eq(pre[who].state, this.r[who].segSnap);
        if (edited && !pre[who].conflict && !eq(pre[who].state, post[who])) {
          return { failure: { invariant: 'lost-update', message: `user ${who}'s saved work was overwritten without a conflict warning${cfg.fuzz.collab.conflict ? ` (no visible ${cfg.fuzz.collab.conflict})` : ''}: ${diff(pre[who].state, post[who])}`, step: 0 }, who };
        }
      }
    }
    return null;
  }
}
