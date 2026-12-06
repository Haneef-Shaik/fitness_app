// MS-2 evidence: delete what seed-users.mjs created, through the service-role REST and auth admin APIs only
// (the same table order scripts/backend/verify-gym.mjs uses). Prints one line per failure; exits 1 if any.
//   node docs/evidence/G16.app/cleanup-users.mjs <credentials file>
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const record = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ids = [record.gymId, ...Object.values(record.users).map((u) => u.id)].filter(
  (id) => id !== null,
);
assert.ok(
  ids.every((id) => typeof id === 'string' && UUID.test(id)),
  'credentials file holds an id that is not a UUID; refusing to delete',
);
const config = JSON.parse(
  execFileSync('pnpm', ['exec', 'supabase', 'status', '-o', 'json'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }),
);
assert.equal(config.API_URL, 'http://127.0.0.1:55321', 'Local stack only');
let failures = 0;
async function del(path) {
  const response = await fetch(config.API_URL + path, {
    method: 'DELETE',
    headers: { apikey: config.SECRET_KEY, 'Content-Type': 'application/json' },
  });
  if (!response.ok) {
    failures += 1;
    console.error(`cleanup needs attention: ${path.split('?')[0]} -> ${response.status}`);
  }
  return response.ok;
}
if (record.gymId) {
  for (const table of [
    'gym_audit',
    'gym_commands',
    'gym_receipts',
    'gym_allocations',
    'gym_principal_events',
    'gym_payments',
    'gym_charge_adjustments',
    'gym_charges',
    'gym_freezes',
    'gym_memberships',
    'gym_plans',
    'gym_visits',
    'gym_members',
    'gym_roles',
    'gym_receipt_counters',
  ]) {
    await del(`/rest/v1/${table}?gym_id=eq.${record.gymId}`);
  }
  await del(`/rest/v1/gyms?id=eq.${record.gymId}`);
}
for (const user of Object.values(record.users)) {
  await del(`/rest/v1/body_entries?owner_id=eq.${user.id}`);
  await del(`/auth/v1/admin/users/${user.id}`);
}
console.log(
  failures === 0
    ? `Cleaned run ${record.run}: ${Object.keys(record.users).length} accounts and the gym are gone.`
    : `Cleanup of run ${record.run} had ${failures} failure(s).`,
);
process.exit(failures === 0 ? 0 : 1);
