// Network fault injection for fuzz/agent runs: offline, HTTP 500, slow
// responses on requests matching `fuzz.faultUrls`. Requests broken on purpose
// are remembered so the error invariant exempts them; what the *app* does in
// response (unhandled rejections, lost edits, a false "Saved") still fails.
import type { BrowserContext, Route } from 'playwright';

export class Faults {
  offlineSteps = 0;
  failRequests = 0;
  slowSteps = 0;
  slowMs = 0;
  readonly faulted = new Set<string>();
  private installed = false;
  private patterns: RegExp[];
  constructor(patterns: string[]) { this.patterns = patterns.map((p) => new RegExp(p)); }

  get active() { return this.offlineSteps > 0 || this.failRequests > 0 || this.slowSteps > 0; }

  async install(context: BrowserContext) {
    if (this.installed) return;
    this.installed = true;
    await context.route((u) => this.patterns.some((p) => p.test(u.href)), (route) => this.handle(route));
  }

  private async handle(route: Route) {
    const url = route.request().url();
    if (this.offlineSteps > 0) { this.faulted.add(url); return route.abort('internetdisconnected'); }
    if (this.failRequests > 0) {
      this.failRequests--;
      this.faulted.add(url);
      return route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"fz injected 500"}' });
    }
    if (this.slowSteps > 0) await new Promise((r) => setTimeout(r, this.slowMs));
    return route.fallback();
  }

  /** Called once per logged action: step-scoped faults count down. */
  tick() {
    if (this.offlineSteps > 0) this.offlineSteps--;
    if (this.slowSteps > 0) this.slowSteps--;
  }

  clear() { this.offlineSteps = this.failRequests = this.slowSteps = 0; }

  isFaulted(url?: string) { return !!url && this.faulted.has(url); }

  describe() {
    const p: string[] = [];
    if (this.offlineSteps) p.push(`offline ${this.offlineSteps} steps`);
    if (this.failRequests) p.push(`http500 next ${this.failRequests} requests`);
    if (this.slowSteps) p.push(`slow ${this.slowMs}ms ${this.slowSteps} steps`);
    return p.join(', ') || 'none';
  }
}
