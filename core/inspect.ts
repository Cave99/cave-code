// `inspect`: compact interactive-element list built on Playwright's AI ARIA
// snapshot (traverses iframes + open shadow roots). No CSS/XPath anywhere:
// every element maps to role+name(+nth) or data-testid.
import type { Page, Locator, Frame } from 'playwright';

export interface Desc { role: string; name: string; nth: number; tid?: string; tidNth?: number; frame?: number }

export interface Node {
  ref: string;
  role: string;
  name: string;
  depth: number;
  flags: string[];
  text?: string;
  /** Nearest container (dialog/listbox/toolbar/...) as `role "name"`. */
  container?: string;
  /** Inside a multi-line editor textbox. */
  inEditor: boolean;
}

export interface Item extends Node { desc: Desc; target: string; reachable: boolean }

export const INTERACTIVE = new Set([
  'button', 'link', 'textbox', 'searchbox', 'checkbox', 'radio', 'combobox', 'option', 'menuitem',
  'menuitemcheckbox', 'menuitemradio', 'tab', 'switch', 'slider', 'spinbutton', 'treeitem',
]);
const CONTAINERS = new Set(['dialog', 'alertdialog', 'listbox', 'menu', 'menubar', 'toolbar', 'navigation', 'form', 'table', 'tablist', 'tooltip', 'textbox']);

const LINE = /^(\s*)- ([a-z]+)(?: "((?:[^"\\]|\\.)*)")?((?: \[[^\]]+\])*)(?::(?: (.*))?)?$/;

export function parseSnapshot(yaml: string): Node[] {
  const out: Node[] = [];
  const stack: { depth: number; label: string; editor: boolean }[] = [];
  for (const line of yaml.split('\n')) {
    const m = LINE.exec(line);
    if (!m) continue;
    const [, ind, role, rawName, attrStr, text] = m;
    if (role === 'text') continue;
    const depth = ind.length / 2;
    while (stack.length && stack[stack.length - 1].depth >= depth) stack.pop();
    const attrs = [...(attrStr || '').matchAll(/\[([^\]]+)\]/g)].map((a) => a[1]);
    const ref = attrs.find((a) => a.startsWith('ref='))?.slice(4);
    const name = rawName ? JSON.parse(`"${rawName}"`) : '';
    const flags = attrs.filter((a) => !a.startsWith('ref=') && !a.startsWith('cursor='));
    if (attrs.includes('cursor=pointer')) flags.push('clickable');
    const parent = stack[stack.length - 1];
    if (ref) {
      out.push({ ref, role, name, depth, flags, text: text?.replace(/^"|"$/g, ''), container: parent?.label, inEditor: stack.some((s) => s.editor) });
    }
    if (CONTAINERS.has(role)) {
      // A textbox with children is a rich-text editor (contenteditable).
      stack.push({ depth, label: `${role}${name ? ` ${JSON.stringify(name)}` : ''}`, editor: role === 'textbox' });
    }
  }
  return out;
}

/** Non-interactive visible text (prices, totals, status lines, headings, cells). */
export interface TextLeaf { ctx: string; role: string; text: string; name?: string }

/** Live regions and value displays: what an app announces as a result (totals, status, alerts). */
export const LIVE = new Set(['status', 'alert', 'timer', 'log', 'meter', 'progressbar', 'marquee']);

/** Roles whose accessible name IS their visible text. */
const TEXTY = new Set(['heading', 'cell', 'gridcell', 'columnheader', 'rowheader', 'status', 'alert', 'paragraph', 'listitem', 'term', 'definition', 'note', 'caption', 'log', 'marquee', 'timer', 'strong', 'emphasis', 'mark', 'code', 'blockquote']);

