#!/usr/bin/env node
// G19.cold: this goal's own disposable Supabase replay (project fitlog_g19cold_replay, ports 642xx), made by the journey suite's
// stack.mjs. The committed supabase/config.toml is not changed; the shared stack at 55321 and every other goal's replay are never
// touched. (The goal was handed "656xx": ports stop at 65535 and the journey config refuses blocks above 654.)
//   node docs/evidence/G19.cold/tools/replay.mjs create|start|keys|stop <dir>
process.env.JOURNEY_PORT_BLOCK = '642';
process.env.JOURNEY_PROJECT_ID = 'fitlog_g19cold_replay';
const stack = await import('../../../../scripts/journeys/stack.mjs');

const [action, dir] = process.argv.slice(2);
if (!['create', 'start', 'keys', 'stop'].includes(action) || !dir) {
  process.stderr.write('usage: replay.mjs create|start|keys|stop <dir>\n');
  process.exit(2);
}
if (action === 'create') stack.create(dir);
if (action === 'start') stack.start(dir);
if (action === 'stop') stack.stop(dir);
if (action === 'keys') {
  const { apiUrl, publishableKey } = stack.keys(dir);
  process.stdout.write(JSON.stringify({ apiUrl, publishableKey }) + '\n');
}
