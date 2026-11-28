# Initial idea

The original request that started this repo, and the architectural decisions made before building.

## Decisions

Answered before any code was written:

| Question | Decision |
|---|---|
| What happens to the existing repo (Next.js + Convex + Clerk app with a Tiptap notes editor)? | **Delete it and add a demo target.** Wipe the app. Build `core/` + `adapters/`, plus a tiny local Vite + Tiptap demo app under `examples/` as the reference target for CI and the injected-bug test. Fully self-contained, no external services. |
| How should CLI commands share browser state between calls? | **Daemon + thin client.** `fz start` launches a persistent browser server, and each command is a fast client call over a local socket. Refs stay valid between calls. |
| What does "flexible CLI creator for agents" mean? | **Config-defined macros**: apps declare custom commands in `fuzz.config.ts` that show up in `--help` and the fuzzer's action pool. **Recorded flows to commands**: an agent explores, then saves the last N actions as a reusable named command. (Not chosen: adapter-registered TypeScript commands, fixed spec CLI only.) |
| Default (non `--json`) output format? | **Terse, line-based.** One element per line (e.g. `e12 button "Bold" [tid=bold]`), short `ok` / error lines. JSON only with `--json`. Fewest tokens. |

Stated in the request itself:
- Delete everything in the repo and repurpose it as a flexible fuzzing system for web apps.
- Goals: small tokens, fast feedback.
- Inspired by poteto's talk: https://www.youtube.com/watch?v=O_zcc6Xl12g. The transcript couldn't be fetched from the build environment, which blocks YouTube and transcript sites.

## Initial prompt (verbatim)

