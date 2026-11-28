// Cheap visual/CSS sanity checks in one page.evaluate (no screenshots, no
// multimodal tokens): horizontal overflow, zero-size or occluded controls,
// broken images, clipped labels, and WCAG text contrast. DOM queries here
// only *read* layout; nothing is targeted or clicked by selector.
import type { Page } from 'playwright';
import type { LayoutOptions } from './types.ts';

export async function layoutIssues(page: Page, o: LayoutOptions, overlayOpen: boolean): Promise<string[]> {
  if (!o.checks.length) return [];
  const raw = await page.evaluate(({ checks, minContrast, overlayOpen }) => {
    const on = new Set(checks);
    const out: string[] = [];
    const de = document.documentElement;
    const vw = de.clientWidth;
    const vh = window.innerHeight;

    // Walk light DOM + open shadow roots.
    const all: Element[] = [];
    const walk = (root: Document | ShadowRoot) => {
      for (const el of root.querySelectorAll('*')) {
        all.push(el);
        if (el.shadowRoot) walk(el.shadowRoot);
      }
    };
    walk(document);

    const visible = (el: Element) =>
      (el as HTMLElement).checkVisibility?.({ visibilityProperty: true, opacityProperty: true } as CheckVisibilityOptions) ?? true;
    const implicitRole = (el: Element) => {
      const r = el.getAttribute('role');
      if (r) return r;
      const t = el.tagName.toLowerCase();
      if (t === 'a' && el.hasAttribute('href')) return 'link';
      if (t === 'button') return 'button';
      if (t === 'select') return 'combobox';
      if (t === 'textarea') return 'textbox';
      if (t === 'input') {
        const ty = (el as HTMLInputElement).type;
        return ty === 'checkbox' ? 'checkbox' : ty === 'radio' ? 'radio' : ty === 'hidden' ? '' : ty === 'submit' || ty === 'button' ? 'button' : 'textbox';
      }
      if ((el as HTMLElement).isContentEditable && el.parentElement && !(el.parentElement as HTMLElement).isContentEditable) return 'textbox';
      return '';
    };
    const INTERACTIVE = new Set(['button', 'link', 'textbox', 'searchbox', 'checkbox', 'radio', 'combobox', 'option', 'menuitem', 'tab', 'switch', 'slider']);
    const label = (el: Element) => {
      const name = (el.getAttribute('aria-label') || (el as HTMLInputElement).labels?.[0]?.textContent || el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 40);
      return `${implicitRole(el) || el.tagName.toLowerCase()}${name ? ` "${name}"` : ''}`;
    };
    const deepHit = (x: number, y: number) => {
      let hit: Element | null = document.elementFromPoint(x, y);
      while (hit?.shadowRoot) {
        const inner = hit.shadowRoot.elementFromPoint(x, y);
        if (!inner || inner === hit) break;
        hit = inner;
      }
      return hit;
    };
    const containsDeep = (a: Element, b: Element) => {
      for (let n: Node | null = b; n; n = (n as Element).parentNode || (n as ShadowRoot).host || null) if (n === a) return true;
      return false;
    };

    if (on.has('overflow') && de.scrollWidth > vw + 1) {
      // Name the cause, not a symptom: the element that sticks out of its own parent
      // furthest (stretched ancestors only share the page's width).
      let culprit: Element | undefined;
      let worst = 1;
      for (const el of all) {
        if (!visible(el)) continue;
        const r = el.getBoundingClientRect();
        if (r.right <= vw + 1) continue;
        const parent = el.parentElement;
        const pr = parent ? parent.getBoundingClientRect().right : vw;
        const pOverflow = parent ? getComputedStyle(parent).overflowX : 'visible';
        if (pOverflow !== 'visible' && pOverflow !== 'clip') continue; // contained by a scroller
        if (r.right - pr > worst) { worst = r.right - pr; culprit = el; }
      }
      out.push(`overflow: page is ${de.scrollWidth}px wide in a ${vw}px viewport${culprit ? ` (e.g. ${label(culprit)})` : ''}`);
    }

    for (const el of all) {
      const role = implicitRole(el);
      if (!INTERACTIVE.has(role) || !visible(el) || el.closest('[aria-hidden=true]')) continue;
      const r = el.getBoundingClientRect();
      if (on.has('zero-size') && (r.width < 1 || r.height < 1)) {
        out.push(`zero-size: ${label(el)} is ${Math.round(r.width)}x${Math.round(r.height)} but visible to assistive tech`);
        continue;
      }
      if (on.has('occluded') && !overlayOpen) {
        const cx = r.left + r.width / 2;
        const cy = r.top + r.height / 2;
        if (cx >= 0 && cy >= 0 && cx < vw && cy < vh) {
          const hit = deepHit(cx, cy);
          if (hit && !containsDeep(el, hit) && !containsDeep(hit, el)) out.push(`occluded: ${label(el)} is covered by ${label(hit)}`);
        }
      }
      if (on.has('clipped-label') && (role === 'button' || role === 'link' || role === 'tab' || role === 'option') && el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0) {
        const ov = getComputedStyle(el).overflowX;
        if (ov !== 'visible') out.push(`clipped-label: ${label(el)} text is cut off (${el.scrollWidth}px in ${el.clientWidth}px)`);
      }
    }

    if (on.has('broken-image')) {
      for (const el of all) {
        if (el instanceof HTMLImageElement && el.getAttribute('src') && el.complete && el.naturalWidth === 0 && visible(el)) out.push(`broken-image: ${el.getAttribute('alt') || el.src}`);
      }
    }

    if (on.has('contrast')) {
      const parse = (c: string) => { const m = c.match(/[\d.]+/g)?.map(Number) ?? [0, 0, 0, 0]; return [m[0], m[1], m[2], m[3] ?? 1]; };
      const lum = ([r, g, b]: number[]) => {
        const f = (v: number) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
        return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
      };
      const bgOf = (el: Element): number[] | null => {
        for (let n: Element | null = el; n; n = n.parentElement || ((n.getRootNode() as ShadowRoot).host ?? null)) {
          const cs = getComputedStyle(n);
          if (cs.backgroundImage !== 'none') return null; // can't judge text over images/gradients
          const c = parse(cs.backgroundColor);
          if (c[3] >= 0.99) return c;
        }
        return [255, 255, 255, 1];
      };
      const hex = (c: number[]) => '#' + c.slice(0, 3).map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
      const seen = new Set<string>();
      let n = 0;
      for (const el of all) {
        if (n++ > 3000) break;
        const own = [...el.childNodes].some((c) => c.nodeType === 3 && c.textContent!.trim());
        if (!own || !visible(el) || el.closest(':disabled,[aria-disabled=true],[aria-hidden=true]')) continue;
        const r = el.getBoundingClientRect();
        if (r.width < 1 || r.height < 1) continue;
        const cs = getComputedStyle(el);
        const bg = bgOf(el);
        if (!bg) continue;
        const fg = parse(cs.color);
        const a = fg[3];
        const fgb = [0, 1, 2].map((i) => fg[i] * a + bg[i] * (1 - a));
        const [l1, l2] = [lum(fgb), lum(bg)].sort((x, y) => y - x);
        const ratio = (l1 + 0.05) / (l2 + 0.05);
        const size = parseFloat(cs.fontSize);
        const large = size >= 24 || (size >= 18.66 && Number(cs.fontWeight) >= 700);
        const need = large ? Math.min(3, minContrast) : minContrast;
        if (ratio + 0.005 < need) {
          const key = `${hex(fgb)}/${hex(bg)}`;
          if (seen.has(key)) continue;
          seen.add(key);
          out.push(`contrast: ${ratio.toFixed(2)}:1 < ${need} for ${label(el)} (${hex(fgb)} on ${hex(bg)})`);
        }
      }
    }
    return out;
  }, { checks: o.checks, minContrast: o.minContrast, overlayOpen });
  const allow = o.allow.map((a) => new RegExp(a));
  return group([...new Set(raw)].filter((m) => !allow.some((re) => re.test(m)))).slice(0, 12);
}

/** One line per occluder instead of one per covered control: same signal, a fraction of the tokens. */
function group(issues: string[]): string[] {
  const by = new Map<string, string[]>();
  const rest: string[] = [];
  for (const m of issues) {
    const x = /^occluded: (.*) is covered by (.*)$/.exec(m);
    if (!x) { rest.push(m); continue; }
    if (!by.has(x[2])) by.set(x[2], []);
    by.get(x[2])!.push(x[1]);
  }
  const grouped = [...by].map(([cover, els]) =>
    els.length === 1 ? `occluded: ${els[0]} is covered by ${cover}` : `occluded: ${els.length} controls covered by ${cover} (${els.slice(0, 3).join(', ')}${els.length > 3 ? `, +${els.length - 3}` : ''})`);
  return [...grouped, ...rest];
}
