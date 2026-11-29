// Detection benchmark: the reference shop with each planted defect switched on in turn (and a
// clean control), judged by (a) fz checks + fz fuzz with the shop's invariants, and (b) one
// conventional happy-path Playwright test. Writes bench/results.json and bench/RESULTS.md.
//
//   node bench/run.mjs [--runs 8] [--steps 30]
// Deterministic: fixed seeds, no corpus. Model tokens are 0 for both arms (no LLM in the loop);
// the observation-size table measures what an agent would read per page.
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOP = path.join(ROOT, 'examples', 'reference-shop');
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
const RUNS = Number(opt('runs', 8));
const STEPS = Number(opt('steps', 30));
const { BUGS } = await import(path.join(SHOP, 'server.mjs').replace(/server\.mjs$/, 'bugs.mjs'));
const EXPECT = { discount: ['state', 'outcome'], overflow: ['layout'], persist: ['round-trip', 'outcome'], multistep: ['state'], crash: ['no-errors'], escape: ['xss'] };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function withShop(bugs, port, f) {
  const p = spawn(process.execPath, [path.join(SHOP, 'server.mjs')], { env: { ...process.env, PORT: String(port), BUGS: bugs }, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) { try { await fetch(`http://localhost:${port}/login`); break; } catch { await sleep(100); } }
  try { return await f(`http://localhost:${port}`); } finally { p.kill(); }
}
const fz = (url, ...a) => {
  const t = Date.now();
  const r = spawnSync(process.execPath, [path.join(ROOT, 'bin', 'fz.js'), ...a, '--json'], { cwd: SHOP, env: { ...process.env, SHOP_URL: url }, encoding: 'utf8', maxBuffer: 1 << 26 });
  const line = r.stdout.trim().split('\n').filter((l) => l.startsWith('{')).pop();
  return { ...(line ? JSON.parse(line) : { ok: false, errors: [r.stderr.slice(0, 300)] }), secs: (Date.now() - t) / 1000 };
};

// Guided arm: build the corpus on the CLEAN build first (what a nightly run on main does before
// a regression lands), freeze it, and give every variant the same frozen copy.
const CORPUS_DIR = path.join(SHOP, '.fz', 'corpus');
fs.rmSync(CORPUS_DIR, { recursive: true, force: true });
const warm = await withShop('', 5189, async (url) => fz(url, 'fuzz', '--runs', '16', '--steps', String(STEPS), '--seed', '100', '--workers', '4'));
const frozen = Object.fromEntries((fs.existsSync(CORPUS_DIR) ? fs.readdirSync(CORPUS_DIR) : []).map((f) => [f, fs.readFileSync(path.join(CORPUS_DIR, f))]));
const restoreCorpus = () => { fs.rmSync(CORPUS_DIR, { recursive: true, force: true }); fs.mkdirSync(CORPUS_DIR, { recursive: true }); for (const [f, b] of Object.entries(frozen)) fs.writeFileSync(path.join(CORPUS_DIR, f), b); };
const corpusSize = Object.values(frozen).reduce((a, b) => a + JSON.parse(b).entries.length, 0);
console.log(`corpus warm-up on the clean build: ${warm.ok ? 'ok' : 'FAILED'}, ${corpusSize} prefixes, ${warm.secs.toFixed(0)}s`);

const rows = [];
for (const [i, bug] of ['clean', ...Object.keys(BUGS)].entries()) {
  const port = 5190 + i;
  const row = await withShop(bug === 'clean' ? '' : bug, port, async (url) => {
    fs.rmSync(path.join(SHOP, 'repro'), { recursive: true, force: true });
    const checks = fz(url, 'checks', '--viewport', 'all', '--no-shrink');
    const fuzz = fz(url, 'fuzz', '--runs', String(RUNS), '--steps', String(STEPS), '--seed', '1', '--no-corpus', '--workers', '4');
    restoreCorpus();
    const guided = fz(url, 'fuzz', '--runs', String(RUNS), '--steps', String(STEPS), '--seed', '1', '--workers', '4');
    restoreCorpus();
    const tb = Date.now();
    const base = spawnSync(process.execPath, [path.join(ROOT, 'bench', 'baseline.mjs')], { env: { ...process.env, SHOP_URL: url }, encoding: 'utf8' });
    const failedChecks = (checks.data ?? []).filter((c) => !c.ok);
    const f = fuzz.data?.failure;
    const g = guided.data?.failure;
    const fromChecks = failedChecks.map((c) => c.failure?.invariant ?? 'skipped-step');
    const found = [...fromChecks, ...(f ? [f.invariant] : [])];
    const foundGuided = [...fromChecks, ...(g ? [g.invariant] : [])];
    return {
      bug, description: BUGS[bug] ?? 'no planted defect (false-positive control)',
      checks: { ok: checks.ok, failed: failedChecks.map((c) => `${c.check}${c.viewport !== 'desktop' ? `@${c.viewport}` : ''}`), secs: checks.secs },
      fuzz: { ok: fuzz.ok, invariant: f?.invariant ?? null, message: f?.message?.slice(0, 160) ?? null, seed: fuzz.data?.seed ?? null, viewport: fuzz.data?.viewport ?? null, confirmed: fuzz.data?.confirmed ?? null, shrunk: fuzz.data?.shrunk?.length ?? null, secs: fuzz.secs },
      guided: { ok: guided.ok, invariant: g?.invariant ?? null, message: g?.message?.slice(0, 160) ?? null, seed: guided.data?.seed ?? null, viewport: guided.data?.viewport ?? null, confirmed: guided.data?.confirmed ?? null, secs: guided.secs },
      fzCaught: bug === 'clean' ? null : found.some((x) => EXPECT[bug].includes(x)),
      fzGuidedCaught: bug === 'clean' ? null : foundGuided.some((x) => EXPECT[bug].includes(x)),
      fzFalsePositive: bug === 'clean' ? foundGuided.length > 0 || found.length > 0 : false,
      baseline: { ok: base.status === 0, out: base.stdout.trim().split('\n').pop(), secs: (Date.now() - tb) / 1000 },
    };
  });
  rows.push(row);
  console.log(`${bug.padEnd(10)} fz ${row.bug === 'clean' ? (row.fzFalsePositive ? 'FALSE POSITIVE' : 'clean') : `${row.fzCaught ? 'caught' : 'missed'} / guided ${row.fzGuidedCaught ? 'caught' : 'missed'}`} (checks ${row.checks.failed.join(',') || 'ok'}; fuzz ${row.fuzz.invariant ?? 'ok'}; guided ${row.guided.invariant ?? 'ok'}) | baseline ${row.baseline.ok ? 'pass' : 'FAIL'}`);
}

// Observation size: what an agent reads per state (chars; tokens ~ chars/4, an approximation).
const obs = await withShop('', 5199, async (url) => {
  const { chromium } = await import('playwright');
  const { chromiumExecutable } = await import(path.join(ROOT, 'core', 'browser.ts'));
  const { inspect, formatItems, diffItems, diffTexts } = await import(path.join(ROOT, 'core', 'inspect.ts'));
  const b = await chromium.launch({ executablePath: (await chromiumExecutable()).path });
  const ctx = await b.newContext({ baseURL: url });
  await ctx.request.post('/api/test/login', { data: { tenant: 'obs' } });
  const page = await ctx.newPage();
  const out = [];
  const look = async (label, prev) => {
    const texts = [];
    const items = await inspect(page, { texts });
    const full = await page.ariaSnapshot({ mode: 'ai' });
    out.push({ state: label, ariaSnapshot: full.length, fzInspect: formatItems(items).length, fzDiff: prev ? (diffItems(prev.items, items) + diffTexts(prev.texts, texts).join('\n')).length : null });
    return { items, texts };
  };
  await page.goto('/products');
  let s = await look('products');
  await page.getByRole('button', { name: 'Add Widget to cart' }).click();
  await page.getByRole('button', { name: 'Add Gadget to cart' }).count();
  s = await look('cart, 1 item', s);
  await page.getByRole('textbox', { name: 'Coupon code' }).fill('SAVE20');
  await page.getByRole('button', { name: 'Apply' }).click();
  s = await look('cart, coupon applied', s);
  await page.getByRole('link', { name: 'Checkout' }).click();
  await look('review', s);
  await b.close();
  return out;
});

const res = { generatedAt: new Date().toISOString(), runs: RUNS, steps: STEPS, rows, observation: obs };
fs.writeFileSync(path.join(ROOT, 'bench', 'results.json'), JSON.stringify(res, null, 2) + '\n');
const bugsOnly = rows.filter((r) => r.bug !== 'clean');
const md = [
  '# Detection benchmark',
  '',
  `Generated by \`node bench/run.mjs\` (${res.generatedAt.slice(0, 10)}). Reference shop (\`examples/reference-shop\`), one planted defect per row.`,
  `fz arm: \`fz checks --viewport all\` + \`fz fuzz --runs ${RUNS} --steps ${STEPS} --seed 1\` (desktop + mobile = ${RUNS * 2} jobs, 4 workers), using the shop's 2 state invariants, 4 milestones and 3 checks.`,
  `"Unguided" runs with \`--no-corpus\`. "Guided" starts from a corpus of ${corpusSize} action prefixes built by 16 runs on the clean build beforehand (seeds 100-115), frozen, the same for every row: what a nightly run on main gives a PR.`,
  'Baseline arm: one conventional happy-path Playwright test (`bench/baseline.mjs`: sign in, add a widget, apply SAVE20, assert $40.00 at cart and review, place the order).',
  'Neither arm uses a model, so both cost 0 model tokens per CI run.',
  '',
  '| Defect | fz unguided | fz guided | found by | replays | fz seconds (checks + unguided + guided) | Baseline | Baseline seconds |',
  '|---|---|---|---|---|---:|---|---:|',
  ...rows.map((r) => {
    const v = (c) => (r.bug === 'clean' ? (r.fzFalsePositive ? '**false positive**' : 'clean') : c ? '**caught**' : 'missed');
    const by = [...r.checks.failed.map((c) => `check ${c}`), ...(r.fuzz.invariant ? [`fuzz ${r.fuzz.invariant} (seed ${r.fuzz.seed}, ${r.fuzz.viewport})`] : []), ...(r.guided.invariant ? [`guided ${r.guided.invariant} (seed ${r.guided.seed}, ${r.guided.viewport})`] : [])].join('; ') || '—';
    const reps = [r.fuzz.confirmed, r.guided.confirmed].filter(Boolean).map((c) => `${c.reproduced}/${c.of}`).join(', ') || '—';
    return `| ${r.bug}: ${r.description} | ${v(r.fzCaught)} | ${v(r.fzGuidedCaught)} | ${by} | ${reps} | ${(r.checks.secs + r.fuzz.secs + r.guided.secs).toFixed(0)} | ${r.bug === 'clean' ? (r.baseline.ok ? 'pass' : '**false positive**') : r.baseline.ok ? 'missed' : '**caught**'} | ${r.baseline.secs.toFixed(1)} |`;
  }),
  '',
  `**fz caught ${bugsOnly.filter((r) => r.fzCaught).length}/${bugsOnly.length} unguided and ${bugsOnly.filter((r) => r.fzGuidedCaught).length}/${bugsOnly.length} guided; the happy-path test caught ${bugsOnly.filter((r) => !r.baseline.ok).length}/${bugsOnly.length}.** False positives on the clean build: fz ${rows[0].fzFalsePositive ? 'yes' : 'none'}, baseline ${rows[0].baseline.ok ? 'none' : 'yes'}. Corpus warm-up: ${warm.secs.toFixed(0)}s.`,
  'The baseline is cheap and exact on the path it scripts; with one $50 widget the broken discount even gives the right answer ($10 = 20% of $50), which is why invariants beat single expected values.',
  '',
  '## Observation size per state (what an agent reads)',
  '',
  '| State | Playwright AI snapshot (chars) | `fz inspect` (chars) | `fz --diff` from previous (chars) |',
  '|---|---:|---:|---:|',
  ...obs.map((o) => `| ${o.state} | ${o.ariaSnapshot} | ${o.fzInspect} | ${o.fzDiff ?? '—'} |`),
  '',
  'Tokens are roughly chars / 4. `--diff` now includes changed text (totals, status), so the value an agent needs to judge correctness is in the cheap view.',
  '',
].join('\n');
fs.writeFileSync(path.join(ROOT, 'bench', 'RESULTS.md'), md);
console.log(md);
