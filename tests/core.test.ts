// Unit tests for core's pure logic. Run: npm test (node:test, no deps).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tokenize, toLine } from '../core/shell.ts';
import { Rng, pickStable } from '../core/rng.ts';
import { parseSnapshot, parseTarget, formatTarget, diffItems, type Item } from '../core/inspect.ts';
import { ddmin, diff } from '../core/fuzz.ts';
import { argvOf } from '../core/session.ts';
import { tiptap, tableProblems } from '../adapters/editor/tiptap.ts';
import { commandHelp, COMMANDS } from '../core/spec.ts';

test('shell: tokenize/toLine round-trips awkward argv', () => {
  for (const argv of [['type', "it's \"q\""], ['type', ''], ['press', 'Mod+B', 'ArrowLeft*3'], ['type', 'a\nb\tc'], ['click', 'button "Bold" #2']]) {
    assert.deepEqual(tokenize(toLine(argv)), argv);
  }
});

test('argvOf guards positionals that look like flags', () => {
  assert.deepEqual(argvOf('type', ['- item']), ['type', '--', '- item']);
  assert.deepEqual(argvOf('paste', ['x'], ['--html']), ['paste', '--html', 'x']);
});

test('rng: same seed, same stream; different seeds differ', () => {
  const a = new Rng(7), b = new Rng(7), c = new Rng(8);
  const xs = Array.from({ length: 5 }, () => a.next());
  assert.deepEqual(xs, Array.from({ length: 5 }, () => b.next()));
  assert.notDeepEqual(xs, Array.from({ length: 5 }, () => c.next()));
});

test('pickStable: unrelated candidates do not change the choice', () => {
  const base = ['button "Bold"', 'button "Italic"', 'button "Undo"', 'link "Home"'];
  for (let seed = 1; seed < 50; seed++) {
    const chosen = pickStable(new Rng(seed), base, (x) => x);
    const withExtra = pickStable(new Rng(seed), [...base, 'button "Redo"'], (x) => x);
    // Either the same element, or the newcomer itself won.
    assert.ok(withExtra === chosen || withExtra === 'button "Redo"');
  }
});

test('targets: parse/format round-trip', () => {
  for (const t of ['button "Bold"', 'button "Bold" #2', 'paragraph #5', 'tid=save', 'tid=row#3', 'f1:button "OK"', 'textbox "Say \\"hi\\""']) {
    const d = parseTarget(t);
    assert.ok(d, t);
    assert.equal(formatTarget(d!), t);
  }
  assert.equal(parseTarget('div.cls > a'), null, 'CSS is rejected');
});

test('parseSnapshot: refs, flags, containers, editor scope', () => {
  const yaml = [
    '- toolbar "Formatting" [ref=e1]:',
    '  - button "Bold" [pressed] [ref=e2]',
    '- textbox "Note body" [ref=e3]:',
    '  - paragraph [ref=e4]: hello',
    '- textbox "Title" [ref=e5]: Welcome',
    '- generic [ref=e6] [cursor=pointer]: raw',
  ].join('\n');
  const n = parseSnapshot(yaml);
  assert.deepEqual(n.map((x) => x.ref), ['e1', 'e2', 'e3', 'e4', 'e5', 'e6']);
  assert.equal(n[1].container, 'toolbar "Formatting"');
  assert.deepEqual(n[1].flags, ['pressed']);
  assert.equal(n[3].inEditor, true);
  assert.equal(n[4].inEditor, false, 'a sibling single-line textbox is not the editor');
  assert.ok(n[5].flags.includes('clickable'));
});

test('diffItems: added/removed/changed only', () => {
  const it = (ref: string, role: string, name: string, flags: string[] = [], container?: string): Item =>
    ({ ref, role, name, depth: 0, flags, container, inEditor: false, desc: { role, name, nth: 0 }, target: `${role} "${name}"`, reachable: true });
  const before = [it('e1', 'button', 'Bold'), it('e2', 'button', 'Block type')];
  const after = [it('e1', 'button', 'Bold'), it('e2', 'button', 'Block type', ['expanded']), it('e9', 'option', 'Quote', [], 'listbox "Block types"')];
  const out = diffItems(before, after);
  assert.match(out, /~ e2 button "Block type" \[expanded\]/);
  assert.match(out, /\[listbox "Block types"\]\n\+ e9 option "Quote"/);
  assert.doesNotMatch(out, /Bold/);
  assert.match(diffItems(after, after), /no change/);
});

test('ddmin: finds the minimal failing subsequence, sequential == parallel', async () => {
  const items = Array.from({ length: 40 }, (_, i) => i);
  const fails = async (c: number[]) => c.includes(7) && c.includes(23) && c.indexOf(7) < c.indexOf(23);
  assert.deepEqual(await ddmin(items, fails, 1), [7, 23]);
  assert.deepEqual(await ddmin(items, fails, 4), [7, 23]);
});

test('ddmin: respects the budget', async () => {
  let calls = 0;
  const out = await ddmin(Array.from({ length: 64 }, (_, i) => i), async (c) => { calls++; return c.includes(3); }, 1, () => calls < 5);
  assert.ok(calls <= 5);
  assert.ok(out.includes(3));
});

test('diff reports the first differing path', () => {
  assert.equal(diff({ a: [1, { b: 2 }] }, { a: [1, { b: 3 }] }), '$.a[1].b: 2 -> 3');
  assert.equal(diff({ x: 1 }, { x: 1 }), 'equal');
});

test('tiptap normalize: key order, empty attrs, mark order, text merging', () => {
  const n = tiptap().normalize;
  const a = { type: 'doc', content: [{ type: 'paragraph', attrs: { id: 'x1' }, content: [{ type: 'text', text: 'ab', marks: [{ type: 'italic' }, { type: 'bold' }] }, { type: 'text', text: 'c', marks: [{ type: 'bold' }, { type: 'italic' }] }] }] };
  const b = { content: [{ content: [{ text: 'abc', type: 'text', marks: [{ type: 'bold' }, { type: 'italic' }] }], type: 'paragraph' }], type: 'doc' };
  assert.deepEqual(n(a as never), n(b as never));
});

test('tableProblems: rectangular ok, ragged and overlapping detected', () => {
  const cell = (attrs: object = {}) => ({ type: 'tableCell', attrs, content: [{ type: 'paragraph' }] });
  const t = (...rows: object[][]) => ({ type: 'doc', content: [{ type: 'table', content: rows.map((r) => ({ type: 'tableRow', content: r })) }] });
  assert.deepEqual(tableProblems(t([cell(), cell()], [cell(), cell()])), []);
  assert.deepEqual(tableProblems(t([cell({ colspan: 2 })], [cell(), cell()])), []);
  assert.deepEqual(tableProblems(t([cell({ rowspan: 2 }), cell()], [cell()])), []);
  assert.ok(tableProblems(t([cell(), cell()], [cell()])).some((p) => /width 1/.test(p)));
  assert.ok(tableProblems(t([cell({ rowspan: 3 })], [cell()])).some((p) => /overflows/.test(p)));
});

test('every command has help, an example, and logged commands are acts/teleports', () => {
  for (const c of COMMANDS) {
    assert.ok(commandHelp(c.name)?.includes(c.example), c.name);
    if (c.logged) assert.ok(['act', 'teleport', 'editor'].includes(c.group), c.name);
  }
});
