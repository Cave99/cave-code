#!/usr/bin/env node
// Silence Node's type-stripping ExperimentalWarning; core is plain .ts run natively.
process.removeAllListeners('warning');
process.on('warning', (w) => { if (w.name !== 'ExperimentalWarning') console.warn(w); });
await import('../core/cli.ts');
