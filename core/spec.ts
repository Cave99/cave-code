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
  { name: 'init', args: '', desc: 'Scaffold fuzz.config.ts + fixtures for a new app', example: 'fz init --url http://localhost:3000', group: 'session', local: true, opts: { url: { type: 'string', desc: 'app base URL' }, force: { type: 'boolean', desc: 'overwrite existing config' } } },
  { name: 'status', args: '', desc: 'URL, title, pending error count', example: 'fz status', group: 'look' },
  { name: 'inspect', args: '', desc: 'List interactive elements with refs', example: 'fz inspect --diff', group: 'look', opts: { all: { type: 'boolean', desc: 'every node, not just interactive' }, roles: { type: 'string', desc: 'extra roles, comma-separated' }, in: { type: 'string', desc: 'only inside a container, e.g. dialog or \'listbox "Block types"\'' } } },
  { name: 'errors', args: '', desc: 'Page errors since last call (allowlist applied)', example: 'fz errors', group: 'look' },
  { name: 'screenshot', args: '[path]', desc: 'Save a PNG; prints its path', example: 'fz screenshot', group: 'look', opts: { full: { type: 'boolean', desc: 'full page' } } },
  { name: 'check', args: '', desc: 'Drain errors + editor-check + layout + perf budgets; lists open overlays', example: 'fz check', group: 'look' },
  { name: 'layout', args: '', desc: 'Visual sanity: overflow, zero-size/occluded controls, broken images, clipped labels, contrast', example: 'fz layout --viewports', group: 'look', opts: { viewports: { type: 'boolean', desc: 'sweep every viewport preset, then restore' } } },
  { name: 'viewport', args: '[preset|WxH]', desc: 'Show or set the viewport (presets from config: desktop, mobile, ...)', example: 'fz viewport mobile', group: 'act', logged: true },
  { name: 'config', args: '', desc: 'Effective config after defaults (what fz will actually use)', example: 'fz config', group: 'look', local: true },
  { name: 'perf', args: '', desc: 'Last action time, long tasks since last call, CLS, JS heap after GC', example: 'fz perf', group: 'look' },
  { name: 'goto', args: '<url|path>', desc: 'Navigate (relative to baseURL)', example: 'fz goto /doc/welcome', group: 'act', logged: true },
  { name: 'click', args: '<target>', desc: 'Click element', example: 'fz click e12', group: 'act', logged: true },
  { name: 'type', args: '[target] <text>', desc: 'Type via real key events; into focus if no target', example: 'fz type \'textbox "Title"\' Hello', group: 'act', logged: true },
  { name: 'hover', args: '<target>', desc: 'Hover element', example: 'fz hover \'button "Help"\'', group: 'act', logged: true },
  { name: 'click-outside', args: '', desc: 'Real mouse click on an empty spot (fuzz.outsidePoint)', example: 'fz click-outside', group: 'act', logged: true },
  { name: 'press', args: '<key[*n]>...', desc: 'Press keys (Mod = Ctrl/Cmd)', example: 'fz press Mod+B ArrowLeft*3 Escape', group: 'act', logged: true },
  { name: 'select', args: '<left|right|up|down|word-left|word-right|home|end|all> [n]', desc: 'Extend selection with Shift+keys', example: 'fz select word-left 2', group: 'act', logged: true },
  { name: 'paste', args: '<text>', desc: 'Paste via clipboard + Mod+V', example: 'fz paste "<b>hi</b>" --html', group: 'act', logged: true, opts: { html: { type: 'boolean', desc: 'paste as text/html' } } },
  { name: 'fault', args: '<offline [steps]|http500 [requests]|slow <ms> [steps]|clear>', desc: 'Break matching network requests (fuzz.faultUrls); injected failures are not reported as errors', example: 'fz fault offline 3', group: 'act', logged: true },
  { name: 'expect', args: '<target|url|editor> <assertion>...', desc: 'Assert an outcome (polls up to 2s): visible hidden checked unchecked enabled disabled value=.. value~=re text=.. text~=re count=n', example: 'fz expect \'textbox "Title"\' value="Q3 plan"', group: 'act', logged: true, opts: { timeout: { type: 'string', desc: 'ms to wait for it to hold (default 2000)' } } },
  { name: 'settle', args: '', desc: 'Wait until pending saves have persisted (app adapter settle)', example: 'fz settle', group: 'act', logged: true },
  { name: 'reload', args: '', desc: 'Reload the page and wait for it to settle', example: 'fz reload', group: 'act', logged: true },
  { name: 'checks', args: '[name...]', desc: 'Run named outcome checks from fresh state (all if none); repro + shrink on failure', example: 'fz checks title-persists', group: 'run', local: true, opts: { workers: { type: 'string', desc: 'parallel workers' }, viewport: { type: 'string', desc: 'preset name, or all' }, 'no-shrink': { type: 'boolean', desc: 'skip shrinking' } } },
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
  { name: 'fuzz', args: '', desc: 'Seeded mechanical fuzz run; writes repro/ and exits 1 on failure', example: 'fz fuzz --steps 50 --seed 7', group: 'run', local: true, opts: { steps: { type: 'string', desc: 'step budget' }, seed: { type: 'string', desc: 'rng seed' }, doc: { type: 'string', desc: 'start doc' }, 'no-shrink': { type: 'boolean', desc: 'skip shrinking' }, runs: { type: 'string', desc: 'consecutive seeds to try' }, workers: { type: 'string', desc: 'parallel workers (one browser, isolated contexts+tenants)' }, strict: { type: 'boolean', desc: 'fail on action timeouts instead of skipping' }, viewport: { type: 'string', desc: 'preset name, or all' }, collab: { type: 'boolean', desc: 'two sessions edit one doc on a shared tenant (multi-user invariants)' }, navigation: { type: 'string', desc: 'return (stay on the doc) or follow (explore multi-page workflows)' } } },
  { name: 'replay', args: '<repro-dir>', desc: 'Re-run a repro (shrunk if present); exits 1 if it still fails', example: 'fz replay repro/2026-11-28T10-00-00', group: 'run', local: true, opts: { full: { type: 'boolean', desc: 'use full log, not shrunk' }, strict: { type: 'boolean', desc: 'fail on action timeouts' } } },
  { name: 'check-prod', args: '', desc: 'Build prod and fail if dev-only bridges leak into the bundle', example: 'fz check-prod', group: 'run', local: true },
];

export const GLOBAL_OPTS: Record<string, OptSpec> = {
  json: { type: 'boolean', desc: 'JSON envelope {ok,command,data,errors,screenshot?}' },
  screenshot: { type: 'boolean', desc: 'attach a screenshot after the command' },
  diff: { type: 'boolean', desc: 'after an action (or inspect), print only elements that appeared/disappeared' },
  session: { type: 'string', desc: 'session id (or FZ_SESSION): isolated context + tenant per agent' },
  tenant: { type: 'string', desc: 'backend tenant for a new session (or FZ_TENANT); share one across sessions to test multi-user edits' },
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
