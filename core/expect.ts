// `expect`: declarative outcome assertions on the live page, by role+name
// target (never CSS). Polls until it holds or times out, then reports exactly
// what it saw. Used by agents directly, inside macros/flows, and as named
// `checks` that `fz checks` runs and the fuzzer replays and shrinks.
import type { Page } from 'playwright';
import type { EditorAdapter } from './types.ts';
import { locateAll, parseTarget, type Desc } from './inspect.ts';

export interface Assertion { key: 'visible' | 'hidden' | 'checked' | 'unchecked' | 'enabled' | 'disabled' | 'value' | 'text' | 'count'; op?: '=' | '~='; want?: string }

export const EXPECT_HELP = "expect <target|url|editor> <visible|hidden|checked|unchecked|enabled|disabled|value=..|value~=re|text=..|text~=re|count=n>...";

export function parseAssertions(tokens: string[]): Assertion[] {
  if (!tokens.length) throw new Error(`${EXPECT_HELP}`);
  return tokens.map((t) => {
    if (/^(visible|hidden|checked|unchecked|enabled|disabled)$/.test(t)) return { key: t as Assertion['key'] };
    const m = /^(value|text|count)(~=|=)([\s\S]*)$/.exec(t);
    if (!m) throw new Error(`bad assertion ${JSON.stringify(t)}; ${EXPECT_HELP}`);
    return { key: m[1] as Assertion['key'], op: m[2] as '=' | '~=', want: m[3] };
  });
}

const matches = (a: Assertion, got: string) => (a.op === '~=' ? new RegExp(a.want!).test(got) : got === a.want);
const show = (s: string | null) => (s === null ? 'nothing' : JSON.stringify(s.length > 80 ? s.slice(0, 77) + '...' : s));

/** Concatenated text of a ProseMirror-style JSON doc (any editor whose JSON has `text` leaves). */
export function docText(n: unknown): string {
  if (typeof n === 'string') return n;
  if (Array.isArray(n)) return n.map(docText).join('');
  if (!n || typeof n !== 'object') return '';
  // DOM-tree states (contenteditable adapter): { t: tag, c: children }; blocks end lines.
  if ('t' in n) { const o = n as { t: string; c?: unknown[] }; const inner = (o.c ?? []).map(docText).join(''); return /^(p|div|h[1-6]|li|blockquote|pre|tr)$/.test(o.t) ? inner + '\n' : inner; }
  const o = n as { text?: string; content?: unknown[] };
  return (o.text ?? '') + (o.content ?? []).map(docText).join(o.content && o.content.some((c) => (c as { type?: string }).type !== 'text') ? '\n' : '');
}

/** One check of all assertions; returns the first failure message, or null. */
async function once(page: Page, subject: string, d: Desc | null, as: Assertion[], editor?: EditorAdapter): Promise<string | null> {
  for (const a of as) {
    if (subject === 'url' || subject === 'editor') {
      const got = subject === 'url' ? page.url() : docText(await editor!.getState(page)).replace(/\n+$/, '');
      if (a.key !== 'value' && a.key !== 'text') return `${subject} supports value/text assertions only`;
      if (!matches(a, got)) return `expected ${subject} ${a.key}${a.op}${JSON.stringify(a.want)}, got ${show(got)}`;
      continue;
    }
    const all = locateAll(page, d!);
    const visible = all.filter({ visible: true });
    const n = await visible.count();
    const el = d!.tid ? all.nth(d!.tidNth ?? 0) : all.nth(d!.nth);
    switch (a.key) {
      case 'count': if (String(n) !== a.want) return `expected ${subject} count=${a.want}, got ${n} visible`; break;
      case 'hidden': if (await el.isVisible().catch(() => false)) return `expected ${subject} hidden, but it is visible`; break;
      case 'visible': if (!(await el.isVisible().catch(() => false))) return `expected ${subject} visible, but it is ${(await el.count()) ? 'hidden' : 'not on the page'}`; break;
      default: {
        if (!(await el.count())) return `expected ${subject} ${a.key}${a.op ?? ''}${a.want !== undefined ? JSON.stringify(a.want) : ''}, but it is not on the page`;
        if (a.key === 'checked' || a.key === 'unchecked') {
          const c = await el.isChecked().catch(() => null);
          if (c !== (a.key === 'checked')) return `expected ${subject} ${a.key}, got ${c === null ? 'not checkable' : c ? 'checked' : 'unchecked'}`;
        } else if (a.key === 'enabled' || a.key === 'disabled') {
          const dis = await el.isDisabled().catch(() => false);
          if (dis !== (a.key === 'disabled')) return `expected ${subject} ${a.key}, got ${dis ? 'disabled' : 'enabled'}`;
        } else {
          // value: form value if it has one, else text; text: visible text content.
          const got = a.key === 'value'
            ? await el.inputValue({ timeout: 200 }).catch(async () => ((await el.textContent()) ?? '').trim())
            : ((await el.innerText().catch(() => el.textContent())) ?? '').trim();
          if (!matches(a, got)) return `expected ${subject} ${a.key}${a.op}${JSON.stringify(a.want)}, got ${show(got)}`;
        }
      }
    }
  }
  return null;
}

/** Poll until every assertion holds (or timeout). Returns null on success, else what was last seen. */
export async function expectOn(page: Page, subject: string, tokens: string[], o: { timeout?: number; editor?: EditorAdapter } = {}): Promise<string | null> {
  const as = parseAssertions(tokens);
  let d: Desc | null = null;
  if (subject !== 'url' && subject !== 'editor') {
    d = parseTarget(subject);
    if (!d) throw new Error(`bad target ${JSON.stringify(subject)}; use role "name", tid=..., url or editor`);
  } else if (subject === 'editor' && !o.editor) throw new Error('expect editor needs an editor adapter');
  const until = Date.now() + (o.timeout ?? 2000);
  let last: string | null = null;
  for (;;) {
    last = await once(page, subject, d, as, o.editor);
    if (!last || Date.now() > until) return last;
    await page.waitForTimeout(50);
  }
}
