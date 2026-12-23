#!/usr/bin/env node
// G18.join: this goal's own disposable Supabase replay (project fitlog_g18joinjourneys_replay, ports 648xx), made by the journey suite's stack.mjs.
// Stop the backend replay of scripts/backend/replay-g18join.mjs first: it uses the same port block.
// The fixed test numbers it once added are gone with sign-in by mobile number (23 Dec 2026, OD23-PH). The shared stack at 55321
// and every other goal's replay are never touched.
//   node docs/evidence/G18.app/tools/replay.mjs create|start|keys|stop <dir>
process.env.JOURNEY_PORT_BLOCK = '648';
process.env.JOURNEY_PROJECT_ID = 'fitlog_g18joinjourneys_replay';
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
