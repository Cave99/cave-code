// EditorAdapter for Tiptap / ProseMirror. Reads through a dev-only
// window handle (default `__EDITOR__` = the Tiptap Editor instance).
import type { Page } from 'playwright';
import type { EditorAdapter, JSONValue } from '../../core/types.ts';

type J = { [k: string]: any };

export interface TiptapOptions {
  handle?: string;
  /** Attribute keys stripped by normalize() (ids, timestamps, collab metadata). */
  stripAttrs?: string[];
}

export function tiptap(o: TiptapOptions = {}): EditorAdapter {
  const handle = o.handle ?? '__EDITOR__';
  const strip = new Set(o.stripAttrs ?? ['id', 'uid', 'blockId', 'createdAt', 'updatedAt', 'timestamp']);
  return {
    name: 'tiptap',
    async ready(page: Page) {
      await page.waitForFunction((h) => { const e = (window as any)[h]; return !!e && !e.isDestroyed; }, handle, { timeout: 10000 });
    },
    async getState(page) {
      return page.evaluate((h) => (window as any)[h].getJSON(), handle);
    },
    async load(page, fixture) {
      const f = fixture as J;
      const doc = f?.type === 'doc' ? f : f?.content?.type === 'doc' ? f.content : null;
      if (!doc) throw new Error('fixture must be a ProseMirror doc JSON or {content: doc}');
      await page.evaluate(({ h, doc }) => (window as any)[h].commands.setContent(doc, { emitUpdate: true }), { h: handle, doc });
    },
    async validate(page) {
      const { errors, json } = await page.evaluate((h) => {
        const ed = (window as any)[h];
        const errors: string[] = [];
        if (!ed) return { errors: ['editor handle missing'], json: null };
        try { ed.state.doc.check(); } catch (e: any) { errors.push(`schema: ${e.message}`); }
        let json = null;
        try { json = ed.getJSON(); ed.schema.nodeFromJSON(json).check(); } catch (e: any) { errors.push(`json round-trip: ${e.message}`); }
        const { from, to } = ed.state.selection;
        if (to > ed.state.doc.content.size || from < 0) errors.push(`selection out of bounds ${from}-${to}`);
        return { errors, json };
      }, handle);
      if (json) errors.push(...tableProblems(json));
      return { ok: errors.length === 0, errors };
    },
    normalize: (s) => normalize(s as J, strip) as JSONValue,
  };
}

function normalize(n: J, strip: Set<string>): J {
  if (Array.isArray(n)) return n.map((x) => normalize(x, strip));
  if (!n || typeof n !== 'object') return n;
  const out: J = {};
  for (const k of Object.keys(n).sort()) {
    let v = n[k];
    if (k === 'attrs') {
      const a: J = {};
      for (const ak of Object.keys(v).sort()) if (!strip.has(ak)) a[ak] = v[ak];
      if (!Object.keys(a).length) continue;
      v = a;
    } else if (k === 'marks') {
      v = v.map((m: J) => normalize(m, strip)).sort((x: J, y: J) => JSON.stringify(x).localeCompare(JSON.stringify(y)));
      if (!v.length) continue;
    } else if (k === 'content') {
      v = mergeText(v.map((c: J) => normalize(c, strip)));
      if (!v.length) continue;
    } else v = normalize(v, strip);
    out[k] = v;
  }
  return out;
}

function mergeText(xs: J[]): J[] {
  const out: J[] = [];
  for (const x of xs) {
    if (x.type === 'text' && !x.text) continue;
    const prev = out[out.length - 1];
    if (prev && prev.type === 'text' && x.type === 'text' && JSON.stringify(prev.marks ?? []) === JSON.stringify(x.marks ?? [])) prev.text += x.text;
    else out.push({ ...x });
  }
  return out;
}

/** ProseMirror-tables style rectangularity check on doc JSON. */
export function tableProblems(doc: J): string[] {
  const out: string[] = [];
  let t = 0;
  const walk = (n: J) => {
    if (n.type === 'table') check(n, t++);
    (n.content ?? []).forEach(walk);
  };
  const check = (table: J, ti: number) => {
    const rows: J[] = table.content ?? [];
    const grid: boolean[][] = rows.map(() => []);
    rows.forEach((row, r) => {
      let c = 0;
      for (const cell of row.content ?? []) {
        const cs = cell.attrs?.colspan ?? 1;
        const rs = cell.attrs?.rowspan ?? 1;
        const cw = cell.attrs?.colwidth;
        if (cw && cw.length !== cs) out.push(`table ${ti} row ${r}: colwidth length ${cw.length} != colspan ${cs}`);
        while (grid[r][c]) c++;
        for (let dr = 0; dr < rs; dr++) for (let dc = 0; dc < cs; dc++) {
          if (!grid[r + dr]) { out.push(`table ${ti} row ${r}: rowspan ${rs} overflows table`); continue; }
          if (grid[r + dr][c + dc]) out.push(`table ${ti}: overlapping cells at ${r + dr},${c + dc}`);
          grid[r + dr][c + dc] = true;
        }
        c += cs;
      }
    });
    const widths = grid.map((g) => g.length);
    const w = Math.max(...widths, 0);
    widths.forEach((x, r) => { if (x !== w || grid[r].includes(undefined as never)) out.push(`table ${ti} row ${r}: width ${x} (holes or short row), expected ${w}`); });
    if (!rows.length) out.push(`table ${ti}: no rows`);
  };
  walk(doc);
  return out;
}
