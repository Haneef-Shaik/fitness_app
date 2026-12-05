// G16.app evidence: read back after cleanup-users.mjs (which reports HTTP success only). For every account and the
// gym in a credentials file, asks the local stack whether it still exists. Read-only (GET). Exits 1 if anything is left.
//   node docs/evidence/G16.app/verify-gone.mjs <credentials file>
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const record = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const users = Object.values(record.users);
assert.ok(
  [record.gymId, ...users.map((u) => u.id)].filter(Boolean).every((id) => UUID.test(id)),
  'credentials file holds an id that is not a UUID',
);
const config = JSON.parse(
  execFileSync('pnpm', ['exec', 'supabase', 'status', '-o', 'json'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }),
);
assert.equal(config.API_URL, 'http://127.0.0.1:55321', 'Local stack only');
const headers = { apikey: config.SECRET_KEY };
let left = 0;
for (const user of users) {
  const response = await fetch(`${config.API_URL}/auth/v1/admin/users/${user.id}`, { headers });
  if (response.status !== 404) {
    left += 1;
    console.error(`account ${user.id} still answers ${response.status}`);
  }
}
if (record.gymId) {
  const response = await fetch(`${config.API_URL}/rest/v1/gyms?id=eq.${record.gymId}&select=id`, {
    headers,
  });
  const rows = response.ok ? await response.json() : null;
  if (!Array.isArray(rows) || rows.length !== 0) {
    left += 1;
    console.error(`gym ${record.gymId} is not confirmed gone (status ${response.status})`);
  }
}
console.log(
  left === 0
    ? `Read back run ${record.run}: ${users.length} accounts and the gym answer not found.`
    : `${left} item(s) of run ${record.run} are not confirmed gone.`,
);
process.exit(left === 0 ? 0 : 1);
