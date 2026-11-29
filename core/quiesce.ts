// Step-level quiescence. Timer-driven app work (debounced autosave, delayed
// tooltips) otherwise lands *between* steps at a moment that depends on
// machine speed, which makes runs non-reproducible (a 4-worker run and a
// 1-worker replay diverge). The init script counts pending short timers and
// in-flight fetch/XHR; after each action the session waits for them to drain,
// so that work happens inside the step that caused it.
import type { BrowserContext, Page } from 'playwright';

// Init scripts can run twice in one document (navigation races): every one is idempotent.
const INIT = (min: number, max: number, scale: number) => `(() => {
  if (window.__fzBusy) return;
  const pending = new Set(); let io = 0;
  const st = window.setTimeout.bind(window), ct = window.clearTimeout.bind(window);
  window.setTimeout = function (fn, ms, ...a) {
    const d = Number(ms) || 0;
    const tracked = d >= ${min} && d <= ${max};
    const id = st(function () { pending.delete(id); return typeof fn === 'function' ? fn.apply(this, a) : (0, eval)(String(fn)); }, tracked ? d * ${scale} : ms);
    if (tracked) pending.add(id);
    return id;
  };
  window.clearTimeout = function (id) { pending.delete(id); return ct(id); };
  const f = window.fetch;
  if (f) window.fetch = function (...a) { io++; return f.apply(this, a).finally(() => { io--; }); };
  const send = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.send = function (...a) { io++; this.addEventListener('loadend', () => { io--; }, { once: true }); return send.apply(this, a); };
  Object.defineProperty(window, '__fzBusy', { value: () => pending.size + io });
})();`;

export async function installQuiesce(context: BrowserContext, minMs: number, maxMs: number, timeScale = 1) {
  await context.addInitScript(INIT(minMs, maxMs, timeScale));
}

/** Wait until the page has no pending short timers or requests (capped). Returns true if it had to wait. */
export async function quiesce(page: Page, capMs: number): Promise<boolean> {
  const until = Date.now() + capMs;
  let waited = false;
  while (Date.now() < until) {
    const busy = await page.evaluate(() => (window as unknown as { __fzBusy?: () => number }).__fzBusy?.() ?? 0).catch(() => 0);
    if (!busy) return waited;
    waited = true;
    await page.waitForTimeout(25);
  }
  return waited;
}

/**
 * Clock jump: Date.now()/new Date() keep flowing in real time but jump forward by a
 * fixed amount at each step boundary. Freezing time instead breaks libraries that
 * poll Date in timer loops; a jump keeps them working while making time-window
 * logic (undo-history grouping, "edited just now") step-deterministic.
 */
const CLOCK = `(() => {
  if (window.__fzClockJump) return;
  const R = Date; let off = 0;
  function D(...a) { return a.length || !new.target ? (new.target ? new R(...a) : R()) : new R(R.now() + off); }
  D.prototype = R.prototype; D.now = () => R.now() + off; D.parse = R.parse; D.UTC = R.UTC;
  window.Date = D;
  Object.defineProperty(window, '__fzClockJump', { value: (ms) => { off += ms; } });
})();`;

export async function installClockJump(context: BrowserContext) {
  await context.addInitScript(CLOCK);
}

export async function clockJump(page: Page, ms: number) {
  await page.evaluate((ms) => (window as unknown as { __fzClockJump?: (n: number) => void }).__fzClockJump?.(ms), ms).catch(() => {});
}
