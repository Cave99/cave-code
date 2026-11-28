import { Editor, Extension } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { TableKit } from '@tiptap/extension-table';
import { TaskList, TaskItem } from '@tiptap/extension-list';
import './style.css';

const app = document.getElementById('app')!;

function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...kids: (Node | string)[]) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  el.append(...kids);
  return el;
}
async function api(path: string, init?: RequestInit) {
  const res = await fetch(path, { headers: { 'content-type': 'application/json' }, ...init });
  // Redirecting; never settle so callers don't surface an unhandled rejection.
  if (res.status === 401) { location.href = '/login'; return new Promise(() => {}); }
  // A 5xx must not look like success (found by fz fault http500: "Saved" while nothing was saved).
  if (!res.ok && res.status !== 404) throw Object.assign(new Error(`HTTP ${res.status} for ${path}`), { status: res.status });
  return res.json();
}

// ---------- login ----------
function renderLogin() {
  const user = h('input', { 'aria-label': 'Username', name: 'username', autocomplete: 'username' });
  const pass = h('input', { 'aria-label': 'Password', name: 'password', type: 'password' });
  const err = h('p', { role: 'alert' });
  const form = h('form', { 'aria-label': 'Sign in' }, h('h1', {}, 'Demo Notes'), user, pass, h('button', { type: 'submit' }, 'Sign in'), err);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const res = await fetch('/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: user.value, password: pass.value }) });
    if (res.ok) location.href = '/'; else err.textContent = 'Wrong username or password';
  });
  app.replaceChildren(h('main', { class: 'login' }, form));
}

// ---------- overlays ----------
function makeListbox(label: string, items: { label: string; run: () => void }[], anchor: HTMLElement, onClose: () => void) {
  const list = h('ul', { role: 'listbox', 'aria-label': label, class: 'popover', tabindex: '-1' });
  let active = 0;
  const opts = items.map((it, i) => {
    const li = h('li', { role: 'option', id: `${label.replace(/\W/g, '')}-${i}`, 'aria-selected': 'false' }, it.label);
    li.addEventListener('mousedown', (e) => e.preventDefault());
    li.addEventListener('click', () => { close(); it.run(); });
    list.append(li);
    return li;
  });
  function paint() {
    opts.forEach((o, i) => o.setAttribute('aria-selected', String(i === active)));
    list.setAttribute('aria-activedescendant', opts[active]?.id ?? '');
  }
  function move(d: number) { active = (active + d + opts.length) % opts.length; paint(); }
  function choose() { const it = items[active]; close(); it?.run(); }
  function close() { list.remove(); document.removeEventListener('mousedown', outside, true); onClose(); }
  function outside(e: MouseEvent) { if (!list.contains(e.target as Node) && !anchor.contains(e.target as Node)) close(); }
  const r = anchor.getBoundingClientRect();
  list.style.left = `${r.left}px`;
  list.style.top = `${r.bottom + 4}px`;
  document.body.append(list);
  document.addEventListener('mousedown', outside, true);
  paint();
  return { el: list, move, choose, close };
}

