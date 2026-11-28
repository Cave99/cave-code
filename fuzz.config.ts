import { defineConfig } from './core/types.ts';
import { tiptap } from './adapters/editor/tiptap.ts';
import { demoNotes } from './adapters/app/demo-notes.ts';

export default defineConfig({
  baseURL: 'http://localhost:5173',
  app: demoNotes,
  editor: tiptap(),
  fixturesDir: 'fixtures',
  flowsDir: 'fuzz/flows',
  reproDir: 'repro',
  fuzz: {
    steps: 50,
    seed: 1,
    doc: 'welcome',
    // Navigation away from the doc under test ends the run's undo segment; keep the fuzzer on one doc.
    avoid: ['button "Log out"', 'button "New note"', 'link'],
    roundTripEvery: 25,
    // Saved outside the editor JSON: must survive save + reload too.
    persist: ['textbox "Title"', 'checkbox "Pinned"'],
    workers: 4,
    // Jump Date.now() 1s per step: ProseMirror's 500ms undo-grouping window then splits
    // history at step boundaries identically on every machine.
    clockStepMs: 1000,
    // Autosave debounce 300ms -> 60ms while fuzzing: ~3x throughput, same ordering.
    quiesce: { minMs: 50, maxMs: 1000, capMs: 2000, timeScale: 0.2 },
    // Network faults (offline / 500 / slow) on the app's API: the app must recover by itself.
    weights: { fault: 1 },
    editorTarget: 'textbox "Note body"',
  },
  // Budgets are deliberately generous: they catch regressions (a 1s main-thread freeze,
  // a leak), not normal CI jitter.
  perf: { actionMs: 2500, longTaskMs: 300, cls: 0.25, heapGrowthMB: 40, settleMs: 4000 },
  allowlist: [
    // Multi-user runs: a stale save is rejected with 409 by design (the app then shows a conflict alert).
    { kind: 'network', match: 'PUT 409 .*/api/docs/', reason: 'optimistic-concurrency conflict', onlyIn: 'collab' },
    { kind: 'console', match: 'status of 409', reason: 'browser logs the 409 above', onlyIn: 'collab' },
    // Vite dev client noise; nothing app-specific is expected.
    { kind: 'console', match: '\\[vite\\]', reason: 'dev server chatter' },
    { kind: 'network', match: 'net::ERR_ABORTED', reason: 'requests cancelled by reload during round-trip' },
  ],
  macros: {
    'new-table': {
      description: 'Insert a 3x3 table via the toolbar and type in the first cell',
      steps: [`click 'button "Insert table"'`, 'type Header'],
      fuzz: true,
    },
    'set-title': {
      description: 'Replace the note title',
      args: ['title'],
      steps: [`click 'textbox "Title"'`, 'select all', 'type {title}'],
    },
  },
  // Outcome checks: what users care about, stated as steps + expectations.
  // `fz checks` runs them from fresh state; fuzz: true also replays them mid-fuzz.
  checks: {
    'title-persists': {
      description: 'Renamed note keeps its title after reload',
      steps: [`set-title 'Quarterly plan'`, 'settle', 'reload', `expect 'textbox "Title"' value='Quarterly plan'`, `expect 'link "Quarterly plan"' visible`],
      fuzz: true,
    },
    'task-toggle-persists': {
      description: 'Ticking a task survives reload',
      // Not fuzz: true: a click *toggles*, so from a random state the expectation could be wrong.
      steps: [`click 'checkbox "Task item checkbox for A task"'`, 'settle', 'reload', `expect 'checkbox "Task item checkbox for A task"' checked`],
    },
    'pin-persists': {
      description: 'Pinning a note survives reload',
      steps: [`click 'checkbox "Pinned"'`, 'settle', 'reload', `expect 'checkbox "Pinned"' checked`],
    },
    'add-row-persists': {
      description: 'Adding a table row keeps the new row after reload',
      steps: [`click 'cell "Apples"'`, `click 'button "Add row"'`, 'settle', 'reload', 'expect row count=3'],
    },
    'new-note-listed': {
      description: 'New note opens as Untitled and appears in the sidebar',
      steps: [`click 'button "New note"'`, 'expect url value~=/doc/n[0-9a-f]+$', `expect 'textbox "Title"' value=Untitled`, `expect 'link "Untitled"' visible`],
    },
  },
  prodCheck: {
    build: 'npm run build -w examples/demo-notes',
    outDir: 'examples/demo-notes/dist',
    forbid: ['__EDITOR__', '/api/test/'],
  },
});
