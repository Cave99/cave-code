// Minimal POSIX-ish tokenizer/quoter so action logs round-trip as CLI lines.
export function tokenize(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let has = false;
  let q: '"' | "'" | null = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q === "'") { if (c === "'") q = null; else cur += c; continue; }
    if (q === '"') {
      if (c === '"') q = null;
      else if (c === '\\' && (line[i + 1] === '"' || line[i + 1] === '\\')) cur += line[++i];
      else cur += c;
      continue;
    }
    if (c === "'" || c === '"') { q = c; has = true; continue; }
    if (c === '\\' && i + 1 < line.length) { cur += line[++i]; has = true; continue; }
    if (/\s/.test(c)) { if (has || cur) out.push(cur); cur = ''; has = false; continue; }
    cur += c;
  }
  if (q) throw new Error('unterminated quote in: ' + line);
  if (has || cur) out.push(cur);
  return out;
}

export function quote(s: string): string {
  if (s !== '' && /^[\w@%+=:,./#-]+$/.test(s)) return s;
  return "'" + s.replace(/'/g, `'\\''`) + "'";
}

export const toLine = (argv: string[]) => argv.map(quote).join(' ');

/** For terminal output only: long args are elided so a 20k-char paste costs ~20 tokens. Files keep full argv. */
export const displayLine = (argv: string[], max = 60) =>
  argv.map((a) => (a.length > max ? quote(a.slice(0, 24)) + `…(${a.length} chars)` : quote(a))).join(' ');
