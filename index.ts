// Public API for apps that install fz as a package:
//   import { defineConfig, httpApp, tiptap } from 'fz';
export { defineConfig } from './core/types.ts';
export type { AdapterCtx, AppAdapter, Check, EditorAdapter, FuzzConfig, JSONValue, Macro, PerfBudgets, UserConfig } from './core/types.ts';
export { httpApp, type HttpAppSpec } from './adapters/app/http.ts';
export { tiptap, tableProblems, type TiptapOptions } from './adapters/editor/tiptap.ts';
