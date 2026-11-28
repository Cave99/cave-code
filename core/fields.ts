// Persisted-field reader: the *user-visible state* of a control, not its raw
// `.value`. A checkbox's value is "on" whether ticked or not; what must survive
// save + reload is whether it is checked. Same for radios, switches, selects
// and custom ARIA widgets.
import type { Locator, Page } from 'playwright';
import { locate, parseTarget } from './inspect.ts';

export type FieldState = string | { checked?: boolean | 'mixed'; pressed?: boolean | 'mixed'; selected?: boolean; expanded?: boolean; value?: string; options?: string[] } | null;

/** Read one target's state; null when it is not on the page. */
export async function readField(page: Page, target: string): Promise<FieldState> {
  const d = parseTarget(target);
  if (!d) throw new Error(`bad persist target ${JSON.stringify(target)}`);
  const loc: Locator = locate(page, d);
  if (!(await loc.count().catch(() => 0))) return null;
  return loc.evaluate((el: Element) => {
    const aria = (n: string) => { const v = el.getAttribute(n); return v === null ? undefined : v === 'mixed' ? 'mixed' : v === 'true'; };
    if (el instanceof HTMLInputElement) {
      if (el.type === 'checkbox' || el.type === 'radio') return { checked: el.indeterminate ? 'mixed' : el.checked };
      return el.value;
    }
    if (el instanceof HTMLSelectElement) return { options: [...el.selectedOptions].map((o) => o.label || o.value) };
    if (el instanceof HTMLTextAreaElement) return el.value;
    // Custom widgets: role=checkbox/switch/radio/option/tab/button with ARIA state.
    const st: Record<string, unknown> = {};
    for (const [k, n] of [['checked', 'aria-checked'], ['pressed', 'aria-pressed'], ['selected', 'aria-selected'], ['expanded', 'aria-expanded']] as const) {
      const v = aria(n);
      if (v !== undefined) st[k] = v;
    }
    const text = ((el as HTMLElement).innerText ?? el.textContent ?? '').trim();
    if (Object.keys(st).length) return { ...st, value: text };
    return text;
  }).catch(() => null) as Promise<FieldState>;
}

export async function readFields(page: Page, targets: string[]): Promise<Record<string, FieldState>> {
  const out: Record<string, FieldState> = {};
  for (const t of targets) out[t] = await readField(page, t);
  return out;
}
