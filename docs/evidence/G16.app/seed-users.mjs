// MS-2 evidence: create clearly named, disposable test accounts on the LOCAL stack, through auth and the API only.
//   node docs/evidence/G16.app/seed-users.mjs <credentials file>
// Creates: a plain member, a gym owner (creates the gym through gym_command_v1), a manager and a front-desk user
// (roles granted with the service-role REST API, as scripts/backend/verify-gym.mjs does), plus one member, one
// plan and one payment so the staff screens are not all empty. The credentials file (mode 0600) is the input of
// cleanup-users.mjs. No schema, policy, function or grant is touched; nothing here starts or stops the stack.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { chmodSync, writeFileSync } from 'node:fs';

const out = process.argv[2];
assert.ok(out, 'usage: node seed-users.mjs <credentials file>');
const config = JSON.parse(
  execFileSync('pnpm', ['exec', 'supabase', 'status', '-o', 'json'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }),
);
assert.equal(config.API_URL, 'http://127.0.0.1:55321', 'Local stack only');

async function call(path, { method = 'GET', body, token, admin = false } = {}) {
  const response = await fetch(config.API_URL + path, {
    method,
    headers: {
      apikey: admin ? config.SECRET_KEY : config.PUBLISHABLE_KEY,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  return { ok: response.ok, status: response.status, data: text ? JSON.parse(text) : null };
}
const rpc = (name, body, token) => call('/rest/v1/rpc/' + name, { method: 'POST', body, token });
const run = randomUUID().slice(0, 8);
const record = { run, users: {}, gymId: null };
const save = () => {
  writeFileSync(out, JSON.stringify(record), { mode: 0o600 });
  chmodSync(out, 0o600); // the mode above only applies when the file is created
};

async function account(label, name) {
  const email = `g16-evidence-${label}-${run}@example.invalid`;
  // Letters and digits only: the evidence driver types it through `adb input text`, which mangles some symbols.
  const password = randomUUID().replaceAll('-', '') + 'aA1';
  const created = await call('/auth/v1/admin/users', {
    method: 'POST',
    admin: true,
    body: { email, password, email_confirm: true },
  });
  assert.equal(created.ok, true, `create ${label}`);
  record.users[label] = { id: created.data.id, email, password };
  save();
  const login = await call('/auth/v1/token?grant_type=password', {
    method: 'POST',
    body: { email, password },
  });
  assert.equal(login.ok, true, `login ${label}`);
  const onboarded = await rpc(
    'complete_onboarding',
    {
      p_name: name,
      p_dob: '1995-01-01',
      p_timezone: 'Asia/Kolkata',
      p_locale: process.env.SEED_LOCALE === 'hi' ? 'hi' : 'en',
      p_terms: 'g16-evidence',
      p_privacy: 'g16-evidence',
    },
    login.data.access_token,
  );
  assert.equal(onboarded.ok, true, `onboard ${label}: ${JSON.stringify(onboarded.data)}`);
  return { ...record.users[label], token: login.data.access_token };
}
const command = (user, gymId, kind, payload) =>
  rpc(
    'gym_command_v1',
    { p_command: { id: randomUUID(), gymId, ownerId: user.id, kind, payload } },
    user.token,
  );
const need = (result, what) => {
  assert.equal(result.ok, true, `${what}: ${result.status} ${JSON.stringify(result.data)}`);
  return result.data;
};

await account('member', 'MS2 Evidence Member');
const owner = await account('owner', 'MS2 Evidence Owner');
const manager = await account('manager', 'MS2 Evidence Manager');
const desk = await account('frontdesk', 'MS2 Evidence Front Desk');

const gymId = randomUUID();
record.gymId = gymId;
save();
need(
  await command(owner, gymId, 'gym.create', {
    code: 'MS2' + randomUUID().replaceAll('-', '').slice(0, 8).toUpperCase(),
    name: 'MS2 Evidence Gym (disposable)',
    timezone: 'Asia/Kolkata',
  }),
  'gym.create',
);
for (const [user, role] of [
  [manager, 'manager'],
  [desk, 'front_desk'],
]) {
  need(
    await call('/rest/v1/gym_roles', {
      method: 'POST',
      admin: true,
      body: { gym_id: gymId, user_id: user.id, role },
    }),
    `role ${role}`,
  );
}
const memberId = randomUUID();
need(
  await command(desk, gymId, 'member.save', {
    memberId,
    name: 'MS2 Evidence Gym Member',
    ageStatus: 'adult',
    joinedOn: '2026-12-01',
    noticeVersion: 'dev',
  }),
  'member.save',
);
const planId = randomUUID();
need(
  await command(owner, gymId, 'plan.save', {
    planId,
    baseVersion: 0,
    code: 'MONTH',
    name: 'One month',
    durationValue: 1,
    durationUnit: 'months',
    feePaise: 100000,
    freezeDays: 7,
  }),
  'plan.save',
);
need(
  await command(owner, gymId, 'membership.issue', {
    memberId,
    expectedRevision: 1,
    planId,
    planVersion: 1,
    membershipId: randomUUID(),
    startsOn: '2026-12-01',
  }),
  'membership.issue',
);
need(
  await command(desk, gymId, 'payment.record', {
    memberId,
    expectedRevision: 2,
    paymentId: randomUUID(),
    amountPaise: 100000,
    method: 'cash',
    receivedAt: new Date().toISOString(),
    reference: '',
  }),
  'payment.record',
);
need(
  await command(desk, gymId, 'visit.record', {
    memberId,
    visitId: randomUUID(),
    occurredAt: new Date().toISOString(),
  }),
  'visit.record',
);
record.memberId = memberId;
save();
console.log(
  `Seeded run ${run}: ${Object.keys(record.users).length} accounts, gym ${gymId}. Credentials in ${out} (mode 0600).`,
);
