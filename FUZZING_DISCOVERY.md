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

**Auth.** Cookie session (`sid`, HttpOnly). Password login: `POST /api/login` with `demo`/`demo-password`.
The cheapest reliable test path is `POST /api/test/login`, which sets the cookie with no password.
It exists only in dev or when `TEST_ENDPOINTS=1`. The app adapter calls it through the browser
context's request API, so the page shares the cookie jar. No SSO, magic link or MFA.

**Data.** In-memory store. `POST /api/test/reset` clears it and `POST /api/test/seed {docs:[...]}` loads fixtures
from `fixtures/*.json` (`{id, title, content}`). Both are dev/test-only. Restarting the server also resets everything.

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
(`Unsaved` → `Saving…` → `Saved`). Pending saves are flushed with a `keepalive` fetch on `pagehide`.
No server-side transform. The adapter's `settle()` waits for the status to read `Saved`.

**Noise / allowlist** (see `fuzz.config.ts`):
- `console` matching `[vite]`: dev-server chatter. Allowlisted defensively; it never fired in runs.
- `network` `net::ERR_ABORTED`: requests cancelled by the round-trip reload.
- Nothing else. The app makes no third-party requests and has no expected non-2xx responses.
  (401s before `login` are real and should surface.)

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
