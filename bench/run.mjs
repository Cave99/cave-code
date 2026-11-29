// Detection benchmark at matched budgets. The reference shop with each planted defect switched
// on in turn (and a clean control), judged by:
//   happy  one conventional happy-path Playwright test (bench/baseline.mjs)
//   param  a parameterized Playwright suite: 32 checkout scenarios with its own pricing model
//          (bench/param-suite.mjs), the strong baseline
//   checks fz checks (the shop's 4 scripted checks, both viewports)
//   fz     fz fuzz with the shop's invariants, time-boxed with --budget: (a) the param suite's own
//          wall time ("matched") and (b) --long seconds; unguided (--no-corpus) and guided (a corpus
//          built on the CLEAN build beforehand, frozen, like a nightly run on main); --blocks seed
//          blocks each, so a lucky seed does not decide a row
// A defect counts as caught by a fuzz arm only if its failure reproduced on replay (--confirm 1)
// and is the expected class. Cost is worker-seconds: wall seconds x 4 concurrent browser contexts
// (every arm runs 4-wide). No arm uses a model, so model tokens are 0 for all of them; agent
// tokens per diagnosed bug are NOT measured here. Writes bench/results.json and bench/RESULTS.md.
//
//   node bench/run.mjs [--blocks 3] [--steps 30] [--long 45]
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOP = path.join(ROOT, 'examples', 'reference-shop');
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
const BLOCKS = Number(opt('blocks', 3));
const STEPS = Number(opt('steps', 30));
const LONG = Number(opt('long', 45));
const WORKERS = 4;
const { BUGS } = await import(path.join(SHOP, 'bugs.mjs'));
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
const node = (script, url) => {
  const t = Date.now();
  const r = spawnSync(process.execPath, [path.join(ROOT, 'bench', script)], { env: { ...process.env, SHOP_URL: url }, encoding: 'utf8' });
  return { status: r.status, out: r.stdout.trim().split('\n').pop() ?? '', secs: (Date.now() - t) / 1000 };
};

// Matched budget = what the parameterized suite costs on the clean build.
const paramClean = await withShop('', 5188, async (url) => JSON.parse(node('param-suite.mjs', url).out));
const MATCHED = Math.max(5, Math.ceil(paramClean.secs));
console.log(`param suite on the clean build: ${paramClean.ok ? 'pass' : 'FAIL'} in ${paramClean.secs}s -> matched budget ${MATCHED}s`);

// Guided arms: corpus built on the CLEAN build, frozen, the same copy for every row.
const CORPUS_DIR = path.join(SHOP, '.fz', 'corpus');
fs.rmSync(CORPUS_DIR, { recursive: true, force: true });
const warm = await withShop('', 5189, async (url) => fz(url, 'fuzz', '--runs', '16', '--steps', String(STEPS), '--seed', '100', '--workers', String(WORKERS)));
const frozen = Object.fromEntries((fs.existsSync(CORPUS_DIR) ? fs.readdirSync(CORPUS_DIR) : []).map((f) => [f, fs.readFileSync(path.join(CORPUS_DIR, f))]));
const restoreCorpus = () => { fs.rmSync(CORPUS_DIR, { recursive: true, force: true }); fs.mkdirSync(CORPUS_DIR, { recursive: true }); for (const [f, b] of Object.entries(frozen)) fs.writeFileSync(path.join(CORPUS_DIR, f), b); };
const corpusSize = Object.values(frozen).reduce((a, b) => a + JSON.parse(b).entries.length, 0);
console.log(`corpus warm-up on the clean build: ${warm.ok ? 'ok' : 'FAILED'}, ${corpusSize} prefixes, ${warm.secs.toFixed(0)}s`);

