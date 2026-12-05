// SC-4 evidence: delete what seed.mjs created, through the service-role REST and auth admin APIs only, then READ BACK
// that the member's rows and the account are gone (MS-2's cleanup reported HTTP success only).
//   node docs/evidence/SC-4/tools/cleanup.mjs <credentials file>
// Delete order follows the food tables' foreign keys (MB-5 handoff, "Traps"): meal_items, recipe_revisions, recipes,
// food_revisions, foods, food_favourites, nutrition_targets, then the member's other rows and the account.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const record = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const users = Object.values(record.users);
assert.ok(
  users.every((u) => typeof u.id === 'string' && UUID.test(u.id)),
  'credentials file holds an id that is not a UUID; refusing to delete',
);
const config = JSON.parse(
  execFileSync('pnpm', ['exec', 'supabase', 'status', '-o', 'json'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }),
);
assert.equal(config.API_URL, 'http://127.0.0.1:55321', 'Local stack only');
const headers = { apikey: config.SECRET_KEY, 'Content-Type': 'application/json' };
const TABLES = [
  ['meal_items', 'owner_id'],
  ['recipe_revisions', 'owner_id'],
  ['recipes', 'owner_id'],
  ['food_revisions', 'owner_id'],
  ['foods', 'owner_id'],
  ['food_favourites', 'owner_id'],
  ['nutrition_targets', 'owner_id'],
  ['mutation_outcomes', 'owner_id'],
  ['body_entries', 'owner_id'],
];
// Only a disposable evidence account is ever deleted: the id must belong to an account whose email is the generated
// sc4-evidence-member address, whatever the credentials file claims.
const DISPOSABLE = /^sc4-evidence-member-[0-9a-f]{8}@example\.invalid$/;
for (const user of users) {
  const account = await fetch(`${config.API_URL}/auth/v1/admin/users/${user.id}`, { headers });
  const email = account.ok ? (await account.json()).email : null;
  assert.ok(
    typeof email === 'string' && DISPOSABLE.test(email),
    `account ${user.id} is not a disposable sc4-evidence-member account; refusing to delete`,
  );
}
let failures = 0;
const fail = (what) => {
  failures += 1;
  console.error(`cleanup needs attention: ${what}`);
};
for (const user of users) {
  for (const [table, column] of TABLES) {
    const response = await fetch(`${config.API_URL}/rest/v1/${table}?${column}=eq.${user.id}`, {
      method: 'DELETE',
      headers,
    });
    if (!response.ok) fail(`${table} -> ${response.status}`);
  }
  const gone = await fetch(`${config.API_URL}/auth/v1/admin/users/${user.id}`, {
    method: 'DELETE',
    headers,
  });
  if (!gone.ok) fail(`auth user -> ${gone.status}`);
}
// Read back: every table is empty for the member and the account answers "not found".
for (const user of users) {
  for (const [table, column] of TABLES) {
    const response = await fetch(
      `${config.API_URL}/rest/v1/${table}?${column}=eq.${user.id}&select=${column}`,
      { headers },
    );
    const rows = response.ok ? await response.json() : null;
    if (!Array.isArray(rows) || rows.length)
      fail(`read-back ${table}: ${response.ok ? rows.length + ' rows remain' : response.status}`);
  }
  const account = await fetch(`${config.API_URL}/auth/v1/admin/users/${user.id}`, { headers });
  if (account.status !== 404) fail(`read-back account answered ${account.status}, not 404`);
  const profile = await fetch(`${config.API_URL}/rest/v1/profiles?id=eq.${user.id}&select=id`, {
    headers,
  });
  const rows = profile.ok ? await profile.json() : null;
  if (!Array.isArray(rows) || rows.length) fail('read-back profile still present');
}
console.log(
  failures === 0
    ? `Cleaned run ${record.run}: ${users.length} account(s) and their food rows are gone (read back: 404 and no rows).`
    : `Cleanup of run ${record.run} had ${failures} problem(s).`,
);
process.exit(failures === 0 ? 0 : 1);
