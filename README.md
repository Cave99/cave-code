# fz: stack-agnostic UI fuzzing harness

A token-cheap CLI that AI agents drive against a live web app, plus a seeded mechanical fuzzer
that runs the same commands in CI. Neither relies on hardcoded E2E scripts: targets come from the live
accessibility tree (role + accessible name, falling back to `data-testid`), so markup churn doesn't break anything.

```sh
npm install
npm run demo                      # example target on :5173 (Tiptap notes app)
node bin/fz.js open-doc welcome   # (after: fz login; fz seed) daemon auto-starts
node bin/fz.js inspect
node bin/fz.js fuzz --steps 50 --seed 1
```

- **Agents:** read [FUZZING.md](FUZZING.md) (inspect → act → errors → check, flows, repros).
- **What was discovered about the target:** [FUZZING_DISCOVERY.md](FUZZING_DISCOVERY.md).

## Layout
```
core/                 stack-agnostic, imports no app/editor code
  cli.ts              thin client (no Playwright import), talks to the daemon over localhost HTTP
  daemon.ts           persistent browser; refs, errors and the action log survive between calls
  session.ts          every daemon command; also used in-process by fuzz/replay
  spec.ts             command metadata -> --help / --help --json
  inspect.ts          AI ARIA snapshot -> terse list + semantic targets (iframes, shadow roots)
  errors.ts           pageerror / console.error / failed + non-2xx HTTP / WebSocket errors, allowlist
  fuzz.ts             generator, invariants, ddmin shrinker
  local.ts            fuzz, replay, check-prod; repro writer
adapters/app/         AppAdapter: login, seed, reset, openDoc, settle
adapters/editor/      EditorAdapter: ready, getState, load, validate, normalize
examples/demo-notes/  the example target app
fuzz.config.ts        baseURL, adapters, budgets, weights, avoid list, allowlist, macros, prodCheck
fuzz/flows/           recorded flows (JSON), loaded as commands
```
Runtime deps: Playwright only. Arg parsing is `node:util` `parseArgs`. TypeScript runs natively on Node ≥ 22.18 (type stripping).

## Porting to another repo
1. Copy `core/`, `bin/`, `tsconfig.json`; add `playwright` to dependencies.
2. Write `adapters/app/<app>.ts`. Prefer test-only HTTP endpoints for `login`/`seed`/`reset`, or saved
   Playwright `storageState` for SSO. `settle()` waits for your save indicator.
3. Pick or write `adapters/editor/<editor>.ts`: Tiptap/ProseMirror is included. For Lexical, Slate or Quill,
   write `validate()` from the registered node types (they have no native schema check). Expose the instance as
   `window.__EDITOR__` behind the build tool's dev flag (`import.meta.env.DEV`,
   `process.env.NODE_ENV !== 'production'`, or a server flag for template-rendered apps).
4. Write `fuzz.config.ts`: `baseURL`, `fuzz.doc`, `fuzz.editorTarget` (the editor's role+name), `fuzz.avoid`
   (logout, destructive actions), the `allowlist` for known noise, and `prodCheck` (build command, output dir, forbidden strings).
5. Copy `.github/workflows/fuzz.yml` and change the start-app step.

Node refuses to strip types inside `node_modules`, so vendor `core/` (as here) rather than installing it as a package,
or add a `tsc` build step if you publish it.