export function textLeaves(yaml: string): TextLeaf[] {
  const out: TextLeaf[] = [];
  const stack: { depth: number; label: string; skip: boolean }[] = [];
  for (const line of yaml.split('\n')) {
    const m = LINE.exec(line);
    if (!m) continue;
    const [, ind, role, rawName, , text] = m;
    const depth = ind.length / 2;
    while (stack.length && stack[stack.length - 1].depth >= depth) stack.pop();
    const skip = stack.some((s) => s.skip);
    const name = rawName ? JSON.parse(`"${rawName}"`) : '';
    const ctx = [...stack].reverse().find((s) => s.label)?.label ?? '';
    if (!skip && !INTERACTIVE.has(role)) {
      // An empty live region announces nothing: don't report its label as its value.
      const t = (text?.replace(/^"|"$/g, '') ?? '').trim() || (TEXTY.has(role) && !LIVE.has(role) ? name : '');
      if (t && t.length <= 200) out.push({ ctx, role, text: t, ...(name && name !== t ? { name } : {}) });
    }
    // Editors and form controls carry user-typed text: keep it out (their values diff as items).
    stack.push({ depth, label: CONTAINERS.has(role) || role === 'region' || role === 'main' || role === 'article' ? `${role}${name ? ` ${JSON.stringify(name)}` : ''}` : '', skip: INTERACTIVE.has(role) });
  }
  return out;
}

/**
 * Text that changed between two states, paired by context ("Total $100.00" -> "Total $90.00"),
 * capped so a re-rendered list costs a few lines, not a page.
 */
export function diffTexts(before: TextLeaf[], after: TextLeaf[], cap = 8): string[] {
  const key = (t: TextLeaf) => `${t.ctx}|${t.role}`;
  const group = (ts: TextLeaf[]) => { const m = new Map<string, string[]>(); for (const t of ts) m.set(key(t), [...(m.get(key(t)) ?? []), t.text]); return m; };
  const b = group(before);
  const a = group(after);
  const lines: string[] = [];
  const changed: string[] = [];
  const added: string[] = [];
  const removed: string[] = [];
  const short = (s: string) => JSON.stringify(s.length > 60 ? s.slice(0, 57) + '...' : s);
  for (const k of new Set([...b.keys(), ...a.keys()])) {
    const bs = [...(b.get(k) ?? [])];
    const as = [...(a.get(k) ?? [])];
    for (const t of [...bs]) { const i = as.indexOf(t); if (i >= 0) { as.splice(i, 1); bs.splice(bs.indexOf(t), 1); } }
    const [ctx] = k.split('|');
    const where = ctx ? ` in ${ctx}` : '';
    // Pair a removed and an added text only when they are the same thing with a new value:
    // same shape once numbers are masked ("Total $100.00" -> "Total $90.00"), or the only
    // change in their context. Otherwise list them as gone/new rather than invent a pairing.
    const shape = (t: string) => t.replace(/\d+(?:[.,]\d+)*/g, '#');
    for (let i = 0; i < bs.length; i++) {
      const j = as.findIndex((x) => shape(x) === shape(bs[i]));
      if (j < 0) continue;
      changed.push(`~ text ${short(bs[i])} -> ${short(as[j])}${where}`);
      bs.splice(i--, 1);
      as.splice(j, 1);
    }
    if (bs.length === 1 && as.length === 1) { changed.push(`~ text ${short(bs[0])} -> ${short(as[0])}${where}`); continue; }
    for (const t of as) added.push(`+ text ${short(t)}${where}`);
    for (const t of bs) removed.push(`- text ${short(t)}${where}`);
  }
  lines.push(...changed, ...added, ...removed);
  return lines.length > cap ? [...lines.slice(0, cap), `(+${lines.length - cap} more text changes; inspect --values)`] : lines;
}

/** Live values for the compact view: `= status "Total" "$90.00"`, at most `cap` lines. */
export function formatLive(ts: TextLeaf[], cap = 10): string {
  const live = ts.filter((t) => LIVE.has(t.role));
  const lines = live.slice(0, cap).map((t) => `= ${t.role}${t.name ? ` ${JSON.stringify(t.name)}` : ''} ${JSON.stringify(t.text.length > 60 ? t.text.slice(0, 57) + '...' : t.text)}`);
  return lines.join('\n') + (live.length > cap ? `\n(+${live.length - cap} live values; inspect --values)` : '');
}

export function formatTexts(ts: TextLeaf[]): string {
  return ts.map((t) => `  · ${t.role === 'text' ? '' : `${t.role} `}${JSON.stringify(t.text.length > 80 ? t.text.slice(0, 77) + '...' : t.text)}`).join('\n');
}

