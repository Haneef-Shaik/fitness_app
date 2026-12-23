#!/usr/bin/env node
// G19.cold: this goal's own disposable Supabase replay (project fitlog_g19cold_replay, ports 642xx), made by the journey suite's
// stack.mjs. The committed supabase/config.toml is not changed; the shared stack at 55321 and every other goal's replay are never
// touched. (The goal was handed "656xx": ports stop at 65535 and the journey config refuses blocks above 654.)
//   node docs/evidence/G19.cold/tools/replay.mjs create|start|keys|stop <dir>
//   node docs/evidence/G19.cold/tools/replay.mjs jwt <dir> <seconds>   (the copy's access-token life; restart to apply. 93 makes
//   every cold start find its token run out, as after a quiet hour: the app renews 90 s early.)
process.env.JOURNEY_PORT_BLOCK = '642';
process.env.JOURNEY_PROJECT_ID = 'fitlog_g19cold_replay';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const stack = await import('../../../../scripts/journeys/stack.mjs');

// The gym seed wants valid register phones (+91 then 6 to 9) in the replay's OWN COPY of config.toml, as G19.app's replay added
// them: the same fixed code as the committed test numbers, never written to a tracked file.
const NUMBERS = Array.from({ length: 40 }, (_, i) => `916000000${String(101 + i)}`);
const HEADER = /^\[auth\.sms\.test_otp\]$/m;
function withPhoneBlock(text) {
  const at = text.search(HEADER);
  const code = at < 0 ? undefined : /^\d{12}\s*=\s*"(\d{6})"\s*$/m.exec(text.slice(at))?.[1];
  if (!code) throw new Error('config.toml lists no fixed test code to reuse for the phone block');
  const block = NUMBERS.map((n) => `${n} = "${code}"`).join('\n');
  return text.replace(HEADER, `[auth.sms.test_otp]\n${block}`);
}

const [action, dir, seconds] = process.argv.slice(2);
if (!['create', 'start', 'keys', 'stop', 'jwt'].includes(action) || !dir) {
  process.stderr.write('usage: replay.mjs create|start|keys|stop <dir> | jwt <dir> <seconds>\n');
  process.exit(2);
}
if (action === 'create') {
  stack.create(dir);
  const config = join(dir, 'supabase', 'config.toml');
  writeFileSync(config, withPhoneBlock(readFileSync(config, 'utf8')));
}
if (action === 'jwt') {
  if (!/^\d{2,5}$/.test(seconds ?? '')) throw new Error('jwt needs the access token life in seconds');
  const config = join(dir, 'supabase', 'config.toml');
  writeFileSync(
    config,
    readFileSync(config, 'utf8').replace(/^jwt_expiry = \d+$/m, `jwt_expiry = ${seconds}`),
  );
}
if (action === 'start') stack.start(dir);
if (action === 'stop') stack.stop(dir);
if (action === 'keys') {
  const { apiUrl, publishableKey } = stack.keys(dir);
  process.stdout.write(JSON.stringify({ apiUrl, publishableKey }) + '\n');
}
