#!/usr/bin/env node
// QA-3: this goal's own disposable Supabase replay (project fitlog_qa3_replay, ports 629xx), made by the journey suite's
// stack.mjs. The shared stack at 55321 is never touched and no other goal's replay is named.
//   node docs/evidence/QA-3/tools/replay.mjs create|start|keys|stop <dir>
// Always run with JOURNEY_PORT_BLOCK=629 JOURNEY_PROJECT_ID=fitlog_qa3_replay (this script sets them).
process.env.JOURNEY_PORT_BLOCK = '629';
process.env.JOURNEY_PROJECT_ID = 'fitlog_qa3_replay';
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
  // The secret key is never printed; the publishable key is what the app build takes.
  process.stdout.write(JSON.stringify({ apiUrl, publishableKey }) + '\n');
}