export function formatTarget(d: Desc): string {
  const f = d.frame ? `f${d.frame}:` : '';
  if (d.tid) return `${f}tid=${d.tid}${d.tidNth ? `#${d.tidNth + 1}` : ''}`;
  return `${f}${d.role}${d.name ? ` ${JSON.stringify(d.name)}` : ''}${d.nth ? ` #${d.nth + 1}` : ''}`;
}

const TARGET = /^(?:f(\d+):)?(?:tid=([^#\s]+)(?:#(\d+))?|([a-z]+)(?: "((?:[^"\\]|\\.)*)")?(?: #(\d+))?)$/;

export function parseTarget(s: string): Desc | null {
  const m = TARGET.exec(s.trim());
  if (!m) return null;
  const [, frame, tid, tidNth, role, name, nth] = m;
  const fr = frame ? Number(frame) : undefined;
  if (tid) return { role: '', name: '', nth: 0, tid, tidNth: tidNth ? Number(tidNth) - 1 : 0, frame: fr };
  return { role, name: name ? JSON.parse(`"${name}"`) : '', nth: nth ? Number(nth) - 1 : 0, frame: fr };
}

/** Every element matching a target, ignoring its #n index. */
export function locateAll(page: Page, d: Desc): Locator {
  const root: Page | Frame = d.frame ? page.frames()[d.frame] : page;
  if (!root) throw new Error(`frame ${d.frame} not found`);
  if (d.tid) return root.getByTestId(d.tid);
  return d.name ? root.getByRole(d.role as never, { name: d.name, exact: true }) : root.getByRole(d.role as never);
}

export function locate(page: Page, d: Desc): Locator {
  // Nameless targets are counted among all elements of that role, matching snapshot order.
  return locateAll(page, d).nth(d.tid ? d.tidNth ?? 0 : d.nth);
}

/** Snapshot + resolve each node to a stable semantic descriptor. */
export async function inspect(page: Page, opts: { roles?: Set<string>; all?: boolean; testids?: boolean; texts?: TextLeaf[] } = {}): Promise<Item[]> {
  const yaml = await page.ariaSnapshot({ mode: 'ai' });
  const nodes = parseSnapshot(yaml);
  if (opts.texts) opts.texts.push(...textLeaves(yaml));
  // Map snapshot frame prefixes (f1, f2...) to page.frames() indices.
  const frameIdx = new Map<string, number>();
  for (const n of nodes) {
    const p = /^(f\d+)e/.exec(n.ref)?.[1];
    if (!p || frameIdx.has(p)) continue;
    const h = await page.locator(`aria-ref=${n.ref}`).elementHandle({ timeout: 500 }).catch(() => null);
    const fr = h ? await h.ownerFrame() : null;
    frameIdx.set(p, fr ? page.frames().indexOf(fr) : -1);
  }
  const roleCount = new Map<string, number>();
  const nameCount = new Map<string, number>();
  const items: Item[] = [];
  for (const n of nodes) {
    const frame = frameIdx.get(/^(f\d+)e/.exec(n.ref)?.[1] ?? '') || undefined;
    const rk = `${frame ?? 0}|${n.role}`;
    const nk = `${rk}|${n.name}`;
    const nth = n.name ? nameCount.get(nk) ?? 0 : roleCount.get(rk) ?? 0;
    roleCount.set(rk, (roleCount.get(rk) ?? 0) + 1);
    nameCount.set(nk, (nameCount.get(nk) ?? 0) + 1);
    const want = opts.all || INTERACTIVE.has(n.role) || opts.roles?.has(n.role) || n.flags.includes('clickable');
    if (!want) continue;
    const desc: Desc = { role: n.role, name: n.name, nth, frame };
    items.push({ ...n, desc, target: '', reachable: true });
  }
  if (opts.testids !== false) {
    await Promise.all(items.map(async (it) => {
      const tid = await page.locator(`aria-ref=${it.ref}`).getAttribute('data-testid', { timeout: 300 }).catch(() => null);
      if (tid) it.desc.tid = tid;
    }));
    const tidSeen = new Map<string, number>();
    for (const it of items) {
      if (!it.desc.tid) continue;
      const k = `${it.desc.frame ?? 0}|${it.desc.tid}`;
      it.desc.tidNth = tidSeen.get(k) ?? 0;
      tidSeen.set(k, it.desc.tidNth + 1);
    }
  }
  for (const it of items) {
    it.target = formatTarget(it.desc);
    // Generic clickable divs with no name or testid can only be hit positionally: flag them.
    it.reachable = !(it.flags.includes('clickable') && it.role === 'generic' && !it.name && !it.desc.tid);
  }
  return items;
}

function formatLine(it: Item): string {
  let s = `${it.ref} ${it.role}`;
  if (it.name) s += ` ${JSON.stringify(it.name.length > 60 ? it.name.slice(0, 57) + '...' : it.name)}`;
  if (it.text && (it.name ? it.role === 'textbox' || it.role === 'searchbox' || it.role === 'combobox' : true)) s += `${it.name ? ' =' : ' :'}${JSON.stringify(it.text.length > 40 ? it.text.slice(0, 37) + '...' : it.text)}`;
  if (it.desc.nth) s += ` #${it.desc.nth + 1}`;
  for (const f of it.flags) s += ` [${f}]`;
  if (it.desc.tid) s += ` tid=${it.desc.tid}`;
  if (it.desc.frame) s += ` @f${it.desc.frame}`;
  if (!it.reachable) s += ' ?unreachable';
  return s;
}

export function formatItems(items: Item[]): string {
  const lines: string[] = [];
  let lastC: string | undefined = '\0';
  for (const it of items) {
    if (it.container !== lastC) { if (it.container) lines.push(`[${it.container}]`); lastC = it.container; }
    lines.push(formatLine(it));
  }
  return lines.join('\n') || '(no interactive elements)';
}

/**
 * Token-cheap change report between two inspections: only elements that
 * appeared (+), disappeared (-) or changed state (~). Keyed by semantic
 * target, not ref, so re-snapshots don't show up as churn.
 */
/** Structured diff for --json: the same change-only payload as the text form. */
export function diffData(before: Item[], after: Item[]) {
  const key = (i: Item) => `${i.container ?? ''}|${i.target}`;
  const slim = (i: Item) => ({ ref: i.ref, role: i.role, name: i.name, target: i.target, flags: i.flags, ...(i.container ? { container: i.container } : {}), ...(i.desc.tid ? { tid: i.desc.tid } : {}) });
  const b = new Map(before.map((i) => [key(i), i]));
  const a = new Map(after.map((i) => [key(i), i]));
  const added = [...a].filter(([k]) => !b.has(k)).map(([, i]) => slim(i));
  const removed = [...b].filter(([k]) => !a.has(k)).map(([, i]) => ({ role: i.role, name: i.name, target: i.target }));
  const changed = [...a].filter(([k, i]) => b.has(k) && JSON.stringify([b.get(k)!.flags, b.get(k)!.text]) !== JSON.stringify([i.flags, i.text])).map(([, i]) => slim(i));
  return { added, removed, changed, unchanged: after.length - added.length - changed.length };
}

export function diffItems(before: Item[], after: Item[]): string {
  const key = (i: Item) => `${i.container ?? ''}|${i.target}`;
  const line = (i: Item) => formatLine(i).replace(/^\S+ /, '');
  const b = new Map(before.map((i) => [key(i), i]));
  const a = new Map(after.map((i) => [key(i), i]));
  const out: string[] = [];
  let lastC: string | undefined = '\0';
  const head = (c?: string) => { if (c !== lastC) { if (c) out.push(`[${c}]`); lastC = c; } };
  for (const [k, i] of b) if (!a.has(k)) { head(i.container); out.push(`- ${line(i)}`); }
  for (const [k, i] of a) {
    const prev = b.get(k);
    if (!prev) { head(i.container); out.push(`+ ${formatLine(i)}`); }
    else if (line(prev) !== line(i)) { head(i.container); out.push(`~ ${formatLine(i)}`); }
  }
  const same = after.length - out.filter((l) => l.startsWith('+') || l.startsWith('~')).length;
  return out.length ? `${out.join('\n')}\n(${same} unchanged)` : `(no change, ${after.length} elements)`;
}
