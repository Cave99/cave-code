// `fz init`: scaffold fuzz.config.ts (declarative httpApp adapter), a
// fixtures dir and flows dir, then print the 4 things to fill in.
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import type { Result } from './session.ts';

const TEMPLATE = (url: string) => `import { defineConfig } from './core/types.ts';
import { httpApp } from './adapters/app/http.ts';
import { tiptap } from './adapters/editor/tiptap.ts';

// Fill in the TODOs, then: fz login && fz reset && fz seed && fz open-doc <id> && fz inspect
export default defineConfig({
  baseURL: '${url}',
  app: httpApp({
    name: 'my-app',
    // TODO: true once your test endpoints scope state by {tenant} (enables --workers N, parallel agents).
    isolated: false,
    // TODO: cheapest auth path. Options:
    //   { post: '/api/test/login' }                       test-only endpoint (best)
    //   { storageState: '.fz/auth.json' }                 SSO/MFA: log in once in the UI, then \`fz auth-save .fz/auth.json\`
    //   { form: { url: '/login', fields: { 'textbox "Email"': 'test@example.com', 'textbox "Password"': 'pw' }, submit: 'button "Sign in"' } }
    login: { post: '/api/test/login' },
    // TODO: { post: '/api/test/reset' } or { command: 'npm run db:reset' } (FZ_TENANT is set)
    reset: { post: '/api/test/reset' },
    // TODO: posts { docs: [fixtures/*.json], tenant } or { command: 'npm run db:seed' }
    seed: { post: '/api/test/seed', key: 'docs' },
    // TODO: URL of a document and a role+name target that proves it loaded.
    openDoc: { url: '/doc/{id}', ready: 'textbox "Editor"' },
    // TODO: your saved indicator (role=status text), or { networkIdle: true }.
    settle: { status: 'status', text: 'Saved' },
  }),
  // Remove if the app has no rich-text editor; otherwise expose window.__EDITOR__ behind your dev flag.
  editor: tiptap(),
  fuzz: {
    doc: 'welcome',
    editorTarget: 'textbox "Editor"',
    avoid: ['button "Log out"', 'button "Delete.*"'],
  },
  allowlist: [],
  // TODO: your prod build and its output dir.
  prodCheck: { build: 'npm run build', outDir: 'dist', forbid: ['__EDITOR__', '/api/test/'] },
});
`;

export function init(args: string[]): Result {
  const { values: v } = parseArgs({ args, options: { url: { type: 'string' }, force: { type: 'boolean' }, json: { type: 'boolean' } }, strict: true });
  const file = path.resolve('fuzz.config.ts');
  if (fs.existsSync(file) && !v.force) return { ok: false, text: 'fuzz.config.ts exists (use --force to overwrite)', errors: ['exists'] };
  fs.writeFileSync(file, TEMPLATE(v.url ?? 'http://localhost:3000'));
  fs.mkdirSync('fixtures', { recursive: true });
  fs.mkdirSync(path.join('fuzz', 'flows'), { recursive: true });
  const fx = path.join('fixtures', 'welcome.json');
  if (!fs.existsSync(fx)) fs.writeFileSync(fx, JSON.stringify({ id: 'welcome', title: 'Welcome', content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hello' }] }] } }, null, 2) + '\n');
  const gi = path.resolve('.gitignore');
  const ign = fs.existsSync(gi) ? fs.readFileSync(gi, 'utf8') : '';
  if (!/^\.fz\/?$/m.test(ign)) fs.appendFileSync(gi, `${ign && !ign.endsWith('\n') ? '\n' : ''}.fz/\nrepro/\n`);
  return {
    ok: true,
    text: [
      'wrote fuzz.config.ts, fixtures/welcome.json, fuzz/flows/; .fz/ and repro/ gitignored',
      'next:',
      '  1. fill the TODOs in fuzz.config.ts (auth, reset/seed, doc URL, saved indicator)',
      '  2. expose window.__EDITOR__ behind your dev flag (see adapters/editor/tiptap.ts)',
      '  3. fz login && fz reset && fz seed && fz open-doc welcome && fz inspect',
      '  4. fz fuzz --steps 50 --seed 1',
    ].join('\n'),
  };
}
