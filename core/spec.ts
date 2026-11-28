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
  { name: 'stop', args: '', desc: 'Stop the daemon', example: 'fz stop', group: 'session', local: true },
  { name: 'status', args: '', desc: 'URL, title, pending error count', example: 'fz status', group: 'look' },
  { name: 'inspect', args: '', desc: 'List interactive elements with refs', example: 'fz inspect --all', group: 'look', opts: { all: { type: 'boolean', desc: 'every node, not just interactive' }, roles: { type: 'string', desc: 'extra roles, comma-separated' } } },
  { name: 'errors', args: '', desc: 'Page errors since last call (allowlist applied)', example: 'fz errors', group: 'look' },
  { name: 'screenshot', args: '[path]', desc: 'Save a PNG; prints its path', example: 'fz screenshot', group: 'look', opts: { full: { type: 'boolean', desc: 'full page' } } },
  { name: 'check', args: '', desc: 'Drain errors + editor-check + list open overlays', example: 'fz check', group: 'look' },
  { name: 'goto', args: '<url|path>', desc: 'Navigate (relative to baseURL)', example: 'fz goto /doc/welcome', group: 'act', logged: true },
  { name: 'click', args: '<target>', desc: 'Click element', example: 'fz click e12', group: 'act', logged: true },
  { name: 'type', args: '[target] <text>', desc: 'Type via real key events; into focus if no target', example: 'fz type \'textbox "Title"\' Hello', group: 'act', logged: true },
  { name: 'hover', args: '<target>', desc: 'Hover element', example: 'fz hover \'button "Help"\'', group: 'act', logged: true },
  { name: 'click-outside', args: '', desc: 'Real mouse click on an empty spot (fuzz.outsidePoint)', example: 'fz click-outside', group: 'act', logged: true },
  { name: 'press', args: '<key[*n]>...', desc: 'Press keys (Mod = Ctrl/Cmd)', example: 'fz press Mod+B ArrowLeft*3 Escape', group: 'act', logged: true },
  { name: 'select', args: '<left|right|up|down|word-left|word-right|home|end|all> [n]', desc: 'Extend selection with Shift+keys', example: 'fz select word-left 2', group: 'act', logged: true },
  { name: 'paste', args: '<text>', desc: 'Paste via clipboard + Mod+V', example: 'fz paste "<b>hi</b>" --html', group: 'act', logged: true, opts: { html: { type: 'boolean', desc: 'paste as text/html' } } },
  { name: 'login', args: '', desc: 'App adapter login (test path, no UI)', example: 'fz login', group: 'teleport', logged: true },
  { name: 'seed', args: '[fixture]', desc: 'Seed fixtures (all if omitted)', example: 'fz seed welcome', group: 'teleport', logged: true },
  { name: 'reset', args: '', desc: 'Reset app data', example: 'fz reset', group: 'teleport', logged: true },
  { name: 'open-doc', args: '<id>', desc: 'Open a document and wait for the editor', example: 'fz open-doc welcome', group: 'teleport', logged: true },
  { name: 'editor-state', args: '', desc: 'Editor document JSON', example: 'fz editor-state --normalized', group: 'editor', opts: { normalized: { type: 'boolean', desc: 'apply adapter normalize()' } } },
  { name: 'editor-load', args: '<fixture.json>', desc: 'Load a fixture into the editor (setup only, never mid-fuzz)', example: 'fz editor-load fixtures/welcome.json', group: 'editor', logged: true },
  { name: 'editor-check', args: '', desc: 'Validate editor state against its schema', example: 'fz editor-check', group: 'editor' },
  { name: 'log', args: '', desc: 'Numbered action log of this session', example: 'fz log --last 10', group: 'flows', opts: { last: { type: 'string', desc: 'only last N' } } },
  { name: 'flow-save', args: '<name>', desc: 'Save logged actions as a reusable command', example: 'fz flow-save add-row --from 3 --param text=hello', group: 'flows', opts: { from: { type: 'string', desc: 'first log index (default 1)' }, to: { type: 'string', desc: 'last log index' }, param: { type: 'string', desc: 'name=literal -> {name}; repeatable' }, desc: { type: 'string', desc: 'description' }, fuzz: { type: 'boolean', desc: 'add to fuzz action pool' } } },
  { name: 'flows', args: '', desc: 'List macros and saved flows', example: 'fz flows', group: 'flows' },
  { name: 'fuzz', args: '', desc: 'Seeded mechanical fuzz run; writes repro/ and exits 1 on failure', example: 'fz fuzz --steps 50 --seed 7', group: 'run', local: true, opts: { steps: { type: 'string', desc: 'step budget' }, seed: { type: 'string', desc: 'rng seed' }, doc: { type: 'string', desc: 'start doc' }, 'no-shrink': { type: 'boolean', desc: 'skip shrinking' }, runs: { type: 'string', desc: 'consecutive seeds to try' } } },
  { name: 'replay', args: '<repro-dir>', desc: 'Re-run a repro (shrunk if present); exits 1 if it still fails', example: 'fz replay repro/2026-11-28T10-00-00', group: 'run', local: true, opts: { full: { type: 'boolean', desc: 'use full log, not shrunk' } } },
  { name: 'check-prod', args: '', desc: 'Build prod and fail if dev-only bridges leak into the bundle', example: 'fz check-prod', group: 'run', local: true },
];

export const GLOBAL_OPTS: Record<string, OptSpec> = {
  json: { type: 'boolean', desc: 'JSON envelope {ok,command,data,errors,screenshot?}' },
  screenshot: { type: 'boolean', desc: 'attach a screenshot after the command' },
  help: { type: 'boolean', desc: 'help (add a command name for detail)' },
};

export function helpText(macros: Record<string, { args?: string[]; description?: string }>): string {
  const lines = ['fz <command> [args] [--json] [--screenshot]', TARGET_HELP, ''];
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
    commands: COMMANDS.map(({ name, args, desc, example, opts }) => ({ name, args, desc, example, opts: opts ? Object.keys(opts) : [] })),
    macros: Object.entries(macros).map(([name, m]) => ({ name, args: m.args ?? [], desc: m.description ?? '' })),
    globals: Object.keys(GLOBAL_OPTS),
  };
}