const ARMS = [
  { id: 'matched', budget: MATCHED, guided: false },
  { id: 'matched+corpus', budget: MATCHED, guided: true },
  { id: 'long', budget: LONG, guided: false },
  { id: 'long+corpus', budget: LONG, guided: true },
];
const rows = [];
for (const [i, bug] of ['clean', ...Object.keys(BUGS)].entries()) {
  const port = 5190 + i;
  const row = await withShop(bug === 'clean' ? '' : bug, port, async (url) => {
    fs.rmSync(path.join(SHOP, 'repro'), { recursive: true, force: true });
    const happy = node('baseline.mjs', url);
    const param = { ...JSON.parse(node('param-suite.mjs', url).out) };
    const checks = fz(url, 'checks', '--viewport', 'all', '--no-shrink');
    const failedChecks = (checks.data ?? []).filter((c) => !c.ok).map((c) => ({ name: `${c.check}${c.viewport !== 'desktop' ? `@${c.viewport}` : ''}`, invariant: c.failure?.invariant ?? 'skipped-step' }));
    const arms = {};
    for (const a of ARMS) {
      arms[a.id] = [];
      for (let b = 0; b < BLOCKS; b++) {
        if (a.guided) restoreCorpus();
        const r = fz(url, 'fuzz', '--runs', '200', '--budget', `${a.budget}s`, '--steps', String(STEPS), '--seed', String(1 + 1000 * b), '--workers', String(WORKERS), '--no-shrink', '--confirm', '1', ...(a.guided ? [] : ['--no-corpus']));
        const f = r.data?.failure;
        const reproduced = !!f && (r.data?.confirmed?.reproduced ?? 0) >= 1;
        arms[a.id].push({ invariant: f?.invariant ?? null, reproduced, message: f?.message?.slice(0, 140) ?? null, secs: r.secs });
      }
    }
    restoreCorpus();
    const caughtBy = (inv) => bug !== 'clean' && EXPECT[bug].includes(inv);
    return {
      bug, description: BUGS[bug] ?? 'no planted defect (false-positive control)',
      happy: { caught: bug !== 'clean' && happy.status !== 0, falsePositive: bug === 'clean' && happy.status !== 0, secs: happy.secs },
      param: { caught: bug !== 'clean' && !param.ok, falsePositive: bug === 'clean' && !param.ok, failures: param.failures.length, first: param.failures[0] ?? null, secs: param.secs },
      checks: { caught: failedChecks.some((c) => caughtBy(c.invariant)), falsePositive: bug === 'clean' && failedChecks.length > 0, failed: failedChecks.map((c) => c.name), secs: checks.secs },
      arms: Object.fromEntries(Object.entries(arms).map(([k, bs]) => [k, {
        blocksCaught: bs.filter((x) => x.reproduced && caughtBy(x.invariant)).length,
        blocks: bs.length,
        falsePositive: bug === 'clean' && bs.some((x) => x.invariant),
        found: [...new Set(bs.map((x) => x.invariant).filter(Boolean))],
        secs: bs.reduce((s, x) => s + x.secs, 0) / bs.length,
      }])),
    };
  });
  rows.push(row);
  const a = row.arms;
  console.log(`${bug.padEnd(10)} happy ${row.happy.caught ? 'C' : '-'} param ${row.param.caught ? 'C' : '-'} checks ${row.checks.caught ? 'C' : '-'} | ${ARMS.map((x) => `${x.id} ${a[x.id].blocksCaught}/${a[x.id].blocks}${a[x.id].falsePositive ? ' FP' : ''}`).join(' ')}${row.param.falsePositive || row.checks.falsePositive || row.happy.falsePositive ? ' (baseline FP!)' : ''}`);
}

