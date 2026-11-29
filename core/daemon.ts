// Long-lived browser server. One Chromium, many sessions: each --session id
// gets its own BrowserContext (cookies, storage, refs, error buffer, action
// log, backend tenant) and its own command queue, so parallel agents in one
// repo neither collide nor wait on each other.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { loadConfig } from './config.ts';
import { Session, launch } from './session.ts';

const [configFile, headedFlag] = process.argv.slice(2);
const cfg = await loadConfig(configFile);
const browser = await launch(headedFlag === '--headed' ? false : cfg.headless, cfg.browser ?? 'chromium');
const sessions = new Map<string, Session>();
const queues = new Map<string, Promise<unknown>>();
const starting = new Map<string, Promise<Session>>();

async function get(id: string, tenant?: string, profile?: string): Promise<Session> {
  const s = sessions.get(id);
  if (s) {
    if (tenant && s.tenant !== tenant) throw new Error(`session ${id} already uses tenant ${s.tenant}; fz stop --session ${id} first`);
    return s;
  }
  if (!starting.has(id)) {
    starting.set(id, (async () => {
      // An explicitly chosen tenant means "share data with other sessions": multi-user
      // mode, so allowlist rules scoped onlyIn: 'collab' (e.g. an expected 409) apply.
      const ns = new Session(cfg, { id, tenant, profile, collab: !!tenant && tenant !== id });
      await ns.start({ browser });
      sessions.set(id, ns);
      starting.delete(id);
      return ns;
    })());
  }
  return starting.get(id)!;
}

const stateFile = path.join(cfg.root, '.fz', 'daemon.json');

const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', async () => {
    const reply = (o: unknown) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
    const url = new URL(req.url ?? '/', 'http://x');
    if (url.pathname === '/health') return reply({ ok: true, pid: process.pid, sessions: sessions.size });
    if (url.pathname === '/stop') {
      if (url.searchParams.get('all')) { reply({ ok: true, text: `stopped daemon (${sessions.size} sessions)` }); return shutdown(); }
      const id = url.searchParams.get('session') ?? 'default';
      const s = sessions.get(id);
      if (s) { sessions.delete(id); queues.delete(id); await s.close(); }
      return reply({ ok: true, text: s ? `closed session ${id}` : `no session ${id}` });
    }
    const { argv, session = 'default', tenant, profile } = JSON.parse(body || '{}');
    if (argv?.[0] === 'sessions') {
      const rows = [...sessions.values()].map((s) => ({ id: s.id, tenant: s.tenant, url: s.page.url(), log: s.log.length, idleSec: Math.round((Date.now() - s.lastUsed) / 1000) }));
      return reply({ ok: true, text: rows.map((r) => `${r.id} tenant=${r.tenant} ${r.url} log=${r.log} idle=${r.idleSec}s`).join('\n') || '(none)', data: rows });
    }
    // Serialize per session only: different sessions run concurrently.
    const prev = queues.get(session) ?? Promise.resolve();
    const next = prev.then(async () => (await get(session, tenant, profile)).run(argv));
    queues.set(session, next.catch(() => {}));
    next.then(reply, (e) => reply({ ok: false, text: String(e), errors: [String(e)] }));
  });
});

async function shutdown() {
  try { fs.unlinkSync(stateFile); } catch {}
  await browser.close().catch(() => {});
  server.close();
  process.exit(0);
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
browser.on('disconnected', () => { try { fs.unlinkSync(stateFile); } catch {} process.exit(1); });

server.listen(0, '127.0.0.1', () => {
  const { port } = server.address() as { port: number };
  fs.mkdirSync(path.dirname(stateFile), { recursive: true });
  fs.writeFileSync(stateFile, JSON.stringify({ port, pid: process.pid }));
});
