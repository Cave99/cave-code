# fz: stack-agnostic UI fuzzing harness

A token-cheap CLI that AI agents drive against a live web app, plus a seeded, parallel mechanical
fuzzer that runs the same commands in CI. Neither relies on hardcoded E2E scripts: targets come from the
live accessibility tree (role + accessible name, falling back to `data-testid`), so markup churn doesn't break anything.

```sh
npm i -D github:Cave99/cave-code && npx fz init --url http://localhost:3000   # in your app's repo
npx fz doctor                                    # walks the setup and prints a fix for each problem
```
**Self-contained:** fz ships its own Chromium (Chrome for Testing headless shell 153.0.8010.12, the build Playwright
1.63 pins) in `vendor/chromium/linux-x64/` as two brotli chunks (79MB). It unpacks on first use with
pure Node (about 3s, no `playwright install`, no download, no system `tar`/`xz`). The OS still has to provide
Chromium's shared libraries (`fz doctor` lists any that are missing; `deb.deps` names them). macOS, Windows and Linux
arm64 fall back to Playwright's own browser until a bundle for that platform is added
(`node scripts/vendor-chromium.mjs <dir>`). Firefox/WebKit (`--browser`, exercised in CI by the `engines` job) and
headed runs use `npx playwright install`. **Lean install:** CI that already manages browsers can use the package
without the bundle (`npm run pack:lean` -> `fz-lean-<v>.tgz`, ~0.1MB); fz then launches Playwright's Chromium or
`FZ_CHROMIUM`.

Or try it here:
```sh
npm install
node examples/reference-shop/server.mjs &        # multi-route shop on :5180 (no deps, no build)
cd examples/reference-shop
node ../../bin/fz.js doctor                      # browser, config, app, teleports, saved signal, oracles
node ../../bin/fz.js checks --viewport all       # scripted outcomes
node ../../bin/fz.js fuzz --runs 8 --seed 1      # invariants everywhere + what it reached and asserted
BUGS=discount PORT=5181 node server.mjs &        # a planted defect (see bench/), then SHOP_URL=http://localhost:5181 fz ...
cd ../.. && npm run demo                         # the editor example on :5173 (Tiptap notes app)
npm test                                         # unit tests for core
```
- **Agents:** [FUZZING.md](FUZZING.md). **The target app:** [FUZZING_DISCOVERY.md](FUZZING_DISCOVERY.md).
  **Original brief and decisions:** [initial-idea.md](initial-idea.md).

## What it checks, and what it reached
A green fuzz run means none of the checks below failed: nothing crashed, broke the page, leaked, lost data on reload,
or contradicted a declared rule or outcome. It does **not** mean the app is correct beyond those checks. Declare the
business rules users care about as `invariants` (asserted wherever they apply) and journeys as `checks`.
`fz config` and the first line of every `fz fuzz` say which checks are on, which are off, and why.

Every run ends with what it **actually exercised**: routes, `milestones` reached per run, how often each invariant was
asserted (and which were **never** asserted), which checks ran, app states seen, why steps were skipped, and the same
broken down per configuration (viewport x browser x **profile**). Merged across workers, seeds and CI shards
(`fz coverage .fz/cov-*.json`). `--require` fails a green run that never got there, in aggregate
(`milestone:review,invariant:totals-add-up>=3`) or as one condition that must hold **in a single run** of a given
configuration: `'[viewport=mobile,profile=returning]milestone:confirmed+invariant:final-total@confirmed'` = a
returning customer reached confirmation on mobile and the final-total rule was checked *on that page*.

**Profiles** (`profiles: { returning: { setup: ['place-past-order'] } }`, `--profile all`) make roles and account
states a fuzzing and coverage dimension; login sees `{profile}`. **App states** (`states: async (h) => [...]`) record
what controls alone don't show (account tier, pending jobs) as coverage and corpus novelty.

