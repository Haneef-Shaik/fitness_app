#!/usr/bin/env node
// G18.join: this goal's own disposable Supabase replay for the journeys (project fitlog_g18joinjourneys_replay, ports 648xx; stop the backend
// replay of scripts/backend/replay-g18join.mjs first, it uses the same block), made by the journey suite's stack.mjs, plus
// the phone block the gym-link journeys sign in with. The committed config's fixed test numbers (9155501000xx) are not valid register phones
// (+91 then 6 to 9), so the replay's OWN COPY of config.toml gets 916000000101 to 140 with the same fixed code, as G18.api's replay does
// (scripts/backend/replay-g18.mjs). The committed supabase/config.toml is not changed. The shared stack at 55321 and every other goal's
// replay are never touched.
//   node docs/evidence/G18.app/tools/replay.mjs create|start|keys|stop <dir>
process.env.JOURNEY_PORT_BLOCK = '648';
process.env.JOURNEY_PROJECT_ID = 'fitlog_g18joinjourneys_replay';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const stack = await import('../../../../scripts/journeys/stack.mjs');

const NUMBERS = Array.from({ length: 40 }, (_, i) => `916000000${String(101 + i)}`);
const HEADER = /^\[auth\.sms\.test_otp\]$/m;

/** The replay config text with the phone block added right after the test-OTP header, reusing the fixed code already there. */
export function withPhoneBlock(text) {
  const at = text.search(HEADER);
  const code = at < 0 ? undefined : /^\d{12}\s*=\s*"(\d{6})"\s*$/m.exec(text.slice(at))?.[1];
  if (!code) throw new Error('config.toml lists no fixed test code to reuse for the phone block');
  return text.replace(
    HEADER,
    `[auth.sms.test_otp]\n# G18.join replay only: valid gym register phones, same fixed code.\n${NUMBERS.map((n) => `${n} = "${code}"`).join('\n')}`,
  );
}

const [action, dir] = process.argv.slice(2);
if (!['create', 'start', 'keys', 'stop'].includes(action) || !dir) {
  process.stderr.write('usage: replay.mjs create|start|keys|stop <dir>\n');
  process.exit(2);
}
if (action === 'create') {
  stack.create(dir);
  const config = join(dir, 'supabase', 'config.toml');
  writeFileSync(config, withPhoneBlock(readFileSync(config, 'utf8')));
}
if (action === 'start') stack.start(dir);
if (action === 'stop') stack.stop(dir);
if (action === 'keys') {
  const { apiUrl, publishableKey } = stack.keys(dir);
  process.stdout.write(JSON.stringify({ apiUrl, publishableKey }) + '\n');
}
