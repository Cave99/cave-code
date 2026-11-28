// Demo target for the fuzz harness: a tiny notes app with cookie auth,
// in-memory persistence and test-only seed/reset/login endpoints.
// `node server.mjs --dev` mounts Vite in middleware mode (dev build, exposes
// window.__EDITOR__); `node server.mjs` serves the prod build from dist/.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const dev = process.argv.includes('--dev');
const port = Number(process.env.PORT || 5173);
// Test endpoints exist only in dev, or when explicitly enabled for a CI build.
const testEndpoints = dev || process.env.TEST_ENDPOINTS === '1';

const USERS = { demo: 'demo-password' };
const sessions = new Set();
let docs = new Map();

function json(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let s = '';
    req.on('data', (c) => (s += c));
    req.on('end', () => {
      try { resolve(s ? JSON.parse(s) : {}); } catch (e) { reject(e); }
    });
  });
}
function sid(req) {
  const m = /(?:^|;\s*)sid=([a-f0-9]+)/.exec(req.headers.cookie || '');
  return m && sessions.has(m[1]) ? m[1] : null;
}
function login(res) {
  const id = crypto.randomBytes(16).toString('hex');
  sessions.add(id);
  res.setHeader('set-cookie', `sid=${id}; Path=/; HttpOnly; SameSite=Lax`);
}

async function api(req, res, url) {
  const p = url.pathname;
  if (p === '/api/login' && req.method === 'POST') {
    const { username, password } = await readBody(req);
    if (USERS[username] && USERS[username] === password) { login(res); return json(res, 200, { ok: true }); }
    return json(res, 401, { ok: false, error: 'bad credentials' });
  }
  if (p === '/api/logout' && req.method === 'POST') {
    const s = sid(req); if (s) sessions.delete(s);
    res.setHeader('set-cookie', 'sid=; Path=/; Max-Age=0');
    return json(res, 200, { ok: true });
  }
  if (p.startsWith('/api/test/')) {
    if (!testEndpoints) return json(res, 404, { error: 'not found' });
    if (p === '/api/test/login') { login(res); return json(res, 200, { ok: true }); }
    if (p === '/api/test/reset') { docs = new Map(); return json(res, 200, { ok: true }); }
    if (p === '/api/test/seed') {
      const body = await readBody(req);
      for (const d of body.docs || []) docs.set(d.id, { id: d.id, title: d.title || d.id, content: d.content, updatedAt: Date.now() });
      return json(res, 200, { ok: true, count: docs.size });
    }
  }
  if (!sid(req)) return json(res, 401, { error: 'unauthenticated' });
  if (p === '/api/docs' && req.method === 'GET') {
    return json(res, 200, [...docs.values()].map(({ id, title }) => ({ id, title })));
  }
  if (p === '/api/docs' && req.method === 'POST') {
    const id = 'n' + crypto.randomBytes(3).toString('hex');
    docs.set(id, { id, title: 'Untitled', content: { type: 'doc', content: [{ type: 'paragraph' }] }, updatedAt: Date.now() });
    return json(res, 200, { id });
  }
  const m = /^\/api\/docs\/([\w-]+)$/.exec(p);
  if (m) {
    const doc = docs.get(m[1]);
    if (req.method === 'GET') return doc ? json(res, 200, doc) : json(res, 404, { error: 'no such doc' });
    if (req.method === 'PUT') {
      if (!doc) return json(res, 404, { error: 'no such doc' });
      const body = await readBody(req);
      if (typeof body.title === 'string') doc.title = body.title;
      if (body.content) doc.content = body.content;
      doc.updatedAt = Date.now();
      return json(res, 200, { ok: true, updatedAt: doc.updatedAt });
    }
  }
  return json(res, 404, { error: 'not found' });
}

let vite;
if (dev) {
  const { createServer } = await import('vite');
  vite = await createServer({ root, server: { middlewareMode: true, hmr: false }, appType: 'spa', logLevel: 'warn' });
}
const dist = path.join(root, 'dist');

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    if (vite) return vite.middlewares(req, res);
    let file = path.join(dist, path.normalize(url.pathname));
    if (!file.startsWith(dist) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(dist, 'index.html');
    const type = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html' }[path.extname(file)] || 'application/octet-stream';
    res.writeHead(200, { 'content-type': type });
    fs.createReadStream(file).pipe(res);
  } catch (e) {
    json(res, 500, { error: String(e && e.message || e) });
  }
});
server.listen(port, '127.0.0.1', () => console.log(`demo-notes ${dev ? 'dev' : 'prod'} on http://localhost:${port}`));