// ---------- doc page ----------
async function renderDoc(id: string) {
  const [docs, doc] = await Promise.all([api('/api/docs'), api(`/api/docs/${id}`)]);
  if (doc.error) { app.replaceChildren(h('main', {}, h('p', { role: 'alert' }, `Note "${id}" not found`))); return; }

  const nav = h('nav', { 'aria-label': 'Notes' });
  const list = h('ul');
  for (const d of docs) list.append(h('li', {}, h('a', { href: `/doc/${d.id}`, ...(d.id === id ? { 'aria-current': 'page' } : {}) }, d.title || 'Untitled')));
  // Nav actions handle network failure too (found by fz fault offline + keyboard: Enter on "Log out").
  const navError = h('p', { role: 'alert', class: 'nav-error' });
  const newBtn = h('button', {}, 'New note');
  newBtn.addEventListener('click', async () => {
    try { const { id } = await api('/api/docs', { method: 'POST' }); location.href = `/doc/${id}`; }
    catch { navError.textContent = "Couldn't create a note. Check your connection."; }
  });
  const logout = h('button', {}, 'Log out');
  logout.addEventListener('click', async () => {
    await fetch('/api/logout', { method: 'POST' }).catch(() => {}); // leaving anyway; the cookie expires server-side
    location.href = '/login';
  });
  nav.append(h('h2', {}, 'Notes'), list, newBtn, logout, navError);

  const title = h('input', { 'aria-label': 'Title', value: doc.title });
  const pin = h('input', { type: 'checkbox' });
  pin.checked = !!doc.pinned;
  const pinLabel = h('label', { class: 'pin' }, pin, 'Pinned');
  const status = h('span', { role: 'status', class: 'status' }, 'Saved');
  let version: number = doc.version;
  let conflicted = false;
  const banner = h('div', { class: 'conflict', hidden: '' });
  const toolbar = h('div', { role: 'toolbar', 'aria-label': 'Formatting' });
  const mount = h('div', { class: 'editor' });
  app.replaceChildren(nav, h('main', {}, h('header', {}, title, pinLabel, status), banner, toolbar, mount));
  function showConflict() {
    conflicted = true;
    clearTimeout(timer);
    clearTimeout(retryTimer);
    status.textContent = 'Not saved';
    const reload = h('button', { type: 'button' }, 'Load latest version');
    reload.addEventListener('click', () => location.reload());
    banner.replaceChildren(h('p', { role: 'alert' }, 'This note was changed somewhere else. Your latest edits are not saved.'), reload);
    banner.hidden = false;
  }

  // --- save (debounced autosave) ---
  let timer: ReturnType<typeof setTimeout> | undefined;
  let inflight: Promise<unknown> | null = null;
  let dirty = false;
  function scheduleSave() {
    dirty = true;
    if (conflicted) return; // never overwrite someone else's newer version
    status.textContent = 'Unsaved';
    clearTimeout(timer);
    timer = setTimeout(save, 300);
  }
  // Failed saves keep the edit dirty and retry with capped backoff. Previously a single
  // failed request left a rejected `inflight` promise that broke every later save, and
  // surfaced as an unhandled rejection (found by fz fault offline).
  let retryDelay = 0;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  async function save() {
    if (inflight) await inflight.catch(() => {});
    if (!dirty) return;
    dirty = false;
    status.textContent = 'Saving…';
    inflight = api(`/api/docs/${id}`, { method: 'PUT', body: JSON.stringify({ title: title.value, pinned: pin.checked, content: editor.getJSON(), baseVersion: version }) });
    try {
      const r = (await inflight) as { version: number };
      version = r.version;
      retryDelay = 0;
      if (!dirty) status.textContent = 'Saved';
    } catch (e) {
      if ((e as { status?: number }).status === 409) { dirty = true; showConflict(); return; }
      dirty = true;
      retryDelay = Math.min(retryDelay ? retryDelay * 2 : 500, 2000);
      status.textContent = navigator.onLine ? 'Save failed, retrying…' : 'Offline, retrying…';
      clearTimeout(retryTimer);
      retryTimer = setTimeout(save, retryDelay);
    } finally {
      inflight = null;
    }
  }
  window.addEventListener('online', () => { if (dirty && !conflicted) { clearTimeout(retryTimer); save(); } });
  title.addEventListener('input', scheduleSave);
  pin.addEventListener('change', scheduleSave);
  // Flush a pending debounced save when leaving the page; otherwise edits made
  // within the debounce window are silently lost (found while triaging fz seed 30).
  window.addEventListener('pagehide', () => {
    if (!dirty || conflicted) return;
    clearTimeout(timer);
    fetch(`/api/docs/${id}`, { method: 'PUT', keepalive: true, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ title: title.value, pinned: pin.checked, content: editor.getJSON(), baseVersion: version }) });
  });

  // --- slash command menu ---
  let slash: ReturnType<typeof makeListbox> | null = null;
  const slashItems = () => [
    { label: 'Heading 1', run: () => editor.chain().focus().setNode('heading', { level: 1 }).run() },
    { label: 'Heading 2', run: () => editor.chain().focus().setNode('heading', { level: 2 }).run() },
    { label: 'Bullet list', run: () => editor.chain().focus().toggleBulletList().run() },
    { label: 'Task list', run: () => editor.chain().focus().toggleTaskList().run() },
    { label: 'Quote', run: () => editor.chain().focus().toggleBlockquote().run() },
    { label: 'Table', run: () => editor.chain().focus().insertTable({ rows: 2, cols: 2, withHeaderRow: true }).run() },
  ].map((it) => ({ label: it.label, run: () => { deleteSlash(); it.run(); } }));
  function slashRange() {
    const { $from, empty } = editor.state.selection;
    if (!empty || $from.parent.type.name !== 'paragraph') return null;
    const text = $from.parent.textContent;
    if (!/^\/\w*$/.test(text) || $from.parentOffset !== text.length) return null;
    return { from: $from.start(), to: $from.end() };
  }
  function deleteSlash() { const r = slashRange(); if (r) editor.chain().focus().deleteRange(r).run(); }
  function syncSlash() {
    const r = slashRange();
    if (r && !slash) {
      const anchor = h('span');
      const c = editor.view.coordsAtPos(r.to);
      Object.assign(anchor.style, { position: 'fixed', left: `${c.left}px`, top: `${c.top}px`, height: `${c.bottom - c.top}px`, width: '1px' });
      document.body.append(anchor);
      slash = makeListbox('Commands', slashItems(), anchor, () => { anchor.remove(); slash = null; });
    } else if (!r && slash) slash.close();
  }
  const SlashKeys = Extension.create({
    name: 'slashKeys',
    priority: 1000,
    addKeyboardShortcuts() {
      const when = (fn: () => void) => () => { if (!slash) return false; fn(); return true; };
      return {
        ArrowDown: when(() => slash!.move(1)),
        ArrowUp: when(() => slash!.move(-1)),
        Enter: when(() => slash!.choose()),
        Escape: when(() => slash!.close()),
        // Always claim undo/redo, even with empty history. Returning false lets the
        // browser's per-document native undo run, which re-applies Title input edits
        // and moves focus there (found by fz fuzz seed 39).
        'Mod-z': () => { editor.commands.undo(); return true; },
        'Mod-Shift-z': () => { editor.commands.redo(); return true; },
        'Mod-y': () => { editor.commands.redo(); return true; },
      };
    },
  });

  const editor = new Editor({
    element: mount,
    extensions: [StarterKit.configure({ link: { openOnClick: false } }), TableKit.configure({ table: { resizable: false } }), TaskList, TaskItem.configure({ nested: true }), SlashKeys],
    content: doc.content,
    editorProps: { attributes: { role: 'textbox', 'aria-label': 'Note body', 'aria-multiline': 'true' } },
    onUpdate: () => { scheduleSave(); syncSlash(); paintToolbar(); },
    onSelectionUpdate: () => { syncSlash(); paintToolbar(); },
  });
  // Dev/test-only bridge for the fuzz harness. Vite folds import.meta.env.DEV
  // to false in prod builds, so this branch (and the name) is eliminated.
  if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__EDITOR__ = editor;

  // --- toolbar ---
  type Btn = { label: string; run: () => void; active?: () => boolean; can?: () => boolean };
  const buttons: Btn[] = [
    { label: 'Bold', run: () => editor.chain().focus().toggleBold().run(), active: () => editor.isActive('bold') },
    { label: 'Italic', run: () => editor.chain().focus().toggleItalic().run(), active: () => editor.isActive('italic') },
    { label: 'Strikethrough', run: () => editor.chain().focus().toggleStrike().run(), active: () => editor.isActive('strike') },
    { label: 'Inline code', run: () => editor.chain().focus().toggleCode().run(), active: () => editor.isActive('code') },
    { label: 'Bullet list', run: () => editor.chain().focus().toggleBulletList().run(), active: () => editor.isActive('bulletList') },
    { label: 'Numbered list', run: () => editor.chain().focus().toggleOrderedList().run(), active: () => editor.isActive('orderedList') },
    { label: 'Task list', run: () => editor.chain().focus().toggleTaskList().run(), active: () => editor.isActive('taskList') },
    { label: 'Insert table', run: () => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run() },
    { label: 'Add row', run: () => editor.chain().focus().addRowAfter().run(), can: () => editor.can().addRowAfter() },
    { label: 'Add column', run: () => editor.chain().focus().addColumnAfter().run(), can: () => editor.can().addColumnAfter() },
    { label: 'Delete row', run: () => editor.chain().focus().deleteRow().run(), can: () => editor.can().deleteRow() },
    { label: 'Delete column', run: () => editor.chain().focus().deleteColumn().run(), can: () => editor.can().deleteColumn() },
    { label: 'Merge cells', run: () => editor.chain().focus().mergeCells().run(), can: () => editor.can().mergeCells() },
    { label: 'Delete table', run: () => editor.chain().focus().deleteTable().run(), can: () => editor.can().deleteTable() },
    { label: 'Undo', run: () => editor.chain().focus().undo().run(), can: () => editor.can().undo() },
    { label: 'Redo', run: () => editor.chain().focus().redo().run(), can: () => editor.can().redo() },
  ];
  const btnEls = buttons.map((b) => {
    const el = h('button', { type: 'button' }, b.label);
    el.addEventListener('mousedown', (e) => e.preventDefault()); // keep editor selection
    el.addEventListener('click', b.run);
    return el;
  });

  // Block type dropdown (custom listbox)
  const blockBtn = h('button', { type: 'button', 'aria-label': 'Block type', 'aria-haspopup': 'listbox', 'aria-expanded': 'false' }, 'Paragraph ▾');
  let blockMenu: ReturnType<typeof makeListbox> | null = null;
  const blockTypes = [
    { label: 'Paragraph', run: () => editor.chain().focus().setParagraph().run() },
    { label: 'Heading 1', run: () => editor.chain().focus().setNode('heading', { level: 1 }).run() },
    { label: 'Heading 2', run: () => editor.chain().focus().setNode('heading', { level: 2 }).run() },
    { label: 'Quote', run: () => editor.chain().focus().toggleBlockquote().run() },
    { label: 'Code block', run: () => editor.chain().focus().toggleCodeBlock().run() },
  ];
  blockBtn.addEventListener('mousedown', (e) => e.preventDefault());
  blockBtn.addEventListener('click', () => {
    if (blockMenu) { blockMenu.close(); return; }
    blockBtn.setAttribute('aria-expanded', 'true');
    blockMenu = makeListbox('Block types', blockTypes, blockBtn, () => { blockMenu = null; blockBtn.setAttribute('aria-expanded', 'false'); });
    blockMenu.el.focus();
  });
  document.addEventListener('keydown', (e) => {
    if (!blockMenu) return;
    if (e.key === 'ArrowDown') { blockMenu.move(1); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { blockMenu.move(-1); e.preventDefault(); }
    else if (e.key === 'Enter') { blockMenu.choose(); e.preventDefault(); }
    else if (e.key === 'Escape') { blockMenu.close(); blockBtn.focus(); e.preventDefault(); }
  });

  // Link dialog (modal, traps focus while open, restores focus on close)
  const linkBtn = h('button', { type: 'button' }, 'Link');
  linkBtn.addEventListener('mousedown', (e) => e.preventDefault());
  linkBtn.addEventListener('click', openLinkDialog);
  function openLinkDialog() {
    const url = h('input', { 'aria-label': 'URL', value: editor.getAttributes('link').href || 'https://' });
    const apply = h('button', { type: 'button' }, 'Apply');
    const cancel = h('button', { type: 'button' }, 'Cancel');
    const dlg = h('div', { role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Insert link', class: 'dialog' }, h('h2', {}, 'Insert link'), url, apply, cancel);
    const backdrop = h('div', { class: 'backdrop' }, dlg);
    // Listen on document, not the dialog: clicking non-focusable dialog content
    // moves focus to <body>, and a dialog-scoped handler would then never fire
    // (found by fz fuzz: click Link, click heading, Escape -> dialog stuck open).
    const remove = () => { backdrop.remove(); document.removeEventListener('keydown', onKey, true); };
    const close = () => { remove(); editor.commands.focus(); };
    apply.addEventListener('click', () => {
      const href = url.value.trim();
      const chain = editor.chain().focus().extendMarkRange('link');
      (href && href !== 'https://' ? chain.setLink({ href }) : chain.unsetLink()).run();
      remove();
    });
    cancel.addEventListener('click', close);
    backdrop.addEventListener('mousedown', (e) => { if (e.target === backdrop) close(); });
    document.addEventListener('keydown', onKey, true);
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
      if (e.key === 'Tab') {
        const f = [url, apply, cancel];
        const i = f.indexOf(document.activeElement as HTMLInputElement & HTMLButtonElement);
        e.preventDefault();
        f[(i + (e.shiftKey ? -1 : 1) + f.length) % f.length].focus();
      }
    }
    document.body.append(backdrop);
    url.focus();
  }

  // Help button with hover/focus tooltip
  const help = h('button', { type: 'button', 'aria-describedby': 'help-tip' }, 'Help');
  const tip = h('div', { role: 'tooltip', id: 'help-tip', class: 'tooltip', hidden: '' }, 'Type / for commands. Ctrl+B bold, Ctrl+I italic, Ctrl+Z undo.');
  const showTip = () => { tip.hidden = false; const r = help.getBoundingClientRect(); tip.style.left = `${r.left}px`; tip.style.top = `${r.bottom + 4}px`; };
  const hideTip = () => { tip.hidden = true; };
  help.addEventListener('mouseenter', showTip);
  help.addEventListener('mouseleave', hideTip);
  help.addEventListener('focus', showTip);
  help.addEventListener('blur', hideTip);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hideTip(); });
  document.body.append(tip);

  toolbar.append(blockBtn, ...btnEls, linkBtn, help);
  function paintToolbar() {
    buttons.forEach((b, i) => {
      if (b.active) btnEls[i].setAttribute('aria-pressed', String(b.active()));
      if (b.can) btnEls[i].disabled = !b.can();
    });
    const t = editor.isActive('heading', { level: 1 }) ? 'Heading 1' : editor.isActive('heading', { level: 2 }) ? 'Heading 2' : editor.isActive('codeBlock') ? 'Code block' : 'Paragraph';
    blockBtn.textContent = `${t} ▾`;
  }
  paintToolbar();
}

// ---------- router ----------
// A failed load gets an error state, not a blank page and an unhandled rejection
// (found by fz fuzz --collab with fault http500 on a navigation).
function loadFailed() {
  const retry = h('button', { type: 'button' }, 'Retry');
  retry.addEventListener('click', () => location.reload());
  app.replaceChildren(h('main', {}, h('p', { role: 'alert' }, "Couldn't load this page. Check your connection and try again."), retry));
}
const path = location.pathname;
if (path === '/login') renderLogin();
else if (path.startsWith('/doc/')) renderDoc(decodeURIComponent(path.slice(5))).catch(loadFailed);
else api('/api/docs').then((docs) => { location.href = docs.length ? `/doc/${docs[0].id}` : '/login'; }).catch(loadFailed);
