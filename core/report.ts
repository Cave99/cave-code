// CI reporters: JUnit XML (every CI system renders it) and GitHub Actions annotations.
import fs from 'node:fs';
import path from 'node:path';

export interface Case { name: string; classname: string; ms: number; failure?: { message: string; body: string }; skipped?: string; flaky?: boolean }

const esc = (s: string) => s.replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c]!).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '');

export function junit(suite: string, cases: Case[]): string {
  const fails = cases.filter((c) => c.failure).length;
  const skips = cases.filter((c) => c.skipped).length;
  const secs = (ms: number) => (ms / 1000).toFixed(3);
  const body = cases.map((c) => {
    const open = `  <testcase name="${esc(c.name)}" classname="${esc(c.classname)}" time="${secs(c.ms)}"`;
    if (c.failure) return `${open}>\n    <failure message="${esc(c.failure.message)}" type="${c.flaky ? 'flaky' : 'failure'}">${esc(c.failure.body)}</failure>\n  </testcase>`;
    if (c.skipped) return `${open}>\n    <skipped message="${esc(c.skipped)}"/>\n  </testcase>`;
    return `${open}/>`;
  }).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<testsuite name="${esc(suite)}" tests="${cases.length}" failures="${fails}" skipped="${skips}" time="${secs(cases.reduce((a, c) => a + c.ms, 0))}">\n${body}\n</testsuite>\n`;
}

export function writeJunit(file: string, suite: string, cases: Case[]) {
  fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  fs.writeFileSync(file, junit(suite, cases));
}

/** `::error title=...::message` (newlines encoded), for GitHub's PR checks UI. */
export function annotation(level: 'error' | 'warning' | 'notice', title: string, message: string, file?: string): string {
  const enc = (s: string) => s.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
  const props = [`title=${enc(title).replace(/,/g, '%2C').replace(/:/g, '%3A')}`, ...(file ? [`file=${file}`] : [])].join(',');
  return `::${level} ${props}::${enc(message)}`;
}

export const inGitHubActions = () => process.env.GITHUB_ACTIONS === 'true';