Seeds can start from a **corpus** of action prefixes that first reached a new route, UI state, app state or milestone
(`fuzz.guided`), so more seeds buy depth instead of re-exploring the start page. The corpus is versioned and records
its provenance; CI restores the one a trusted main/nightly run saved into PR runs (`actions/cache`, see the workflow).
Each run reports how many replayed prefixes still ran cleanly, prunes stale ones (`fz corpus`), and splits time into
prefix replay vs exploring. A prefix counts toward `--steps`. `--budget 5m` time-boxes a run.
```
coverage: 16 runs, 568 actions, 4 routes, desktop/chromium mobile/chromium
  routes: /cart 344, /products 126, /checkout/review 34, /orders/:id 6
  milestones: cart 16/16, coupon 10/16, review 14/16, confirmed 4/16
  asserted: totals-add-up 304, coupon-is-20-percent 110
```
Detection on planted defects at matched budgets, against a happy-path test and a 32-scenario parameterized
Playwright suite: [bench/RESULTS.md](bench/RESULTS.md).

| Invariant | When |
|---|---|
| `state`: a business rule (`invariants`: "total = subtotal - discount" on any page showing a total) | every step where its `when`/`route` applies |
| `outcome`: a named check's `expect` lines (title kept after reload, row added, note listed...) | `fz checks`; mid-fuzz with `fuzz: true` |
| `no-errors`: uncaught exceptions, console errors, failed/non-2xx HTTP, WebSocket errors (allowlist applied) | every step, end |
| `editor-check`: schema validity, JSON round-trip, table rectangularity, selection bounds | every step |
| `layout`: page overflow, zero-size/occluded controls, broken images, clipped labels, WCAG contrast | on load, every step |
| `perf-*`: long tasks, CLS, action latency (per step); heap growth, save latency (per segment) | opt-in budgets |
| `overlay-hygiene`: Escape / outside click closes dialogs, listboxes, menus, tooltips; Tab isn't trapped | after dismissals |
| `undo-all` / `redo-all`: back to the initial state / head of history | end of each segment |
| `settle`, `round-trip`: the save completes; save → reload → equal (editor state and `fuzz.persist` fields) | every N steps, end |
| `xss`: hostile input in any field executed script (canary payloads) | every step, after reloads |
| `actionability` (`--strict`): a visible target can't be clicked (covered, unstable) | every step |
| `lost-update` / `collab-converge` (`--collab`): two users on one doc; nobody loses work silently; both converge | end of run |

Every check can run at every viewport preset (`--viewport all`; defaults `desktop` 1280x800, `mobile` 375x812)
and in Firefox/WebKit (`--browser all`, after `npx playwright install firefox webkit`).

A failure is identified by its invariant **and** what failed (the check or expect line, the state rule, the diff path,
the normalized layout/error message), so shrinking and replay keep *that* bug rather than any bug of the same
category. Before reporting, the failure is replayed `--confirm N` times (default 2): `stable 2/2` or
`FLAKY 1/2` (`--flaky warn` lets CI pass flaky ones with a warning annotation). `--junit file` writes JUnit XML;
under GitHub Actions failures become `::error` annotations. `fz export <repro>` turns a finding into a
`@playwright/test` spec for your existing suite.

Network faults (`offline`, `http500`, `slow`) are fuzz actions too. The app must recover by itself. Form fields get
hostile input (injection, bidi, numeric edges, 20k-char pastes). `--navigation follow` fuzzes multi-page workflows.

## Layout
```
core/                 stack-agnostic, imports no app/editor code
  browser.ts          bundled Chromium: pure-Node brotli + tar unpack, hash check, engine choice
  cli.ts              thin client (no Playwright import), --session routing, daemon autostart
  daemon.ts           one Chromium, many sessions (context + tenant each), per-session queues
  session.ts          every daemon command; also used in-process by fuzz workers
  spec.ts             command metadata -> --help / <cmd> --help / --help --json
  inspect.ts          AI ARIA snapshot -> terse list, semantic targets, diffs (iframes, shadow roots)
  errors.ts layout.ts perf.ts faults.ts quiesce.ts   signals: errors, visual sanity, perf, faults, determinism
  collab.ts           two users (sessions on one tenant) editing one doc: lost-update / convergence
  expect.ts           outcome assertions (`fz expect`, named checks)
  fuzz.ts             generator (rendezvous-hash picks), invariants, bug identity, parallel ddmin
  state.ts            state invariants, milestones, coverage features (route + UI signature)
  coverage.ts corpus.ts   what runs reached (merge, report, --require); guided-fuzzing corpus
  local.ts init.ts    fuzz/checks/replay/coverage with a worker pool; `fz init`
  doctor.ts           `fz doctor`: the integration, step by step, with fixes
  export.ts playwright.ts   `fz export` -> @playwright/test spec; its `fzFixture` runtime ('fz/playwright')
  report.ts           JUnit XML, GitHub annotations
adapters/app/http.ts  declarative AppAdapter (HTTP endpoints, shell commands, form or storageState login)
adapters/app/         demo-notes.ts: 10 lines of config on top of http.ts
adapters/editor/      tiptap.ts (ProseMirror handle); contenteditable.ts (any contenteditable, read from the DOM)
examples/demo-notes/  editor example target (tenant-scoped test endpoints)
examples/reference-shop/  multi-route shop, no deps: invariants, milestones, checks with prerequisites, planted bugs
bench/                detection benchmark at matched budgets: planted defects; fz vs happy-path and parameterized suites
vendor/chromium/      the bundled browser (scripts/vendor-chromium.mjs refreshes it)
tests/                node:test unit tests (core logic, httpApp tenant forwarding, CJS config loading)
vercel.json           disables Vercel Git deployments (the old Next.js app is gone; delete to re-enable)
```
Runtime dependency: Playwright only (the library; its browser downloads are not needed). Arg parsing is `node:util`. TypeScript runs natively on Node 22.18+;
Node 22.6–22.17 works through an automatic `--experimental-strip-types` re-exec.

