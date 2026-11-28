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
    editorTarget: 'textbox "Note body"',
  },
  allowlist: [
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
  prodCheck: {
    build: 'npm run build -w examples/demo-notes',
    outDir: 'examples/demo-notes/dist',
    forbid: ['__EDITOR__', '/api/test/'],
  },
});