> Delete everything in this repo. I want to repurpose for a flexible fuzzing system for webapps.
>
> It needs to support a flexible cli creator for agents and automated fuzzing. The goal is small tokens, fast feedback.
>
> Its inspired by poteto's talk here:
> https://www.youtube.com/watch?v=O_zcc6Xl12g
>
> Probably find a transcript of that first so you keep it in mind.
>
> Id love for you to ask me some architectural questions before you build please.
>
>
>
> # Task: Stack-Agnostic UI Fuzzing Harness
>
> ## End Goal
> Build a lightweight, low-maintenance fuzzing harness that catches subtle UI, state and integration bugs before release. It must run two ways: automatically in CI, and driven by AI agents exploring the live app. It must not depend on hardcoded E2E scripts that break when markup changes. Structure it as a reusable **core** plus small **per-app adapters**, so it can be ported to other repos with different stacks.
>
> ## Phase 0: Discover (no code yet)
> Inspect the repo and write `FUZZING_DISCOVERY.md` covering:
> - **Stack:** framework, rendering model (SPA / MPA / SSR+hydration), build tool, how dev vs prod builds are distinguished.
> - **Routes:** the main user flows and how to start the app locally.
> - **Auth:** the login mechanism (password, SSO/OAuth, magic link, MFA) and the cheapest reliable test path (test-only endpoint, seeded user, or saved Playwright `storageState`).
> - **Data:** how to seed and reset state (fixtures, migrations, API, DB script).
> - **Rich text editor:** which library (ProseMirror/Tiptap, Lexical, Slate, Quill, CKEditor, TinyMCE, custom contenteditable). Also: how it's mounted, whether it lives in an iframe or shadow DOM, its custom nodes/widgets (tables, dropdowns, hovers, mentions, embeds), its undo/history mechanism, and whether it's collaborative (Yjs or similar).
> - **Persistence:** the format saved (JSON, HTML, Markdown, CRDT updates), the save trigger (autosave, debounce, explicit), and any server-side transforms.
> - **Noise:** expected console warnings, third-party scripts, and expected non-2xx responses that should go in an allowlist.
> - **Accessibility baseline:** run a quick accessibility snapshot on 2–3 key pages. Note where roles or accessible names are missing; these limit `inspect` and should be fixed with `data-testid` where needed.
>
> Stop and flag blockers before building if any of these are true:
> - No local auth path exists.
> - No seed/reset path exists.
> - The editor instance isn't reachable without invasive changes.
>
> ## Architecture
> - **`core/`** (stack-agnostic): the CLI, `inspect`, `errors`, the fuzz loop, generic invariants, repro writer, JSON output. Must not import anything app- or editor-specific.
> - **`adapters/editor/<name>.ts`** implements:
>   - `getState(): JSON`
>   - `load(fixture: JSON): void`
>   - `validate(): { ok: boolean, errors: string[] }`
>   - `normalize(state): JSON`, which strips IDs, timestamps and attribute ordering so equality checks are meaningful.
>   - If the editor has no native schema check (e.g. Lexical, Slate, Quill), write a validator derived from the registered node types and extensions.
> - **`adapters/app/<name>.ts`** implements `login()`, `seed()`, `reset()`, `openDoc(id)`.
> - **`fuzz.config.(json|ts)`** holds: base URL, adapters to use, step budget, seed, action weights, error/network allowlist, fixtures directory.
>
> ## What to Build
>
> ### 1. CLI
> - **Primitives:** `goto`, `click`, `type`, `hover`, `press`, `screenshot`, `errors`.
>   - `errors` dumps uncaught exceptions, console errors, failed HTTP requests and WebSocket failures since the last call, minus allowlisted items.
> - **`inspect`:** returns a compact, token-efficient list of interactive elements with `role`, accessible name, `data-testid`, and a stable ref usable by other commands. Build it on Playwright's accessibility tree / ARIA snapshot. Traverse iframes and open shadow roots.
> - **Teleport commands:** `login`, `seed`, `reset`, `open-doc <id>`. Each delegates to the AppAdapter.
> - **Editor bridge:** `editor-state`, `editor-load <fixture.json>`, `editor-check`. Each delegates to the EditorAdapter through a dev/test-only `window.__EDITOR__` handle.
>
> ### 2. Mechanical Fuzzer
> - Runs seeded, reproducible random sequences of valid user actions against the live app. Actions include typing, clicks, keyboard navigation, selection changes, paste, table edits, custom dropdowns, hovers and undo/redo.
> - Picks targets from live `inspect` output each step, never from a static list.
> - Checks invariants after every step:
>   - No new errors from `errors`.
>   - `editor-check` passes.
>   - **Undo/redo:** undo-all returns to the normalized initial state, and redo-all returns to the normalized final state. Don't assert per-step undo counts, because history grouping is timing-dependent.
>   - **Round-trip:** save, wait for persistence to settle, reload, then `normalize(before) === normalize(after)`.
>   - **Overlay hygiene:** after `Escape` or an outside click, no open dialog/listbox/menu/tooltip remains, and focus is not trapped (Tab moves focus out).
> - On failure:
>   - Write `repro/<timestamp>/` containing the seed, the full action log as replayable CLI commands, the failing invariant, a screenshot, the editor state before and after, and the error dump.
>   - Then attempt to **shrink** the action log to a minimal sequence that still fails.
>   - Exit non-zero.
> - Provide `fuzz replay <repro-dir>` to re-run a repro deterministically.
>
> ### 3. Agentic Support
> - Every command supports `--json` with one consistent envelope: `{ ok, command, data, errors, screenshot? }`.
> - `--help` is short, machine-readable and lists every command with its arguments and an example.
> - `FUZZING.md` is an agent guide under 150 lines covering:
>   - The inspect → act → errors → check loop.
>   - How to explore flows semantically.
>   - How to write a repro.
>   - How to attach screenshots and repro steps to a PR.
>
> ## Constraints
> - Don't parse or generate the CLI from templates or markup.
> - Don't use CSS/XPath selectors. Use role + accessible name, falling back to `data-testid`. If an element can't be targeted either way, add a `data-testid` to the source and note it.
> - All interaction goes through real browser events (`click`, `hover`, `press`, `type`), including custom editor widgets. The bridge is only for state reads, fixture loading and validation; never mutate the doc through it during a fuzz run.
> - **`window.__EDITOR__` must not exist in production.** Gate it with the build tool's dev flag, or a server-side flag for template-rendered apps. Add a CI check that builds prod and fails if `__EDITOR__` appears in the output.
> - Keep core dependencies to Playwright plus at most one small CLI/arg library.
>
> ## Done When
> All of these are verified by actually running them, not assumed:
> - [ ] `FUZZING_DISCOVERY.md` is written.
> - [ ] Every CLI command works against the running local app, with and without `--json`.
> - [ ] `fuzz --steps 50 --seed <n>` completes. Running the same seed twice produces the same action log.
> - [ ] A deliberately injected bug (e.g. a widget that leaves its popover open, or an error thrown on table edit) gets caught, produces a repro, shrinks, exits non-zero, and replays successfully. Remove the bug afterwards.
> - [ ] The prod-bundle `__EDITOR__` check passes.
> - [ ] `FUZZING.md` and `--help` are in place.
>
> ## Final Report
> Report:
> - The commands you ran and their results.
> - Invariants that couldn't be enforced for this stack, and why.
> - Elements that `inspect` couldn't see.
> - Allowlisted noise.
> - Any real bugs found.
> - What porting to another repo would require: which adapters to write and which config to change.
