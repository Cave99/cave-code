// Collects uncaught exceptions, console errors, failed/non-2xx HTTP and
// WebSocket failures. `drain()` returns what arrived since the last drain,
// minus allowlisted noise.
import type { BrowserContext, Page } from 'playwright';
import type { AllowRule, ErrorKind } from './types.ts';

export interface PageError { kind: ErrorKind; message: string; url?: string; t: number }

export class ErrorCollector {
  private buf: PageError[] = [];
  private rules: { kind?: ErrorKind; re: RegExp }[];
  /** Requests the harness broke on purpose (fault injection) are not app errors. */
  exempt: (url?: string) => boolean = () => false;
  constructor(allow: AllowRule[]) {
    this.rules = allow.map((r) => ({ kind: r.kind, re: new RegExp(r.match) }));
  }

  attach(context: BrowserContext) {
    const hook = (page: Page) => {
      page.on('pageerror', (e) => this.push('pageerror', `${e.name}: ${e.message}`, (e.stack || '').split('\n')[1]?.trim()));
      page.on('console', (m) => {
        if (m.type() !== 'error') return;
        const loc = m.location();
        if (this.exempt(loc.url)) return;
        this.push('console', m.text(), loc.url ? `${loc.url}:${loc.lineNumber}` : undefined);
      });
      page.on('requestfailed', (r) => {
        // A navigation the browser itself superseded (a second submit, a reload) is cancelled with
        // ERR_ABORTED: the browser's doing, not the app's. Aborted fetch/XHR still count.
        if (r.isNavigationRequest() && /ERR_ABORTED/.test(r.failure()?.errorText ?? '')) return;
        if (!this.exempt(r.url())) this.push('network', `${r.method()} ${r.failure()?.errorText ?? 'failed'}`, r.url());
      });
      page.on('response', (r) => { if (r.status() >= 400 && !this.exempt(r.url())) this.push('network', `${r.request().method()} ${r.status()}`, r.url()); });
      page.on('websocket', (ws) => {
        ws.on('socketerror', (e) => this.push('websocket', `socketerror: ${e}`, ws.url()));
      });
    };
    context.pages().forEach(hook);
    context.on('page', hook);
  }

  private push(kind: ErrorKind, message: string, url?: string) {
    const full = `${message} ${url ?? ''}`;
    if (this.rules.some((r) => (!r.kind || r.kind === kind) && r.re.test(full))) return;
    this.buf.push({ kind, message, url, t: Date.now() });
  }

  get pending(): number { return this.buf.length; }
  drain(): PageError[] { const b = this.buf; this.buf = []; return b; }
  clear() { this.buf = []; }
}

export const formatErrors = (es: PageError[]) =>
  es.length ? es.map((e) => `${e.kind}: ${e.message}${e.url ? ` @ ${e.url}` : ''}`).join('\n') : 'none';