## Porting to another repo
1. `npm i -D github:Cave99/cave-code` (builds to JS on install; runs on Node 22.6+), then `npx fz init --url <app>`
   (`--editor tiptap|contenteditable` for a rich-text editor). It writes `fuzz.config.mts`, which loads as ESM in
   CommonJS and ESM projects alike, and imports `{ defineConfig, httpApp } from 'fz'`. Vendoring `core/` + `adapters/` also works.
   Then `npx fz doctor` until it says ready.
2. Fill in the generated `fuzz.config.mts` (it uses `httpApp`, so usually no adapter code):
   - **auth:** a test endpoint (`{ post: '/api/test/login' }`), a UI form (`{ form: {...} }`), or SSO/MFA via a
     saved session: log in once with the CLI, then `fz auth-save .fz/auth.json`, and use `{ storageState: '.fz/auth.json' }`.
   - **reset/seed:** HTTP endpoints or shell commands (`{ command: 'npm run db:reset' }`, with `FZ_TENANT` set).
   - **start** (or **openDoc** for document apps): a URL pattern plus a role+name target that proves the page
     loaded. **settle:** your saved indicator, or `{ networkIdle: true }`.
   - Set `isolated: true` once reset/seed/login honour `{tenant}` (in the URL, body, `headers`, or every request
     via `tenantHeader: 'X-Tenant'`): that enables `--workers N`, parallel agent sessions and `--collab` on one
     backend. Without it, use `fuzz.workerBaseURLs` (one app instance per worker).
   - Multi-user: set `fuzz.collab.conflict` to the target your app shows on a conflict (e.g. `'alert'`), and scope
     an expected 409 with `allowlist: [{ ..., onlyIn: 'collab' }]`.
3. Editor: `tiptap()` for ProseMirror/Tiptap (expose the instance as `window.__EDITOR__` behind the dev flag), or
   `contentEditable({ target: 'textbox "Body"' })` for any other contenteditable editor (Lexical, Slate, Quill...):
   state comes from the DOM, no handle needed. No editor? Omit `editor`; everything else still runs. Values that are
   not plain fields (canvas, custom widgets) go in `fuzz.persist` as `{ name, get: (page) => ... }`.
4. Write `invariants` for the business rules that matter (they run wherever they apply, so the fuzzer's own
   journeys get checked), `milestones` for the states coverage must reach, and `checks` for scripted journeys
   (`requires: ['add-to-cart']` runs prerequisite flows first). List fields saved outside the editor in `fuzz.persist`.
   The expensive part of integration is usually the app side: a fast, reliable reset, fixtures, and per-worker isolation.
5. Set `fuzz.avoid` (logout, destructive actions; always honoured), `fuzz.stay` (links and buttons that leave the
   page under test: skipped unless `--navigation follow`), `allowlist`/`layout.allow` for known noise, `perf`
   budgets, and `prodCheck`. Copy `.github/workflows/fuzz.yml` and change the start-app step.

Installed, `fz` runs its compiled JS. In a source checkout it runs the TypeScript directly.
