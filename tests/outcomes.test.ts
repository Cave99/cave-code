// Outcome assertions, output truncation, structured diffs, coverage reporting,
// and the worker-isolation guard.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseAssertions, docText } from '../core/expect.ts';
import { displayLine, tokenize, toLine } from '../core/shell.ts';
import { diffData, type Item } from '../core/inspect.ts';
import { coverage, workerIsolationError } from '../core/local.ts';
import type { Cfg } from '../core/session.ts';

test('parseAssertions: flags, exact and regex forms; rejects junk', () => {
  assert.deepEqual(parseAssertions(['visible', 'value=Q3 plan', 'text~=^Saved', 'count=3']), [
    { key: 'visible' }, { key: 'value', op: '=', want: 'Q3 plan' }, { key: 'text', op: '~=', want: '^Saved' }, { key: 'count', op: '=', want: '3' },
  ]);
  assert.deepEqual(parseAssertions(['value=a=b']), [{ key: 'value', op: '=', want: 'a=b' }], 'only the first = splits');
  assert.throws(() => parseAssertions([]), /expect/);
  assert.throws(() => parseAssertions(['colour=red']), /bad assertion/);
});

test('docText flattens ProseMirror-style JSON', () => {
  const doc = { type: 'doc', content: [{ type: 'heading', content: [{ type: 'text', text: 'Hi' }] }, { type: 'paragraph', content: [{ type: 'text', text: 'a' }, { type: 'text', text: 'b' }] }] };
  assert.equal(docText(doc), 'Hi\nab');
});

test('displayLine elides long args (terminal only); toLine keeps them for replay', () => {
  const argv = ['paste', 'y'.repeat(20000)];
  const shown = displayLine(argv);
  assert.ok(shown.length < 60, shown);
  assert.match(shown, /…\(20000 chars\)$/);
  assert.deepEqual(tokenize(toLine(argv)), argv);
});

test('diffData: structured, change-only payload for --json', () => {
  const it = (ref: string, name: string, flags: string[] = []): Item => ({ ref, role: 'button', name, depth: 0, flags, inEditor: false, desc: { role: 'button', name, nth: 0 }, target: `button "${name}"`, reachable: true });
  const d = diffData([it('e1', 'Bold'), it('e2', 'Gone')], [it('e1', 'Bold', ['pressed']), it('e3', 'New')]);
  assert.deepEqual(d.added.map((x) => x.name), ['New']);
  assert.deepEqual(d.removed.map((x) => x.name), ['Gone']);
  assert.deepEqual(d.changed.map((x) => x.name), ['Bold']);
  assert.equal(d.unchanged, 0);
  const same = diffData([it('e1', 'Bold')], [it('e1', 'Bold')]);
  assert.deepEqual([same.added.length, same.removed.length, same.changed.length, same.unchanged], [0, 0, 0, 1]);
});

const cfgOf = (o: Partial<Cfg> & { fuzz?: Partial<Cfg['fuzz']> }) => ({
  editor: undefined, layout: { checks: ['overflow'], minContrast: 4.5, allow: [] }, perf: {}, checks: {},
  ...o,
  app: { name: 'x', settle: async () => {}, ...(o.app ?? {}) },
  fuzz: { persist: [], weights: {}, ...(o.fuzz ?? {}) },
}) as unknown as Cfg;

test('coverage says plainly when saves are never compared and no outcomes are checked', () => {
  const c = coverage(cfgOf({}));
  assert.ok(c.off.some((x) => x.startsWith('round-trip (no editor adapter and no fuzz.persist')), c.off.join(' | '));
  assert.ok(c.off.some((x) => x.startsWith('outcome checks (none defined')));
  const withPersist = coverage(cfgOf({ fuzz: { persist: ['textbox "Title"'] } as never, checks: { t: { steps: ['reload'], fuzz: true } } }));
  assert.ok(withPersist.on.includes('round-trip(textbox "Title")'));
  assert.ok(withPersist.on.some((x) => x === 'outcome checks: 1 defined (all run by `fz checks`), 1 replayed mid-fuzz'));
});

test('workerIsolationError: never let non-isolated workers share a backend', () => {
  const app = { name: 'x' } as never;
  assert.equal(workerIsolationError({ app, fuzz: {} as never }, 1), null);
  assert.match(workerIsolationError({ app, fuzz: {} as never }, 4)!, /needs isolated backend state/);
  assert.match(workerIsolationError({ app, fuzz: { workerBaseURLs: ['a', 'b'] } as never }, 4)!, /only 2 distinct fuzz.workerBaseURLs/);
  assert.equal(workerIsolationError({ app, fuzz: { workerBaseURLs: ['a', 'b', 'c', 'd'] } as never }, 4), null);
  assert.match(workerIsolationError({ app, fuzz: { workerBaseURLs: ['a', 'a', 'a', 'a'] } as never }, 4)!, /only 1 distinct/, 'copies of one URL are one backend');
  assert.equal(workerIsolationError({ app: { name: 'x', isolated: true } as never, fuzz: {} as never }, 8), null);
});

test('watchdog: a command whose browser call never returns becomes a reported failure', async () => {
  const { Session } = await import('../core/session.ts');
  const cfg = { allowlist: [], macros: {}, viewports: {}, fuzz: { faultUrls: ['/api/'], commandTimeout: 150, quiesce: { capMs: 0 } } } as never;
  const s = new Session(cfg);
  (s as unknown as { exec: () => Promise<never> }).exec = () => new Promise(() => {});
  const t = Date.now();
  const r = await s.run(['press', 'Enter']);
  assert.equal(r.ok, false);
  assert.equal(r.hung, true);
  assert.match(r.text, /did not finish within 150ms/);
  assert.ok(Date.now() - t < 1000);
});
