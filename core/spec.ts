// Command metadata only (no Playwright import) so `fz --help` and the thin
// client stay fast. Implementations live in session.ts / cli.ts.
export interface OptSpec { type: 'string' | 'boolean'; desc: string }
export interface CmdSpec {
  name: string;
  args: string;
  desc: string;
  example: string;
  group: 'session' | 'look' | 'act' | 'teleport' | 'editor' | 'flows' | 'run';
  opts?: Record<string, OptSpec>;
  /** Runs in the CLI process, not the daemon. */
  local?: boolean;
  /** Mutates page state; recorded in the action log. */
  logged?: boolean;
}

export const TARGET_HELP =
  'target = ref from inspect (e12, f1e3) | tid=<data-testid>[#n] | role "Accessible name" [#n] | role #n';

export const COMMANDS: CmdSpec[] = [
  { name: 'start', args: '', desc: 'Start the browser daemon (auto-started by any command)', example: 'fz start --headed', group: 'session', local: true, opts: { headed: { type: 'boolean', desc: 'show browser' } } },
  { name: 'stop', args: '', desc: 'Close this session (--all: stop the daemon)', example: 'fz stop --session a2', group: 'session', local: true, opts: { all: { type: 'boolean', desc: 'stop the daemon and every session' } } },
  { name: 'sessions', args: '', desc: 'List live sessions (each = isolated browser context + tenant)', example: 'fz sessions', group: 'session' },
  { name: 'init', args: '', desc: 'Scaffold fuzz.config.mts (loads in ESM and CommonJS projects) + fixtures for a new app', example: 'fz init --url http://localhost:3000', group: 'session', local: true, opts: { url: { type: 'string', desc: 'app base URL' }, editor: { type: 'string', desc: 'tiptap | contenteditable: add a rich-text editor adapter' }, force: { type: 'boolean', desc: 'overwrite existing config' } } },
  { name: 'doctor', args: '', desc: 'Check the integration step by step (browser, config, app, reset/seed/login/open, saved signal, oracles) with a fix for each problem', example: 'fz doctor', group: 'session', local: true, opts: { 'no-app': { type: 'boolean', desc: 'skip the steps that need the app running' } } },
  { name: 'status', args: '', desc: 'URL, title, pending error count', example: 'fz status', group: 'look' },
  { name: 'inspect', args: '', desc: 'List interactive elements with refs', example: 'fz inspect --diff', group: 'look', opts: { values: { type: 'boolean', desc: 'also list visible text (prices, totals, status, headings)' }, all: { type: 'boolean', desc: 'every node, not just interactive' }, roles: { type: 'string', desc: 'extra roles, comma-separated' }, in: { type: 'string', desc: 'only inside a container, e.g. dialog or \'listbox "Block types"\'' } } },
  { name: 'errors', args: '', desc: 'Page errors since last call (allowlist applied)', example: 'fz errors', group: 'look' },
  { name: 'screenshot', args: '[path]', desc: 'Save an image; prints its path and size. Also written to .fz/shots/<session>/latest.png', example: 'fz screenshot --max 800 --marks', group: 'look', opts: { full: { type: 'boolean', desc: 'full page' }, el: { type: 'string', desc: 'crop to one target, e.g. dialog or \'row "Apples"\'' }, max: { type: 'string', desc: 'longest side in px (downscaled at capture)' }, jpeg: { type: 'boolean', desc: 'JPEG (smaller)' }, marks: { type: 'boolean', desc: 'label every interactive element with its ref, and list them' } } },
  { name: 'check', args: '', desc: 'Drain errors + editor-check + layout + perf budgets + state invariants that apply here; lists open overlays', example: 'fz check', group: 'look' },
  { name: 'layout', args: '', desc: 'Visual sanity: overflow, zero-size/occluded controls, broken images, clipped labels, contrast', example: 'fz layout --viewports', group: 'look', opts: { viewports: { type: 'boolean', desc: 'sweep every viewport preset, then restore' } } },
  { name: 'viewport', args: '[preset|WxH]', desc: 'Show or set the viewport (presets from config: desktop, mobile, ...)', example: 'fz viewport mobile', group: 'act', logged: true },
  { name: 'config', args: '', desc: 'Effective config after defaults (what fz will actually use)', example: 'fz config', group: 'look', local: true },
  { name: 'perf', args: '', desc: 'Last action time, long tasks since last call, CLS, JS heap after GC', example: 'fz perf', group: 'look' },
  { name: 'goto', args: '<url|path>', desc: 'Navigate (relative to baseURL)', example: 'fz goto /doc/welcome', group: 'act', logged: true },
  { name: 'click', args: '<target>', desc: 'Click element', example: 'fz click e12', group: 'act', logged: true },
  { name: 'type', args: '[target] <text>', desc: 'Type via real key events; into focus if no target', example: 'fz type \'spinbutton "Qty"\' 3 --replace --submit', group: 'act', logged: true, opts: { replace: { type: 'boolean', desc: 'select the existing content first (Mod+A)' }, submit: { type: 'boolean', desc: 'press Enter afterwards' } } },
  { name: 'hover', args: '<target>', desc: 'Hover element', example: 'fz hover \'button "Help"\'', group: 'act', logged: true },
  { name: 'click-outside', args: '', desc: 'Real mouse click on an empty spot (fuzz.outsidePoint)', example: 'fz click-outside', group: 'act', logged: true },
  { name: 'press', args: '<key[*n]>...', desc: 'Press keys (Mod = Ctrl/Cmd)', example: 'fz press Mod+B ArrowLeft*3 Escape', group: 'act', logged: true },
  { name: 'select', args: '<left|right|up|down|word-left|word-right|home|end|all> [n]', desc: 'Extend selection with Shift+keys', example: 'fz select word-left 2', group: 'act', logged: true },
  { name: 'paste', args: '<text>', desc: 'Paste via clipboard + Mod+V', example: 'fz paste "<b>hi</b>" --html', group: 'act', logged: true, opts: { html: { type: 'boolean', desc: 'paste as text/html' } } },
  { name: 'fault', args: '<offline [steps]|http500 [requests]|slow <ms> [steps]|clear>', desc: 'Break matching network requests (fuzz.faultUrls); injected failures are not reported as errors', example: 'fz fault offline 3', group: 'act', logged: true },
  { name: 'expect', args: '<target|url|editor> <assertion>...', desc: 'Assert an outcome (polls up to 2s): visible hidden checked unchecked enabled disabled value=.. value~=re text=.. text~=re count=n', example: 'fz expect \'textbox "Title"\' value="Q3 plan"', group: 'act', logged: true, opts: { timeout: { type: 'string', desc: 'ms to wait for it to hold (default 2000)' } } },
  { name: 'settle', args: '', desc: 'Wait until pending saves have persisted (app adapter settle)', example: 'fz settle', group: 'act', logged: true },
  { name: 'reload', args: '', desc: 'Reload the page and wait for it to settle', example: 'fz reload', group: 'act', logged: true },
  { name: 'checks', args: '[name...]', desc: 'Run named outcome checks from fresh state (all if none); repro + shrink on failure', example: 'fz checks title-persists', group: 'run', local: true, opts: { workers: { type: 'string', desc: 'parallel workers' }, viewport: { type: 'string', desc: 'preset name, or all' }, browser: { type: 'string', desc: 'chromium (default), firefox, webkit, comma list, or all' }, 'no-shrink': { type: 'boolean', desc: 'skip shrinking' }, confirm: { type: 'string', desc: 're-run failures N times (stable vs flaky)' }, junit: { type: 'string', desc: 'write JUnit XML here' }, 'coverage-out': { type: 'string', desc: 'coverage JSON path' } } },
  { name: 'login', args: '', desc: 'App adapter login (test path, no UI)', example: 'fz login', group: 'teleport', logged: true },
  { name: 'auth-save', args: '<file>', desc: 'Save cookies+storage of this session (log in via UI first) for storageState login', example: 'fz auth-save .fz/auth.json', group: 'teleport' },
  { name: 'seed', args: '[fixture]', desc: 'Seed fixtures (all if omitted)', example: 'fz seed welcome', group: 'teleport', logged: true },
  { name: 'reset', args: '', desc: 'Reset app data', example: 'fz reset', group: 'teleport', logged: true },
  { name: 'open-doc', args: '<id>', desc: 'Open a document and wait for the editor', example: 'fz open-doc welcome', group: 'teleport', logged: true },
  { name: 'editor-state', args: '', desc: 'Editor document JSON', example: 'fz editor-state --normalized', group: 'editor', opts: { normalized: { type: 'boolean', desc: 'apply adapter normalize()' } } },
  { name: 'editor-load', args: '<fixture.json>', desc: 'Load a fixture into the editor (setup only, never mid-fuzz)', example: 'fz editor-load fixtures/welcome.json', group: 'editor', logged: true },
  { name: 'editor-check', args: '', desc: 'Validate editor state against its schema', example: 'fz editor-check', group: 'editor' },
  { name: 'log', args: '', desc: 'Numbered action log of this session', example: 'fz log --last 10', group: 'flows', opts: { last: { type: 'string', desc: 'only last N' } } },
  { name: 'flow-save', args: '<name>', desc: 'Save logged actions as a reusable command', example: 'fz flow-save add-row --from 3 --param text=hello', group: 'flows', opts: { from: { type: 'string', desc: 'first log index (default 1)' }, to: { type: 'string', desc: 'last log index' }, param: { type: 'string', desc: 'name=literal -> {name}; repeatable' }, desc: { type: 'string', desc: 'description' }, fuzz: { type: 'boolean', desc: 'add to fuzz action pool' } } },
  { name: 'flows', args: '', desc: 'List macros and saved flows', example: 'fz flows', group: 'flows' },
  { name: 'fuzz', args: '', desc: 'Seeded mechanical fuzz run; writes repro/ and exits 1 on failure', example: 'fz fuzz --steps 50 --seed 7', group: 'run', local: true, opts: { steps: { type: 'string', desc: 'step budget' }, seed: { type: 'string', desc: 'rng seed' }, doc: { type: 'string', desc: 'start doc' }, 'no-shrink': { type: 'boolean', desc: 'skip shrinking' }, runs: { type: 'string', desc: 'consecutive seeds to try' }, workers: { type: 'string', desc: 'parallel workers (one browser, isolated contexts+tenants)' }, strict: { type: 'boolean', desc: 'fail on action timeouts instead of skipping' }, viewport: { type: 'string', desc: 'preset name, or all' }, browser: { type: 'string', desc: 'chromium (default), firefox, webkit, comma list, or all' }, collab: { type: 'boolean', desc: 'two sessions edit one doc on a shared tenant (multi-user invariants)' }, navigation: { type: 'string', desc: 'return (stay on the doc) or follow (explore multi-page workflows)' }, shard: { type: 'string', desc: 'i/n: run every n-th job (CI matrix); merge with fz coverage' }, profile: { type: 'string', desc: 'profile(s) to run as: name, comma list, or all (config profiles)' }, budget: { type: 'string', desc: 'time box, e.g. 90s or 5m: run as many jobs as fit (use a large --runs)' }, require: { type: 'string', desc: 'coverage that must be reached: milestone:x, invariant:x>=3, invariant:x@milestone, route:/p, check:x, state:s; per run: [viewport=mobile,profile=p]a+b>=N (repeatable)' }, guided: { type: 'string', desc: 'probability a seed starts from a corpus prefix (default fuzz.guided, 0.5)' }, 'no-corpus': { type: 'boolean', desc: 'ignore and do not update .fz/corpus' }, confirm: { type: 'string', desc: 're-run a failure N times to label it stable/flaky (default 2)' }, flaky: { type: 'string', desc: 'fail (default) or warn: exit 0 for a failure that did not reproduce every time' }, junit: { type: 'string', desc: 'write JUnit XML here' }, 'coverage-out': { type: 'string', desc: 'coverage JSON path (default .fz/coverage.json)' } } },
  { name: 'replay', args: '<repro-dir>', desc: 'Re-run a repro (shrunk if present); exits 1 if it still fails', example: 'fz replay repro/2026-11-28T10-00-00', group: 'run', local: true, opts: { full: { type: 'boolean', desc: 'use full log, not shrunk' }, strict: { type: 'boolean', desc: 'fail on action timeouts' }, shots: { type: 'boolean', desc: 'JPEG after every step in <repro>/replay-steps/, listed with its action' } } },
  { name: 'export', args: '<repro-dir>', desc: 'Write the repro as a @playwright/test spec for your existing suite', example: 'fz export repro/2026-11-28T10-00-00-seed7 --out e2e/fz-coupon.spec.ts', group: 'run', local: true, opts: { out: { type: 'string', desc: 'spec path (default fz-exports/<repro>.spec.ts)' }, full: { type: 'boolean', desc: 'use the full log, not the shrunk one' } } },
  { name: 'corpus', args: '', desc: 'The guided-fuzzing corpus: prefixes, milestones they reach, stale ones, provenance', example: 'fz corpus --prune', group: 'run', local: true, opts: { prune: { type: 'boolean', desc: 'drop prefixes whose actions keep failing to replay' } } },
  { name: 'coverage', args: '[files...]', desc: 'What runs actually reached (routes, milestones, invariants asserted, checks); merges shard files; fails on unmet --require', example: 'fz coverage .fz/cov-*.json --require milestone:review', group: 'run', local: true, opts: { require: { type: 'string', desc: 'requirement (repeatable): milestone:x invariant:x>=n route:/p check:x' }, out: { type: 'string', desc: 'write the merged coverage JSON here' } } },
  { name: 'check-prod', args: '', desc: 'Build prod and fail if dev-only bridges leak into the bundle', example: 'fz check-prod', group: 'run', local: true },
];