// Observation size: what an agent reads per state (chars; tokens ~ chars/4, an approximation).
const obs = await withShop('', 5199, async (url) => {
  const { chromium } = await import('playwright');
  const { chromiumExecutable } = await import(path.join(ROOT, 'core', 'browser.ts'));
  const { inspect, formatItems, formatLive, diffItems, diffTexts } = await import(path.join(ROOT, 'core', 'inspect.ts'));
  const b = await chromium.launch({ executablePath: (await chromiumExecutable()).path });
  const ctx = await b.newContext({ baseURL: url });
  await ctx.request.post('/api/test/login', { data: { tenant: 'obs' } });
  const page = await ctx.newPage();
  const out = [];
  const look = async (label, prev) => {
    const texts = [];
    const items = await inspect(page, { texts });
    const full = await page.ariaSnapshot({ mode: 'ai' });
    out.push({ state: label, ariaSnapshot: full.length, fzInspect: (formatItems(items) + '\n' + formatLive(texts)).length, fzDiff: prev ? (diffItems(prev.items, items) + diffTexts(prev.texts, texts).join('\n')).length : null });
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

const res = { generatedAt: new Date().toISOString(), blocks: BLOCKS, steps: STEPS, matchedBudget: MATCHED, longBudget: LONG, workers: WORKERS, corpusSize, warmSecs: warm.secs, rows, observation: obs };
fs.writeFileSync(path.join(ROOT, 'bench', 'results.json'), JSON.stringify(res, null, 2) + '\n');
const bugs = rows.filter((r) => r.bug !== 'clean');
const cell = (caught, fp, clean) => (clean ? (fp ? '**false positive**' : 'clean') : caught ? '**caught**' : 'missed');
const armCell = (r, id) => { const a = r.arms[id]; return r.bug === 'clean' ? (a.falsePositive ? '**false positive**' : 'clean') : `${a.blocksCaught}/${a.blocks}${a.blocksCaught ? '' : ''}`; };
// Distinct defects caught (an arm "catches" a defect if it does in a majority of blocks) per worker-minute.
const majority = (a) => a.blocksCaught * 2 > a.blocks;
const cost = (secs) => (secs * WORKERS) / 60;
const summary = [
  ['happy-path test', bugs.filter((r) => r.happy.caught).length, bugs.reduce((s, r) => s + r.happy.secs / WORKERS, 0)],
  ['parameterized suite (32 scenarios)', bugs.filter((r) => r.param.caught).length, bugs.reduce((s, r) => s + r.param.secs, 0)],
  ['fz checks (4 scripted)', bugs.filter((r) => r.checks.caught).length, bugs.reduce((s, r) => s + r.checks.secs, 0)],
  ...ARMS.map((a) => [`fz fuzz ${a.id} (${a.budget}s box)`, bugs.filter((r) => majority(r.arms[a.id])).length, bugs.reduce((s, r) => s + r.arms[a.id].secs, 0)]),
  ['parameterized suite + fz fuzz matched+corpus', bugs.filter((r) => r.param.caught || majority(r.arms['matched+corpus'])).length, bugs.reduce((s, r) => s + r.param.secs + r.arms['matched+corpus'].secs, 0)],
];
const md = [
  '# Detection benchmark (matched budgets)',
  '',
  `Generated by \`node bench/run.mjs\` (${res.generatedAt.slice(0, 10)}). Reference shop (\`examples/reference-shop\`), one planted defect per row, plus a clean control.`,
  '',
  '- **happy**: one conventional happy-path Playwright test (`bench/baseline.mjs`).',
  '- **param**: a parameterized Playwright suite, 32 checkout scenarios (4 baskets x coupon x quantity edit x 2 viewports) asserting totals against its own pricing model, reload persistence, page errors and item removal (`bench/param-suite.mjs`). It does not check layout or injection.',
  "- **checks**: `fz checks --viewport all` (the shop's 4 scripted checks).",
  `- **fz fuzz**: time-boxed with \`--budget\`: **matched** = the param suite's wall time on the clean build (${MATCHED}s), **long** = ${LONG}s; each over ${BLOCKS} seed blocks (seeds 1, 1001, 2001...), desktop + mobile, ${STEPS} steps per job, 4 workers, the shop's 2 state invariants. "+corpus" starts from ${corpusSize} prefixes built by 16 runs on the clean build beforehand (${res.warmSecs.toFixed(0)}s, a nightly run on main), frozen per row. A block counts only if its failure reproduced on replay and is the expected class.`,
  '',
  '| Defect | happy | param | checks | ' + ARMS.map((a) => `fuzz ${a.id}`).join(' | ') + ' |',
  '|---|---|---|---|' + ARMS.map(() => '---').join('|') + '|',
  ...rows.map((r) => `| ${r.bug}: ${r.description} | ${cell(r.happy.caught, r.happy.falsePositive, r.bug === 'clean')} | ${cell(r.param.caught, r.param.falsePositive, r.bug === 'clean')} | ${cell(r.checks.caught, r.checks.falsePositive, r.bug === 'clean')} | ${ARMS.map((a) => armCell(r, a.id)).join(' | ')} |`),
  '',
  'Fuzz cells are blocks caught / blocks run. Summary (a fuzz arm counts a defect when it catches it in a majority of blocks; cost in worker-minutes = wall seconds x 4 / 60, summed over the 6 defect rows):',
  '',
  '| Arm | Distinct defects caught | Worker-minutes | Defects per worker-minute |',
  '|---|---:|---:|---:|',
  ...summary.map(([n, c, s]) => `| ${n} | ${c}/${bugs.length} | ${cost(s).toFixed(1)} | ${(c / Math.max(cost(s), 0.01)).toFixed(2)} |`),
  '',
  '**Reading it.** On this shop a well-written parameterized suite is the cheapest way to catch the pricing, persistence and multi-step defects: it encodes the pricing model directly. fz adds what the suite does not look for (layout at phone width, injected markup executing) without anyone writing a scenario for them, and its invariants catch the pricing defects on paths nobody scripted. The two are complementary; neither result says anything about an app other than this one, which was written by the same author as the tool.',
  '',
  'Not measured: an independently written app, and model tokens for an agent to go from failure to diagnosis.',
  '',
  '## Observation size per state (what an agent reads)',
  '',
  '| State | Playwright AI snapshot (chars) | `fz inspect` (chars) | `fz --diff` from previous (chars) |',
  '|---|---:|---:|---:|',
  ...obs.map((o) => `| ${o.state} | ${o.ariaSnapshot} | ${o.fzInspect} | ${o.fzDiff ?? '—'} |`),
  '',
  'Tokens are roughly chars / 4. `fz inspect` lists interactive elements plus live values (status/alert, e.g. totals); `--diff` includes changed text.',
  '',
].join('\n');
fs.writeFileSync(path.join(ROOT, 'bench', 'RESULTS.md'), md);
console.log(md);
