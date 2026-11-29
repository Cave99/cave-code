// State-level oracles and observations, evaluated on the live page after every step:
// - state invariants (business rules wherever they apply: "review total = subtotal - discount")
// - milestones (named states the coverage report tracks and the guided fuzzer steers toward)
// - coverage features (route, UI signature) that tell the corpus a sequence found something new
import crypto from 'node:crypto';
import type { Page } from 'playwright';
import type { InvariantHelpers, Milestone, StateInvariant } from './types.ts';
import { locate, locateAll, parseTarget, type Item } from './inspect.ts';
import { expectOn } from './expect.ts';
import { tokenize } from './shell.ts';

const desc = (t: string) => {
  const d = parseTarget(t);
  if (!d) throw new Error(`bad target ${JSON.stringify(t)}; use role "name" or tid=...`);
  return d;
};

/** "$1,234.50" -> 1234.5; "−3 items" -> -3; null if no number. */
export function parseNum(s: string | null): number | null {
  if (s === null) return null;
  const m = /([-\u2212]?)\s*[^\d\s\-\u2212]{0,3}\s*(\d[\d,]*(?:\.\d+)?|\.\d+)/.exec(s);
  if (!m) return null;
  const n = Number(m[2].replace(/[,\s]/g, ''));
  return Number.isFinite(n) ? (m[1] ? -n : n) : null;
}

export function helpers(page: Page): InvariantHelpers {
  // Closures, not methods: `assert: async ({ num }) => ...` destructures them.
  const el = (t: string) => locate(page, desc(t));
  const text = async (t: string) => { const l = el(t); return (await l.count()) ? ((await l.innerText({ timeout: 300 }).catch(() => l.textContent({ timeout: 300 }))) ?? '').trim() : null; };
  return {
    page,
    url: page.url(),
    text,
    async value(t) { const l = el(t); return (await l.count()) ? await l.inputValue({ timeout: 300 }).catch(async () => ((await l.textContent({ timeout: 300 })) ?? '').trim()) : null; },
    num: async (t) => parseNum(await text(t)),
    visible: (t) => el(t).isVisible().catch(() => false),
    count: (t) => locateAll(page, desc(t)).filter({ visible: true }).count().catch(() => 0),
  };
}

const pathOf = (url: string) => { try { return new URL(url).pathname; } catch { return url; } };

/** Does a when/route condition hold on the page right now? */
export async function applies(page: Page, when?: string, route?: string): Promise<boolean> {
  if (route && !new RegExp(route).test(pathOf(page.url()))) return false;
  if (when) return (await locateAll(page, desc(when)).filter({ visible: true }).count().catch(() => 0)) > 0;
  return true;
}

async function evalOnce(page: Page, inv: StateInvariant, timeout: number): Promise<string | null> {
  for (const line of inv.expect ?? []) {
    const [subject, ...as] = tokenize(line);
    const f = await expectOn(page, subject, as, { timeout });
    if (f) return f;
  }
  if (inv.assert) {
    const r = await inv.assert(helpers(page));
    if (r === false) return 'assertion returned false';
    if (typeof r === 'string') return r;
  }
  return null;
}

/**
 * Evaluate every applicable invariant. A failing `assert` is retried until timeoutMs (renders
 * can lag a frame behind the quiesced step); `expect` lines poll on their own.
 */
export async function checkInvariants(page: Page, invs: Record<string, StateInvariant>): Promise<{ evaluated: string[]; failure: { name: string; message: string } | null }> {
  const evaluated: string[] = [];
  for (const [name, inv] of Object.entries(invs)) {
    if (!(await applies(page, inv.when, inv.route))) continue;
    evaluated.push(name);
    const timeout = inv.timeoutMs ?? 500;
    const until = Date.now() + timeout;
    let msg: string | null;
    for (;;) {
      msg = await evalOnce(page, inv, timeout).catch((e) => `threw: ${(e as Error).message.split('\n')[0]}`);
      if (!msg || Date.now() > until || inv.expect?.length) break;
      await page.waitForTimeout(50);
    }
    // Still applies? A rule for a page the app just left is not violated.
    if (msg && (await applies(page, inv.when, inv.route))) return { evaluated, failure: { name, message: msg } };
  }
  return { evaluated, failure: null };
}

export const milestoneSpec = (m: Milestone) => (typeof m === 'string' ? { when: m } : m);

export async function reachedMilestones(page: Page, ms: Record<string, Milestone>): Promise<string[]> {
  const out: string[] = [];
  for (const [name, m] of Object.entries(ms)) {
    const s = milestoneSpec(m);
    if (await applies(page, s.when, s.route)) out.push(name);
  }
  return out;
}

/** /doc/n3fa2c1 -> /doc/:id ; /orders/42/items -> /orders/:id/items ; /checkout/review stays. */
export function normalizeRoute(url: string): string {
  return pathOf(url).split('/').map((seg) => (/^\d+$/.test(seg) || /^[0-9a-f-]{8,}$/i.test(seg) || (seg.length >= 5 && /\d/.test(seg) && /[a-z]/i.test(seg)) ? ':id' : seg)).join('/') || '/';
}

/** Control roles whose names are UI vocabulary, not user content (links/cells often carry typed text). */
const SIG_NAMED = new Set(['button', 'tab', 'menuitem', 'menuitemcheckbox', 'menuitemradio', 'checkbox', 'radio', 'switch', 'combobox', 'dialog', 'alertdialog']);

/**
 * Coverage features of the current page: its route, and a coarse UI signature (which controls
 * and containers exist, ignoring user-typed text), so "a dialog opened" or "the coupon field
 * appeared" counts as new but typing another word does not.
 */
export function features(url: string, items: Item[]): string[] {
  const r = normalizeRoute(url);
  const parts = new Set<string>();
  for (const i of items) {
    if (i.inEditor) continue;
    parts.add(SIG_NAMED.has(i.role) ? `${i.role} ${i.name}` : i.role);
    if (i.container) parts.add(`[${i.container.replace(/ ".*"$/, (m) => (/^(dialog|alertdialog|menu|listbox|toolbar|tablist|navigation|form)/.test(i.container!) ? m : ''))}]`);
  }
  const sig = crypto.createHash('sha1').update([...parts].sort().join('\n')).digest('hex').slice(0, 10);
  return [`route:${r}`, `ui:${r}#${sig}`];
}