export const GLOBAL_OPTS: Record<string, OptSpec> = {
  json: { type: 'boolean', desc: 'JSON envelope {ok,command,data,errors,screenshot?}' },
  screenshot: { type: 'boolean', desc: 'attach a screenshot after the command' },
  diff: { type: 'boolean', desc: 'after an action (or inspect), print only elements that appeared/disappeared/changed, and changed text' },
  session: { type: 'string', desc: 'session id (or FZ_SESSION): isolated context + tenant per agent' },
  tenant: { type: 'string', desc: 'backend tenant for a new session (or FZ_TENANT); share one across sessions to test multi-user edits' },
  profile: { type: 'string', desc: 'role/account state for a new session (or FZ_PROFILE), from config profiles' },
  help: { type: 'boolean', desc: 'help (add a command name for detail)' },
};

/** Detail for one command: usage, options, example. */
export function commandHelp(name: string): string | null {
  const c = COMMANDS.find((x) => x.name === name);
  if (!c) return null;
  const lines = [`fz ${c.name}${c.args ? ' ' + c.args : ''}`, c.desc + '.'];
  for (const [k, o] of Object.entries(c.opts ?? {})) lines.push(`  --${k}${o.type === 'string' ? ' <v>' : ''}  ${o.desc}`);
  lines.push(`e.g. ${c.example}`);
  if (['click', 'hover', 'type'].includes(c.name)) lines.push(TARGET_HELP);
  lines.push('globals: ' + Object.keys(GLOBAL_OPTS).map((k) => `--${k}`).join(' '));
  return lines.join('\n');
}

