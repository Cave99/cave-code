// `fz init`: scaffold fuzz.config.mts (declarative httpApp adapter) and a flows dir, then print
// what to fill in. .mts loads as ESM in any project (a CommonJS package can't load a .ts config).
// Page-based by default; `--editor tiptap|contenteditable` adds rich-text editor support.
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import type { Result } from './session.ts';
import { CONFIG_NAMES } from './config.ts';

// Installed as a package: import from 'fz'. Vendored copy (source checkout): import the source files.
const INSTALLED = import.meta.url.includes('/node_modules/');

function imports(editor?: string): string {
  const names = ['defineConfig', 'httpApp', ...(editor === 'tiptap' ? ['tiptap'] : editor === 'contenteditable' ? ['contentEditable'] : [])];
  if (INSTALLED) return `import { ${names.join(', ')} } from 'fz';`;
  const here = path.relative(process.cwd(), path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')).split(path.sep).join('/') || '.';
  const p = (f: string) => `${here.startsWith('.') ? here : `./${here}`}/${f}`;
  return [
    `import { defineConfig } from '${p('core/types.ts')}';`,
    `import { httpApp } from '${p('adapters/app/http.ts')}';`,
    ...(editor === 'tiptap' ? [`import { tiptap } from '${p('adapters/editor/tiptap.ts')}';`] : []),
    ...(editor === 'contenteditable' ? [`import { contentEditable } from '${p('adapters/editor/contenteditable.ts')}';`] : []),
  ].join('\n');
}

export function template(url: string, editor?: string): string {
  const doc = !!editor;
  const edLine = editor === 'tiptap'
    ? `  // Tiptap/ProseMirror: expose the Editor as window.__EDITOR__ behind your dev flag.\n  editor: tiptap(),\n`
    : editor === 'contenteditable'
      ? `  // Any contenteditable editor (Lexical, Slate, Quill, ...): state is read from the DOM, no handle needed.\n  editor: contentEditable({ target: 'textbox' }),\n`
      : '';
  return `${imports(editor)}

// Fill in the TODOs, then: fz doctor   (checks each step and tells you what to fix)
export default defineConfig({
  baseURL: '${url}',
  app: httpApp({
    name: 'my-app',
    // TODO: true once your test endpoints scope state by {tenant} (enables --workers N, parallel agents).
    isolated: false,
    // TODO (if the app has auth): cheapest path first.
    //   login: { post: '/api/test/login' },                     test-only endpoint (best)
    //   login: { storageState: '.fz/auth.json' },               SSO/MFA: log in once in the UI, then \`fz auth-save .fz/auth.json\`
    //   login: { form: { url: '/login', fields: { 'textbox "Email"': 'test@example.com', 'textbox "Password"': 'pw' }, submit: 'button "Sign in"' } },
    // TODO (if the app has data): reset + seed to a known state before every run.
    //   reset: { post: '/api/test/reset' }   or   { command: 'npm run db:reset' }   (FZ_TENANT is set)
    //   seed: { post: '/api/test/seed', key: 'docs' }   (posts fixtures/*.json)   or   { command: 'npm run db:seed' }
${doc ? `    // The document under test: {id} is fuzz.doc / \`fz open-doc <id>\`; ready proves it rendered.
    openDoc: { url: '/doc/{id}', ready: 'textbox' },` : `    // The page fuzzing starts from. Add ready: 'heading "Dashboard"' (a target that proves it rendered).
    start: { url: '/' },`}
    // How fz knows saves landed (enables the save + reload round-trip): your saved indicator, e.g.
    //   { status: 'status', text: 'Saved' }, or wait for the network to go quiet:
    settle: { networkIdle: true },
  }),
${edLine}  fuzz: {
    doc: '${doc ? 'welcome' : 'home'}',
${doc ? `    editorTarget: 'textbox',\n` : ''}    // Fields that must survive save + reload, e.g. 'textbox "Title"'.
    persist: [],
    avoid: ['button "Log out"', 'button "Delete.*"'],
    // Leave the page under test (followed with --navigation follow).
    stay: ['link'],
  },
  allowlist: [],
  // Business rules asserted after EVERY fuzz step wherever they apply: the fuzzer finds the
  // sequence, the invariant knows the right answer. Without these (or checks) a green run means
  // "nothing crashed", not "right result".
  invariants: {
    // 'review-total': {
    //   when: 'heading "Review order"',
    //   assert: async ({ num }) => (await num('status "Total"')) === (await num('status "Subtotal"'))! - (await num('status "Discount"'))! || 'total != subtotal - discount',
    // },
  },
  // States worth reaching: reported in coverage (fz fuzz --require milestone:review) and used to
  // steer the guided fuzzer.
  milestones: {
    // review: 'heading "Review order"',
  },
  // Outcome checks: scripted journeys ending in expectations. Run with \`fz checks\`.
  checks: {
    // 'title-persists': {
    //   steps: [\`type 'textbox "Title"' Renamed\`, 'settle', 'reload', \`expect 'textbox "Title"' value~=Renamed\`],
    // },
  },
  // TODO: your prod build and its output dir (fz check-prod fails if test hooks leak into it).
  // prodCheck: { build: 'npm run build', outDir: 'dist', forbid: ['/api/test/'${editor === 'tiptap' ? ", '__EDITOR__'" : ''}] },
});
`;
}

export function init(args: string[]): Result {
  const { values: v } = parseArgs({ args, options: { url: { type: 'string' }, editor: { type: 'string' }, force: { type: 'boolean' }, json: { type: 'boolean' } }, strict: true });
  if (v.editor && !['tiptap', 'contenteditable'].includes(v.editor)) return { ok: false, text: '--editor tiptap|contenteditable', errors: ['bad --editor'] };
  const existing = CONFIG_NAMES.find((f) => fs.existsSync(path.resolve(f)));
  if (existing && !v.force) return { ok: false, text: `${existing} exists (use --force to overwrite)`, errors: ['exists'] };
  if (existing && existing !== 'fuzz.config.mts') fs.rmSync(path.resolve(existing));
  fs.writeFileSync(path.resolve('fuzz.config.mts'), template(v.url ?? 'http://localhost:3000', v.editor));
  fs.mkdirSync(path.join('fuzz', 'flows'), { recursive: true });
  const wrote = ['fuzz.config.mts', 'fuzz/flows/'];
  if (v.editor) {
    fs.mkdirSync('fixtures', { recursive: true });
    const fx = path.join('fixtures', 'welcome.json');
    const body = v.editor === 'tiptap'
      ? { id: 'welcome', title: 'Welcome', content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hello' }] }] } }
      : { id: 'welcome', title: 'Welcome', html: '<p>Hello</p>' };
    if (!fs.existsSync(fx)) { fs.writeFileSync(fx, JSON.stringify(body, null, 2) + '\n'); wrote.push(fx); }
  }
  const gi = path.resolve('.gitignore');
  const ign = fs.existsSync(gi) ? fs.readFileSync(gi, 'utf8') : '';
  if (!/^\.fz\/?$/m.test(ign)) fs.appendFileSync(gi, `${ign && !ign.endsWith('\n') ? '\n' : ''}.fz/\nrepro/\n`);
  return {
    ok: true,
    text: [
      `wrote ${wrote.join(', ')}; .fz/ and repro/ gitignored`,
      'next:',
      `  1. fill the TODOs in fuzz.config.mts (${v.editor ? 'auth, reset/seed, doc URL, saved signal' : 'start page, then auth/data/saved signal if the app has them'})`,
      '  2. fz doctor                       (walks the setup; prints a fix for each problem)',
      '  3. fz inspect && fz screenshot --marks   (look at the page the way the fuzzer sees it)',
      '  4. add invariants (business rules) or checks, then: fz checks',
      '  5. fz fuzz --steps 50 --seed 1     (prints what it reached and asserted)',
    ].join('\n'),
  };
}
