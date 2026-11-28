# Fuzzing discovery

The repo previously held a Next.js 16 + Convex + Clerk notes/projects app. It was
deleted on request and replaced by this harness. The harness targets
`examples/demo-notes`, a small app built to stand in for that one: same editor
family (Tiptap v3) and the same kinds of widgets. Everything below was
verified by running it unless marked otherwise. The last section covers the
old app for when the harness is ported back to it.

## Target: `examples/demo-notes`

**Stack.** Vanilla TypeScript SPA, Vite 7 build, Tiptap v3 (`@tiptap/core`, StarterKit,
TableKit, TaskList/TaskItem). Node `http` server (`server.mjs`) with no framework.
- Rendering: client-only SPA. No SSR, no hydration. Routes: `/login`, `/doc/:id`, and `/`, which redirects to the first doc.
- Dev vs prod: `node server.mjs --dev` mounts Vite in middleware mode (`import.meta.env.DEV === true`).
  `node server.mjs` serves `dist/` from `vite build` (`DEV` is folded to `false` and dead code is eliminated).

**Start locally.** `npm install`, then `npm run demo`, which serves dev mode on http://localhost:5173.

**Main flows.** Sign in, then open a note. From there: edit the title (autosave), edit the body
(marks, headings, lists, task lists, tables), use the Block-type dropdown, the `/` slash menu,
the Link dialog and the Help tooltip, create a note, switch notes, and log out.

**Auth.** Cookie session (`sid`, HttpOnly). Password login: `POST /api/login` with `demo`/`demo-password`
(tenant `default`). The cheapest reliable test path is `POST /api/test/login {tenant}`, which sets a cookie bound
to that tenant with no password. It exists only in dev or when `TEST_ENDPOINTS=1`. The adapter (`httpApp`) calls
it through the browser context's request API, so the page shares the cookie jar. The UI form path and the saved
`storageState` path (`fz auth-save`) were both verified too. No SSO, magic link or MFA.

**Data.** In-memory store, **scoped per tenant**. `POST /api/test/reset {tenant}` clears one tenant and
`POST /api/test/seed {docs:[...], tenant}` loads fixtures from `fixtures/*.json` (`{id, title, content}`). Both
are dev/test-only. Each CLI session and each fuzz worker uses its own tenant, so parallel runs never race on data
(the adapter declares `isolated: true`). Restarting the server resets everything.

**Rich text editor.**
- Library: Tiptap v3, which is ProseMirror underneath. Mounted with `new Editor({element})` into a plain div.
  No iframe and no shadow DOM. The editor root gets `role=textbox aria-label="Note body" aria-multiline`.
- Custom widgets: toolbar (toggle buttons with `aria-pressed`, table buttons disabled via `editor.can()`),
  Block-type dropdown (custom `listbox`), `/` slash menu (`listbox` positioned at the caret, keys handled by
  a high-priority keymap), Link dialog (custom modal `dialog` with a focus trap), Help `tooltip`.
- Tables: TableKit with resizing off. Merge, add and delete of rows and columns.
- Undo: ProseMirror history from StarterKit (`UndoRedo`). It's not collaborative: no Yjs.
- Bridge: `window.__EDITOR__` is the Tiptap `Editor`, set only under `if (import.meta.env.DEV)`.

**Persistence.** The editor's `getJSON()` (ProseMirror JSON) plus the title, sent as
`PUT /api/docs/:id` and autosaved with a 300ms debounce. Status shows in `role=status`
(`Unsaved` → `Saving…` → `Saved`, or `Offline, retrying…` / `Save failed, retrying…`). Failed saves stay
dirty and retry with capped backoff (500ms → 2s) and on the `online` event. Pending saves are flushed with a
`keepalive` fetch on `pagehide`. No server-side transform. `settle()` waits for the status to read `Saved`.

**Noise / allowlist** (see `fuzz.config.ts`):
- `console` matching `[vite]`: dev-server chatter. Allowlisted defensively; it never fired in runs.
- `network` `net::ERR_ABORTED`: requests cancelled by the round-trip reload.
- `network` `PUT 409 …/api/docs/` and its console twin, **only in multi-user runs** (`onlyIn: 'collab'`): a stale
  save rejected by design. In a single-user run a 409 is a real bug and still fails.
- Nothing else. The app makes no third-party requests. (401s before `login` are real and should surface.)

