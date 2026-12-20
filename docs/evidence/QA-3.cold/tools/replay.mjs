#!/usr/bin/env node
// QA-3.cold: this goal's own disposable Supabase replay (project fitlog_qa3cold_replay, ports 637xx), made by the journey
// suite's stack.mjs. Unlike the journey default, Storage stays on (erasure deletes objects through the Storage API).
// The shared stack at 55321 and every other goal's replay are never touched.
//   node docs/evidence/QA-3.cold/tools/replay.mjs create|start|keys|stop <dir>
process.env.JOURNEY_PORT_BLOCK = '637';
process.env.JOURNEY_PROJECT_ID = 'fitlog_qa3cold_replay';
const stack = await import('../../../../scripts/journeys/stack.mjs');
const { spawnRunner } = stack;
const [action, dir] = process.argv.slice(2);
if (!['create', 'start', 'keys', 'stop'].includes(action) || !dir) {
  process.stderr.write('usage: replay.mjs create|start|keys|stop <dir>\n');
  process.exit(2);
}
const EXCLUDED = 'imgproxy,studio,logflare,vector,supavisor,realtime,postgres-meta,edge-runtime';
if (action === 'create') stack.create(dir);
if (action === 'start') {
  const out = spawnRunner('pnpm', stack.stackCommand(['start', '-x', EXCLUDED], dir), {
    cwd: new URL('../../../../', import.meta.url).pathname,
  });
  if (out.status !== 0) throw new Error(`supabase start failed (${out.status})`);
}
if (action === 'stop') stack.stop(dir);
if (action === 'keys') {
  const { apiUrl, publishableKey } = stack.keys(dir);
  process.stdout.write(JSON.stringify({ apiUrl, publishableKey }) + '\n');
}
