// G16.app evidence cleanup that works with the append-only guards. `cleanup-users.mjs` deletes a gym with a plain
// DELETE, which the guards (correctly) refuse. This one removes a disposable gym through `purgeGyms`, the helper the
// backend suites use for their own fixture gyms (scripts/backend/gym-fixtures.mjs): it closes the fixture two years
// back, removes the ledger rows in one transaction that restores the retention period before it commits, then deletes
// the children and the gym. No trigger, policy, grant or function is touched.
//   node docs/evidence/G16.app/purge-evidence.mjs --list
//       read-only: lists every account and gym on the shared local stack that looks like evidence data
//   node docs/evidence/G16.app/purge-evidence.mjs <credentials file>...
//       lists what it will remove, aborts if anything is not a g16-evidence account or the MS2 evidence gym named in
//       the file, then purges the gym, deletes the accounts and reads back
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gymTarget } from '../../../scripts/backend/gym-harness.mjs';
import { purgeGyms } from '../../../scripts/backend/gym-fixtures.mjs';

const target = await gymTarget([]);
assert.equal(target.API_URL, 'http://127.0.0.1:55321', 'Local stack only');
async function call(path, { method = 'GET', body, admin = false } = {}) {
  const response = await fetch(target.API_URL + path, {
    method,
    headers: {
      apikey: admin ? target.SECRET_KEY : target.PUBLISHABLE_KEY,
      Authorization: `Bearer ${admin ? target.SECRET_KEY : target.PUBLISHABLE_KEY}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  return { ok: response.ok, status: response.status, data };
}

const GYM_NAME = 'MS2 Evidence Gym (disposable)';
const EVIDENCE_EMAIL = /^(g16|ms2)-evidence-[a-z]+-[0-9a-f]{8}@example\.invalid$/;
const G16_EMAIL = /^g16-evidence-[a-z]+-([0-9a-f]{8})@example\.invalid$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

async function allAccounts() {
  const found = [];
  for (let page = 1; ; page += 1) {
    const result = await call(`/auth/v1/admin/users?page=${page}&per_page=200`, { admin: true });
    assert.ok(result.ok, 'list accounts');
    const users = result.data?.users ?? [];
    found.push(...users);
    if (users.length < 200) return found;
  }
}
async function evidenceGyms() {
  const result = await call(
    `/rest/v1/gyms?select=id,name&name=like.${encodeURIComponent('MS2 Evidence Gym*')}`,
    { admin: true },
  );
  assert.ok(result.ok && Array.isArray(result.data), 'list gyms');
  return result.data;
}

function summarise(accounts, gyms) {
  const mine = accounts.filter((u) => EVIDENCE_EMAIL.test(u.email ?? ''));
  const g16 = mine.filter((u) => G16_EMAIL.test(u.email));
  const ms2 = mine.length - g16.length;
  const runs = [...new Set(g16.map((u) => G16_EMAIL.exec(u.email)?.[1]))];
  console.log(
    `evidence accounts: ${g16.length} g16-evidence-*@example.invalid (runs ${runs.join(', ') || 'none'}), ${ms2} ms2-evidence-*@example.invalid`,
  );
  console.log(
    `evidence gyms: ${gyms.length} named "MS2 Evidence Gym*" (${gyms.map((g) => g.id).join(', ') || 'none'})`,
  );
  console.log(
    `accounts not matching an evidence pattern: not listed, not touched (${accounts.length - mine.length} others)`,
  );
}

const args = process.argv.slice(2);
if (args[0] === '--list') {
  summarise(await allAccounts(), await evidenceGyms());
  process.exit(0);
}

assert.ok(args.length > 0, 'usage: purge-evidence.mjs --list | <credentials file>...');
const accounts = await allAccounts();
const plans = args.map((file) => JSON.parse(readFileSync(file, 'utf8')));
for (const record of plans) {
  assert.match(record.run, /^[0-9a-f]{8}$/, 'run id');
  for (const user of Object.values(record.users)) {
    assert.match(user.id, UUID, 'account id');
    const match = G16_EMAIL.exec(user.email);
    assert.ok(
      match && match[1] === record.run,
      `${user.email} is not a g16-evidence account of run ${record.run}`,
    );
    const live = accounts.find((account) => account.id === user.id);
    assert.ok(
      !live || live.email === user.email,
      `account ${user.id} is not the account named in the file`,
    );
  }
  if (record.gymId) assert.match(record.gymId, UUID, 'gym id');
}
const gyms = await evidenceGyms();
for (const record of plans) {
  const gym = gyms.find((candidate) => candidate.id === record.gymId);
  if (record.gymId && gym)
    assert.equal(gym.name, GYM_NAME, `gym ${record.gymId} is not the disposable evidence gym`);
  console.log(
    `will remove run ${record.run}: ${Object.keys(record.users).length} accounts, gym ${record.gymId} (${gym ? 'present' : 'already gone'})`,
  );
}

let problems = 0;
for (const record of plans) {
  if (record.gymId && gyms.some((gym) => gym.id === record.gymId)) {
    const left = await purgeGyms({ call }, [record.gymId]);
    if (left.length > 0) {
      problems += 1;
      console.error(`gym ${record.gymId}: could not remove ${left.join(', ')}`);
    }
  }
  for (const user of Object.values(record.users)) {
    await call(`/rest/v1/body_entries?owner_id=eq.${user.id}`, { method: 'DELETE', admin: true });
    const deleted = await call(`/auth/v1/admin/users/${user.id}`, {
      method: 'DELETE',
      admin: true,
    });
    if (!deleted.ok && deleted.status !== 404) {
      problems += 1;
      console.error(`account ${user.email}: delete answered ${deleted.status}`);
    }
  }
}

// Read back: nothing is claimed from the delete statuses above.
let remaining = 0;
for (const record of plans) {
  for (const user of Object.values(record.users)) {
    const answer = await call(`/auth/v1/admin/users/${user.id}`, { admin: true });
    if (answer.status !== 404) remaining += 1;
  }
  if (record.gymId) {
    const rows = await call(`/rest/v1/gyms?id=eq.${record.gymId}&select=id`, { admin: true });
    if (!Array.isArray(rows.data) || rows.data.length !== 0) remaining += 1;
  }
}
console.log(
  remaining === 0 && problems === 0
    ? `Read back: ${plans.length} run(s): every account and gym answers not found.`
    : `Read back: ${remaining} item(s) still answer, ${problems} problem(s) reported.`,
);
process.exit(remaining === 0 && problems === 0 ? 0 : 1);
