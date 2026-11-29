// Performance signals with near-zero overhead: an init script records long
// tasks and layout shifts per page; heap size comes from CDP after a forced GC.
import type { BrowserContext, CDPSession, Page } from 'playwright';
import type { PerfBudgets } from './types.ts';

const INIT = `(() => {
  if (window.__fzPerf) return;
  const p = (window.__fzPerf = { long: [], cls: 0 });
  try { new PerformanceObserver((l) => l.getEntries().forEach((e) => p.long.push(Math.round(e.duration)))).observe({ type: 'longtask', buffered: true }); } catch {}
  try { new PerformanceObserver((l) => l.getEntries().forEach((e) => { if (!e.hadRecentInput) p.cls += e.value; })).observe({ type: 'layout-shift', buffered: true }); } catch {}
})();`;

export async function installPerf(context: BrowserContext) {
  await context.addInitScript(INIT);
}

export interface PerfSample { longTasks: number[]; cls: number }

/** Long tasks since the last drain, and CLS for the current page load. */
export async function drainPerf(page: Page): Promise<PerfSample> {
  return page
    .evaluate(() => {
      const p = (window as unknown as { __fzPerf?: { long: number[]; cls: number } }).__fzPerf;
      if (!p) return { longTasks: [], cls: 0 };
      const longTasks = p.long.splice(0);
      return { longTasks, cls: Math.round(p.cls * 1000) / 1000 };
    })
    .catch(() => ({ longTasks: [], cls: 0 }));
}

const cdps = new WeakMap<Page, CDPSession>();
/**
 * Retained memory in MB after a forced GC: JS heap + ArrayBuffer backing stores
 * (typed arrays, canvases' buffers live outside the JS heap) + embedder (DOM) heap.
 * null outside Chromium.
 */
export async function heapMB(page: Page): Promise<number | null> {
  try {
    let c = cdps.get(page);
    if (!c) { c = await page.context().newCDPSession(page); cdps.set(page, c); }
    await c.send('HeapProfiler.collectGarbage');
    const u = (await c.send('Runtime.getHeapUsage')) as { usedSize: number; backingStorageSize?: number; embedderHeapUsedSize?: number };
    const total = u.usedSize + (u.backingStorageSize ?? 0) + (u.embedderHeapUsedSize ?? 0);
    return Math.round((total / 1048576) * 10) / 10;
  } catch {
    return null;
  }
}

/** Budget violations for one step; empty when within budget or no budget set. */
export function overBudget(b: PerfBudgets, s: PerfSample, actionMs?: number): { invariant: string; message: string } | null {
  const worst = Math.max(0, ...s.longTasks);
  if (b.longTaskMs && worst > b.longTaskMs) return { invariant: 'perf-longtask', message: `main thread blocked ${worst}ms > ${b.longTaskMs}ms budget` };
  if (b.cls !== undefined && s.cls > b.cls) return { invariant: 'perf-cls', message: `cumulative layout shift ${s.cls} > ${b.cls} budget` };
  if (b.actionMs && actionMs !== undefined && actionMs > b.actionMs) return { invariant: 'perf-action', message: `action took ${actionMs}ms > ${b.actionMs}ms budget` };
  return null;
}
