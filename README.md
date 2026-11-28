# fz: stack-agnostic UI fuzzing harness

A token-cheap CLI that AI agents drive against a live web app, plus a seeded, parallel mechanical
fuzzer that runs the same commands in CI. Neither relies on hardcoded E2E scripts: targets come from the
live accessibility tree (role + accessible name, falling back to `data-testid`), so markup churn doesn't break anything.

```sh
npm i -D github:Cave99/cave-code && npx fz init --url http://localhost:3000   # in your app's repo
```
Or try it here:
```sh
npm install && npm run demo                     # example target on :5173 (Tiptap notes app)
node bin/fz.js login && node bin/fz.js seed && node bin/fz.js open-doc welcome
node bin/fz.js inspect
node bin/fz.js checks                            # named outcome checks: did the app do the RIGHT thing?
node bin/fz.js fuzz --steps 50 --seed 1 --runs 8 --workers 4
npm test                                         # unit tests for core
```
- **Agents:** [FUZZING.md](FUZZING.md). **The target app:** [FUZZING_DISCOVERY.md](FUZZING_DISCOVERY.md).
  **Original brief and decisions:** [initial-idea.md](initial-idea.md).

## What it checks
A green fuzz run means none of the checks below failed: nothing crashed, broke the page, leaked, lost data on reload,
or contradicted a declared outcome. It does **not** mean the app is correct beyond those checks. Declare the outcomes
users care about as `checks`. `fz config` and the first line of every `fz fuzz` say which checks are on, which are
off, and why.

| Invariant | When |
|---|---|
| `outcome`: a named check's `expect` lines (title kept after reload, row added, note listed...) | `fz checks`; mid-fuzz with `fuzz: true` |
| `no-errors`: uncaught exceptions, console errors, failed/non-2xx HTTP, WebSocket errors (allowlist applied) | every step, end |
| `editor-check`: schema validity, JSON round-trip, table rectangularity, selection bounds | every step |
| `layout`: page overflow, zero-size/occluded controls, broken images, clipped labels, WCAG contrast | on load, every step |
| `perf-*`: long tasks, CLS, action latency (per step); heap growth, save latency (per segment) | opt-in budgets |
| `overlay-hygiene`: Escape / outside click closes dialogs, listboxes, menus, tooltips; Tab isn't trapped | after dismissals |
| `undo-all` / `redo-all`: back to the initial state / head of history | end of each segment |
| `settle`, `round-trip`: the save completes; save → reload → equal (editor state, and `fuzz.persist` fields by user-visible state: text, checked, selected options, ARIA pressed/selected) | every N steps, end |
| `xss`: hostile input in any field executed script (canary payloads) | every step, after reloads |
| `actionability` (`--strict`): a visible target can't be clicked (covered, unstable) | every step |
| `lost-update` / `collab-converge` (`--collab`): two users on one doc; nobody loses work silently; both converge | end of run |

Every check can run at every viewport preset (`--viewport all`; defaults `desktop` 1280x800, `mobile` 375x812).

Every command runs under a watchdog (`fuzz.commandTimeout`, 20s): a browser call that never returns is reported,
not waited on forever. Network faults (`offline`, `http500`, `slow`) are fuzz actions too. The app must recover by itself. Form fields get
hostile input (injection, bidi, numeric edges, 20k-char pastes). `--navigation follow` fuzzes multi-page workflows.

## Layout
```
core/                 stack-agnostic, imports no app/editor code
  cli.ts              thin client (no Playwright import), --session routing, daemon autostart
  daemon.ts           one Chromium, many sessions (context + tenant each), per-session queues
  session.ts          every daemon command; also used in-process by fuzz workers
  spec.ts             command metadata -> --help / <cmd> --help / --help --json
  inspect.ts          AI ARIA snapshot -> terse list, semantic targets, diffs (iframes, shadow roots)
  errors.ts layout.ts perf.ts faults.ts quiesce.ts   signals: errors, visual sanity, perf, faults, determinism
  collab.ts           two users (sessions on one tenant) editing one doc: lost-update / convergence
  expect.ts           outcome assertions (`fz expect`, named checks)
  fuzz.ts             generator (rendezvous-hash picks), invariants, parallel ddmin
  local.ts init.ts    fuzz/replay/check-prod with a worker pool; `fz init`
adapters/app/http.ts  declarative AppAdapter (HTTP endpoints, shell commands, form or storageState login)
adapters/app/         demo-notes.ts: 10 lines of config on top of http.ts
adapters/editor/      tiptap.ts: ready, getState, load, validate, normalize
examples/demo-notes/  the example target (tenant-scoped test endpoints)
tests/                node:test unit tests (core logic, httpApp tenant forwarding)
vercel.json           disables Vercel Git deployments (the old Next.js app is gone; delete to re-enable)
```
Runtime dependency: Playwright only. Arg parsing is `node:util`. TypeScript runs natively on Node 22.18+;
Node 22.6–22.17 works through an automatic `--experimental-strip-types` re-exec.

## Porting to another repo
1. `npm i -D github:Cave99/cave-code` (builds to JS on install; runs on Node 22.6+), then `npx fz init --url <app>`.
   Your config imports `{ defineConfig, httpApp, tiptap } from 'fz'`. In a CommonJS package `init` writes
   `fuzz.config.mts` (ESM regardless of `"type"`). Vendoring `core/` + `adapters/` also works.
2. Fill in the generated `fuzz.config.ts` (it uses `httpApp`, so usually no adapter code):
   - **auth:** a test endpoint (`{ post: '/api/test/login' }`), a UI form (`{ form: {...} }`), or SSO/MFA via a
     saved session: log in once with the CLI, then `fz auth-save .fz/auth.json`, and use `{ storageState: '.fz/auth.json' }`.
   - **reset/seed:** HTTP endpoints or shell commands (`{ command: 'npm run db:reset' }`, with `FZ_TENANT` set).
   - **openDoc:** a URL pattern plus a role+name target that proves the page loaded. **settle:** your saved indicator.
   - Set `isolated: true` once reset/seed/login honour `{tenant}` (in the URL, body, `headers`, or every request
     via `tenantHeader: 'X-Tenant'`): that enables `--workers N`, parallel agent sessions and `--collab` on one
     backend. Without it, use `fuzz.workerBaseURLs` (one app instance per worker).
   - Multi-user: set `fuzz.collab.conflict` to the target your app shows on a conflict (e.g. `'alert'`), and scope
     an expected 409 with `allowlist: [{ ..., onlyIn: 'collab' }]`.
3. Editor: use `adapters/editor/tiptap.ts` (any ProseMirror/Tiptap app) or write one for Lexical, Slate or Quill.
   Those have no native schema check, so `validate()` should be derived from the registered node types. Expose the
   instance as `window.__EDITOR__` behind the build's dev flag. No editor? Omit `editor`; everything else still runs.
4. Write `checks` for the outcomes that matter, and list fields saved outside the editor in `fuzz.persist`.
   The expensive part of integration is usually the app side: a fast, reliable reset, fixtures, and per-worker isolation.
5. Set `fuzz.avoid` (logout, destructive actions), `allowlist`/`layout.allow` for known noise, `perf` budgets, and
   `prodCheck`. Copy `.github/workflows/fuzz.yml` and change the start-app step.

Installed, `fz` runs its compiled JS. In a source checkout it runs the TypeScript directly.