**Accessibility baseline** (`fz inspect --all`, on `/login`, `/doc/welcome` and the Link dialog):
- All controls have roles and accessible names: form fields, toolbar buttons, the dropdown,
  options, dialog fields, and task checkboxes ("Task item checkbox for …").
- Gaps that limit `inspect`. These are structural, so no `data-testid` was needed:
  - Editor content (`paragraph`, `listitem`, `cell`, `strong`) has no accessible names, so it can
    only be targeted by position (`paragraph #5`). Those targets are deterministic for a fixed seed,
    but fragile across fixture edits.
  - Empty table cells are nameless (`cell #3`).
  - The sidebar `<li>` wrappers are `listitem`, which is why `fuzz.extraClickRoles` only applies
    inside the editor.
- No elements needed a `data-testid`, and no clickable-but-unnamed elements were found.
- `fz layout` on all three pages: clean after the contrast fix.

**Bugs the harness found in this app (all fixed, each with a shrunk repro):**
1. Link dialog stuck open after clicking its heading and pressing Escape: the key handler was scoped to the dialog (overlay-hygiene).
2. Edits lost when navigating within the 300ms autosave debounce: no flush on `pagehide`.
3. Redo with an empty editor history fell through to Chrome's native undo, editing the Title field and stealing focus (undo-all).
4. Unhandled rejection on the 401 redirect.
5. Save status text `#888` on white: 3.54:1 contrast, below WCAG AA 4.5:1 (layout/contrast).
6. Offline or 5xx save: an unhandled `Failed to fetch`; one failed save left a rejected promise that broke every later
   save; a 5xx was treated as success, and edits were lost on reload (no-errors/settle, via `fault`).
7. Silent lost updates between two users/tabs: last write won with no warning (lost-update, `--collab`). Fixed with
   optimistic concurrency: docs carry a `version`, stale saves get 409, and the app shows a `role=alert` conflict
   banner with "Load latest version" and stops autosaving.
8. At 375px the page was 556px wide (fixed 200px sidebar, toolbar, title). Then a nested table widened it again,
   because a flex item's `min-width: auto` grows to its content (layout/overflow, `--viewport mobile`).
9. A 20,000-character unbroken string (pasted into a table cell, or a long title) stretched the page to 168,958px:
   the editor and sidebar had no `overflow-wrap` (layout/overflow, via the hostile-input corpus).
Minor, not fixed: the Block-type listbox highlights "Paragraph" even when the block is a heading.

**Outcome checks** (`fuzz.config.ts` → `checks`, run by `fz checks`): `title-persists`, `task-toggle-persists`,
`pin-persists`, `add-row-persists`, `new-note-listed`. `fuzz.persist` covers the Title and the "Pinned" checkbox by
state: a server that dropped the checkbox once passed (its `value` is "on" either way) and now fails round-trip with
`$.fields.checkbox "Pinned".checked: true -> false`, shrunk to one click. The title lives outside the editor JSON, so before `fuzz.persist` and these
checks, a server that acknowledged saves but dropped title changes passed every fuzz run. It now fails both
`fz checks` (expected "Quarterly plan", got "Welcome") and the fuzzer's round-trip (`$.fields.textbox "Title"`).

**Blockers:** none. Local auth exists, seed/reset exist, and the editor is reachable through a gated handle.

## The deleted app (for porting back; from the file listing only, never run)
- Next.js 16 App Router (`src/app`, `(authenticated)` route group), so SSR plus hydration.
  `next dev` vs `next build` is the dev/prod split, and `process.env.NODE_ENV` is the gate.
- Auth: Clerk (`@clerk/nextjs`, `middleware.ts`, `sign-in/[[...sign-in]]`). Cheapest test path: Clerk testing
  tokens, or a saved Playwright `storageState` for a seeded test user. Neither exists yet, so this was a **blocker**.
- Data: Convex (`convex/schema.ts`, `notes.ts`). It has no seed/reset script, so a dev-only Convex mutation
  would be needed (`convex run testing:reset`). This was also a **blocker**.
- Editor: Tiptap v3 React (`@tiptap/react`) with table, task list, code-block-lowlight, bubble and floating
  menus, a slash menu (`SlashCommandMenu.tsx`) and a `SaveStatus.tsx` component. The same `adapters/editor/tiptap.ts`
  applies. It needs `window.__EDITOR__ = editor` in `NoteEditor.tsx` behind `process.env.NODE_ENV !== 'production'`.
