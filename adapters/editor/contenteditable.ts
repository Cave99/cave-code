// EditorAdapter for ANY contenteditable editor (Lexical, Slate, Quill, Draft, CKEditor, a plain
// <div contenteditable>), with no handle exposed by the app: state is read from the DOM and
// normalized to a small tree (tags + text, presentation attributes dropped), which is enough
// for the round-trip (save + reload), undo-all/redo-all and `expect editor` oracles.
// validate() checks structure the DOM itself can show is wrong: a missing or duplicated
// editor root, nested blocks inside inline elements, empty list containers.
import type { Page } from 'playwright';
import type { EditorAdapter, JSONValue } from '../../core/types.ts';
import { locate, parseTarget } from '../../core/inspect.ts';

export interface ContentEditableOptions {
  /** The editor, as a target: e.g. 'textbox "Note body"' (role=textbox + accessible name). */
  target: string;
  /** Attributes kept in the state (others are presentation/ids). Default: href, src, alt, checked, colspan, rowspan. */
  keepAttrs?: string[];
  /** Tags whose contents are not document state (e.g. editor UI injected into the root). */
  ignore?: string[];
}

type Node = { t: string; a?: Record<string, string>; c?: Node[] } | string;

export function contentEditable(o: ContentEditableOptions): EditorAdapter {
  const d = parseTarget(o.target);
  if (!d) throw new Error(`contentEditable: bad target ${o.target}`);
  const keep = o.keepAttrs ?? ['href', 'src', 'alt', 'checked', 'colspan', 'rowspan', 'data-checked'];
  const ignore = (o.ignore ?? []).map((t) => t.toUpperCase());
  const root = (page: Page) => locate(page, d);
  return {
    name: 'contenteditable',
    async ready(page) {
      await root(page).waitFor({ state: 'visible', timeout: 10000 });
    },
    async getState(page) {
      return root(page).evaluate((el, { keep, ignore }) => {
        const walk = (n: globalThis.Node): unknown => {
          if (n.nodeType === 3) return (n as Text).data;
          if (n.nodeType !== 1) return null;
          const e = n as HTMLElement;
          if (ignore.includes(e.tagName) || e.getAttribute('contenteditable') === 'false' && e.getAttribute('data-fz-state') !== 'true') return null;
          const a: Record<string, string> = {};
          for (const k of keep) { const v = e.getAttribute(k); if (v !== null) a[k] = v; }
          if (e instanceof HTMLInputElement && e.type === 'checkbox') a.checked = String(e.checked);
          const c = [...e.childNodes].map(walk).filter((x) => x !== null && x !== '');
          return { t: e.tagName.toLowerCase(), ...(Object.keys(a).length ? { a } : {}), ...(c.length ? { c } : {}) };
        };
        return [...el.childNodes].map(walk).filter((x) => x !== null && x !== '');
      }, { keep, ignore }) as Promise<JSONValue>;
    },
    async load(page, fixture) {
      const html = typeof fixture === 'string' ? fixture : (fixture as { html?: string })?.html;
      if (typeof html !== 'string') throw new Error('contenteditable fixture must be an HTML string or { html }');
      await root(page).evaluate((el, h) => { el.innerHTML = h; el.dispatchEvent(new InputEvent('input', { bubbles: true })); }, html);
    },
    async validate(page) {
      const errors: string[] = [];
      const n = await root(page).count();
      if (n === 0) return { ok: false, errors: ['editor root not found'] };
      const found = await root(page).evaluate((el) => {
        const errs: string[] = [];
        const INLINE = new Set(['A', 'B', 'I', 'EM', 'STRONG', 'SPAN', 'CODE', 'U', 'S', 'SUB', 'SUP', 'MARK']);
        const BLOCK = new Set(['P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'UL', 'OL', 'LI', 'TABLE', 'BLOCKQUOTE', 'PRE']);
        for (const e of el.querySelectorAll('*')) {
          if (INLINE.has(e.tagName) && [...e.children].some((c) => BLOCK.has(c.tagName))) errs.push(`<${e.tagName.toLowerCase()}> contains block <${[...e.children].find((c) => BLOCK.has(c.tagName))!.tagName.toLowerCase()}>`);
          if ((e.tagName === 'UL' || e.tagName === 'OL') && !e.querySelector('li')) errs.push(`empty <${e.tagName.toLowerCase()}>`);
          if (e.tagName === 'LI' && e.parentElement && !['UL', 'OL'].includes(e.parentElement.tagName)) errs.push('<li> outside a list');
        }
        if (el.querySelector('[contenteditable="true"] [contenteditable="true"]')) errs.push('nested contenteditable roots');
        return errs;
      });
      errors.push(...found);
      return { ok: errors.length === 0, errors };
    },
    normalize: (s) => merge(s as Node[]) as unknown as JSONValue,
  };
}

/** Adjacent text nodes merge and whitespace runs collapse, so DOM churn without content change is equal. */
function merge(ns: Node[]): Node[] {
  const out: Node[] = [];
  for (const n of ns ?? []) {
    if (typeof n === 'string') {
      const t = n.replace(/[\s ]+/g, ' ');
      if (typeof out[out.length - 1] === 'string') out[out.length - 1] += t; else out.push(t);
    } else out.push({ ...n, ...(n.c ? { c: merge(n.c) } : {}) });
  }
  return out;
}
