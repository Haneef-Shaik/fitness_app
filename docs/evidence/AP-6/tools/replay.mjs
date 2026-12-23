#!/usr/bin/env node
// AP-6: this goal's own disposable Supabase replay (project fitlog_ap6_replay, ports 618xx), made by the journey suite's stack.mjs.
// The shared stack on 55321 and every other goal's replay are never touched.
//   node docs/evidence/AP-6/tools/replay.mjs create|start|stop <dir>
process.env.JOURNEY_PORT_BLOCK = '618';
process.env.JOURNEY_PROJECT_ID = 'fitlog_ap6_replay';
const stack = await import('../../../../scripts/journeys/stack.mjs');

const [action, dir] = process.argv.slice(2);
if (!['create', 'start', 'stop'].includes(action) || !dir) {
  process.stderr.write('usage: replay.mjs create|start|stop <dir>\n');
  process.exit(2);
}
stack[action](dir);
