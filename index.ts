// Public API for apps that install fz as a package:
//   import { defineConfig, httpApp, tiptap } from 'fz';
export { defineConfig } from './core/types.ts';
export type { AdapterCtx, AppAdapter, BrowserName, Check, EditorAdapter, FuzzConfig, InvariantHelpers, JSONValue, Macro, Milestone, PerfBudgets, PersistGetter, StateInvariant, UserConfig } from './core/types.ts';
export { httpApp, type HttpAppSpec } from './adapters/app/http.ts';
export { tiptap, tableProblems, type TiptapOptions } from './adapters/editor/tiptap.ts';
export { contentEditable, type ContentEditableOptions } from './adapters/editor/contenteditable.ts';
export { parseNum } from './core/state.ts';
