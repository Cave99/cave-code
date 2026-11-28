// Long-lived browser server. One Session, commands serialized, JSON over
// localhost HTTP. Keeps refs, page, errors and the action log between calls.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { loadConfig } from './config.ts';
import { Session } from './session.ts';

const [configFile, headedFlag] = process.argv.slice(2);
const cfg = await loadConfig(configFile);
const session = new Session(cfg);
await session.start({ headless: headedFlag === '--headed' ? false : cfg.headless });

const stateFile = path.join(cfg.root, '.fz', 'daemon.json');
let queue: Promise<unknown> = Promise.resolve();

const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    const reply = (o: unknown) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (req.url === '/health') return reply({ ok: true, pid: process.pid });
    if (req.url === '/stop') { reply({ ok: true, text: 'stopped' }); shutdown(); return; }
    const { argv } = JSON.parse(body || '{}');
    queue = queue.then(() => session.run(argv)).then(reply, (e) => reply({ ok: false, text: String(e), errors: [String(e)] }));
  });
});

async function shutdown() {
  try { fs.unlinkSync(stateFile); } catch {}
  await session.close();
  server.close();
  process.exit(0);
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
session.browser.on('disconnected', () => { try { fs.unlinkSync(stateFile); } catch {} process.exit(1); });

server.listen(0, '127.0.0.1', () => {
  const { port } = server.address() as { port: number };
  fs.mkdirSync(path.dirname(stateFile), { recursive: true });
  fs.writeFileSync(stateFile, JSON.stringify({ port, pid: process.pid }));
});
