// G17.app evidence: seed a disposable gym on the G17.app replay (replay-app.mjs, 590xx) through auth and the API only.
//   REPLAY_DIR=<replay directory> node docs/evidence/G17.app/seed-gym.mjs <credentials file>
// Creates an owner (English), an owner (Hindi), a manager, a front-desk user, the gym, three plans, then imports the
// 150-row timed-setup sample through the real preview and commit commands (which also proves the sample file), and gives
// the front desk one payment and one prepared renewal request. It refuses any API other than the replay's.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { chmodSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const out = process.argv[2];
assert.ok(
  out && process.env.REPLAY_DIR,
  'usage: REPLAY_DIR=<dir> node seed-gym.mjs <credentials file>',
);
const config = JSON.parse(
  execFileSync(
    'pnpm',
    ['exec', 'supabase', 'status', '-o', 'json', '--workdir', process.env.REPLAY_DIR],
    {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    },
  ),
);
assert.equal(config.API_URL, 'http://127.0.0.1:59021', 'The G17.app replay only');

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
  chmodSync(out, 0o600);
};
const need = (result, what) => {
  assert.equal(result.ok, true, `${what}: ${result.status} ${JSON.stringify(result.data)}`);
  return result.data;
};

async function account(label, name, locale) {
  const email = `g17app-${label}-${run}@example.invalid`;
  // Letters and digits only: the evidence driver types it with `adb input text`.
  const password = randomUUID().replaceAll('-', '') + 'aA1';
  need(
    await call('/auth/v1/admin/users', {
      method: 'POST',
      admin: true,
      body: { email, password, email_confirm: true },
    }),
    `create ${label}`,
  );
  const login = need(
    await call('/auth/v1/token?grant_type=password', { method: 'POST', body: { email, password } }),
    `login ${label}`,
  );
  record.users[label] = { id: login.user.id, email, password };
  save();
  need(
    await rpc(
      'complete_onboarding',
      {
        p_name: name,
        p_dob: '1995-01-01',
        p_timezone: 'Asia/Kolkata',
        p_locale: locale,
        p_terms: 'g17app-evidence',
        p_privacy: 'g17app-evidence',
      },
      login.access_token,
    ),
    `onboard ${label}`,
  );
  return { ...record.users[label], token: login.access_token };
}
const command = (user, gymId, kind, payload) =>
  rpc('gym_command_v1', { p_command: { id: randomUUID(), gymId, kind, payload } }, user.token);

const owner = await account('owner', 'G17 Evidence Owner', 'en');
const ownerHi = await account('ownerhi', 'G17 Evidence Owner Hindi', 'hi');
const manager = await account('manager', 'G17 Evidence Manager', 'en');
const desk = await account('frontdesk', 'G17 Evidence Front Desk', 'en');

const gymId = randomUUID();
record.gymId = gymId;
save();
need(
  await command(owner, gymId, 'gym.create', {
    code: 'G17' + randomUUID().replaceAll('-', '').slice(0, 8).toUpperCase(),
    name: 'G17 Evidence Gym (disposable)',
    timezone: 'Asia/Kolkata',
  }),
  'gym.create',
);
for (const [user, role] of [
  [ownerHi, 'owner'],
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
for (const [code, name, value, unit, fee] of [
  ['MON', 'Monthly', 1, 'months', 150000],
  ['QTR', 'Quarterly', 3, 'months', 400000],
  ['ANN', 'Annual', 12, 'months', 1200000],
]) {
  need(
    await command(owner, gymId, 'plan.save', {
      planId: randomUUID(),
      baseVersion: 0,
      code,
      name,
      durationValue: value,
      durationUnit: unit,
      feePaise: fee,
      freezeDays: 7,
    }),
    `plan ${code}`,
  );
}

// The timed-setup sample, through the real import commands.
const csv = readFileSync(join(here, 'sample-150-members.csv'), 'utf8').trim().split('\n');
const header = csv[0].split(',');
const rows = csv
  .slice(1)
  .map((line, i) => ({
    row: i + 2,
    ...Object.fromEntries(line.split(',').map((v, j) => [header[j], v])),
  }));
assert.equal(rows.length, 150);
const batchId = randomUUID();
const preview = need(
  await rpc(
    'gym_import_command_v1',
    {
      p_command: {
        id: randomUUID(),
        gymId,
        kind: 'import.preview',
        payload: { batchId, mode: 'create', fileName: 'sample-150-members.csv', rows },
      },
    },
    owner.token,
  ),
  'import.preview',
);
console.log('preview summary:', JSON.stringify(preview.summary ?? Object.keys(preview)));
const bad = (preview.rows ?? []).filter((r) => r.status !== 'valid');
assert.equal(
  bad.length,
  0,
  `the sample has rows that are not valid: ${JSON.stringify(bad.slice(0, 3))}`,
);
const committed = need(
  await rpc(
    'gym_import_command_v1',
    {
      p_command: {
        id: randomUUID(),
        gymId,
        kind: 'import.commit',
        payload: {
          batchId,
          previewHash: preview.previewHash,
          selectedRows: rows.map((r) => r.row),
          noticeVersion: 'development-notice:v1',
        },
      },
    },
    owner.token,
  ),
  'import.commit',
);
console.log(
  'commit result:',
  JSON.stringify({
    status: committed.status,
    saved: committed.saved,
    errors: committed.errors,
    skipped: committed.skipped,
  }),
);

// One payment and one prepared request by front desk, so Money, Requests and the receipts are not empty.
const register = need(
  await rpc('gym_register_v1', { p_gym: gymId, p_query: {} }, owner.token),
  'register',
);
console.log('register first page rows:', register.rows.length, 'next cursor:', register.nextCursor);
const byNumber = (n) => register.rows.find((r) => r.number === n);
const m8 = byNumber(8);
need(
  await command(desk, gymId, 'payment.record', {
    memberId: m8.id,
    expectedRevision: m8.revision,
    paymentId: randomUUID(),
    amountPaise: 50000,
    method: 'cash',
    receivedAt: new Date().toISOString(),
    reference: '',
  }),
  'payment.record',
);
const m3 = byNumber(3);
const plans = need(
  await call('/rest/v1/gym_plans?gym_id=eq.' + gymId + '&select=id,code,version', { admin: true }),
  'plans',
);
const mon = plans.find((p) => p.code === 'MON');
need(
  await command(desk, gymId, 'request.prepare', {
    requestId: randomUUID(),
    memberId: m3.id,
    type: 'membership.issue',
    planId: mon.id,
    planVersion: mon.version,
    startsOn: '2026-12-06',
    reason: 'Asked at the desk',
  }),
  'request.prepare',
);
record.memberIds = { 3: m3.id, 5: byNumber(5)?.id, 8: m8.id };
save();
console.log(`Seeded run ${run}: gym ${gymId}. Credentials in ${out} (mode 0600).`);
