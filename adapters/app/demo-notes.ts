// AppAdapter for examples/demo-notes, declared with httpApp(): test-only
// endpoints, tenant-scoped so parallel workers and agent sessions are isolated.
import { httpApp } from './http.ts';

export const demoNotes = httpApp({
  name: 'demo-notes',
  isolated: true,
  login: { post: '/api/test/login' },
  reset: { post: '/api/test/reset' },
  seed: { post: '/api/test/seed', key: 'docs' },
  openDoc: { url: '/doc/{id}', ready: 'textbox "Note body"' },
  settle: { status: 'status', text: 'Saved' },
});