export function helpText(macros: Record<string, { args?: string[]; description?: string }>): string {
  const lines = ['fz <command> [args] [--json] [--diff] [--session id]   (fz <command> --help for detail)', TARGET_HELP, ''];
  for (const c of COMMANDS) lines.push(`${c.name}${c.args ? ' ' + c.args : ''} - ${c.desc}. e.g. ${c.example}`);
  const ms = Object.entries(macros);
  if (ms.length) {
    lines.push('', 'macros/flows:');
    for (const [n, m] of ms) lines.push(`${n}${(m.args ?? []).map((a) => ` <${a}>`).join('')} - ${m.description ?? 'macro'}. e.g. fz ${n}${(m.args ?? []).map((a) => ` ${a}`).join('')}`);
  }
  return lines.join('\n');
}

export function helpJSON(macros: Record<string, { args?: string[]; description?: string }>) {
  return {
    usage: 'fz <command> [args] [--json] [--screenshot]',
    target: TARGET_HELP,
    commands: COMMANDS.map(({ name, args, desc, example, opts }) => ({ name, args, desc, example, opts: Object.fromEntries(Object.entries(opts ?? {}).map(([k, o]) => [k, o.desc])) })),
    macros: Object.entries(macros).map(([name, m]) => ({ name, args: m.args ?? [], desc: m.description ?? '' })),
    globals: Object.keys(GLOBAL_OPTS),
  };
}
