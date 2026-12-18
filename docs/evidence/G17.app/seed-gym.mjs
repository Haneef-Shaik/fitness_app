// G17.app evidence: seed a disposable gym on the G17.app replay (replay-app.mjs, 590xx) through auth and the API only.
//   REPLAY_DIR=<replay directory> node docs/evidence/G17.app/seed-gym.mjs <credentials file>
// Creates an owner (English), an owner (Hindi), a manager, a front-desk user, the gym, three plans, previews the 150-row
// timed-setup sample through the real import command (proving the file), adds twelve members with member.save (client-made
// ids), issues memberships so some are overdue, and gives the front desk one payment and one prepared request.
// IMPORT_GYMS=1 makes one owner (users.tester) and three empty gyms with the three plans, for the file-upload journey.
// EMPTY_GYM=1 makes one owner and one gym with no plans and no members.
// IMPORT_PROOF=1 also commits the sample into a second gym of its own and reports how many imported member ids are
// not valid UUIDs (G17.api derives them with md5(...)::uuid, which sets no version or variant bits). It refuses any API
// other than the replay's.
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
  rpc(
    'gym_command_v1',
    { p_command: { id: randomUUID(), gymId, ownerId: user.id, kind, payload } },
    user.token,
  );

if (process.env.EMPTY_GYM === '1') {
  // For the timed-setup dry run: one owner and an empty gym (no plans, no members), nothing else.
  const tester = await account('tester', 'Dry Run Owner', 'en');
  const emptyGymId = randomUUID();
  record.emptyGymId = emptyGymId;
  save();
  need(
    await command(tester, emptyGymId, 'gym.create', {
      code: 'E17' + randomUUID().replaceAll('-', '').slice(0, 8).toUpperCase(),
      name: 'Dry Run Gym (disposable)',
      timezone: 'Asia/Kolkata',
    }),
    'empty gym.create',
  );
  console.log(`Empty gym ${emptyGymId} for ${tester.email}. Credentials in ${out} (mode 0600).`);
  process.exit(0);
}

if (process.env.IMPORT_GYMS === '1') {
  // For the file-upload journey: one owner and three empty gyms, each with the three plans the sample file names (MON, QTR,
  // ANN), no members. Each gym takes one import, so a second file never meets the first one's members.
  const tester = await account('tester', 'Upload Owner', 'en');
  record.importGyms = [];
  for (const letter of process.env.IMPORT_GYM_LETTERS ?? 'ABC') {
    const id = randomUUID();
    record.importGyms.push({ letter, id });
    save();
    need(
      await command(tester, id, 'gym.create', {
        code: `U${letter}` + randomUUID().replaceAll('-', '').slice(0, 8).toUpperCase(),
        name: `Upload Gym ${letter} (disposable)`,
        timezone: 'Asia/Kolkata',
      }),
      `gym ${letter}`,
    );
    for (const [code, months, feePaise] of [
      ['MON', 1, 150000],
      ['QTR', 3, 400000],
      ['ANN', 12, 1200000],
    ]) {
      need(
        await command(tester, id, 'plan.save', {
          planId: randomUUID(),
          baseVersion: 0,
          code,
          name: code,
          durationValue: months,
          durationUnit: 'months',
          feePaise,
          freezeDays: 30,
        }),
        `gym ${letter} plan ${code}`,
      );
    }
  }
  console.log(
    `${record.importGyms.length} upload gyms for ${tester.email}. Credentials in ${out} (mode 0600).`,
  );
  process.exit(0);
}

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

// The timed-setup sample, through the real import preview (nothing is saved here).
const csv = readFileSync(join(here, 'sample-150-members.csv'), 'utf8').trim().split('\n');
const header = csv[0].split(',');
const sampleRows = csv.slice(1).map((line, i) => ({
  row: i + 2,
  ...Object.fromEntries(line.split(',').map((v, j) => [header[j], v])),
}));
assert.equal(sampleRows.length, 150);
const importCommand = (user, gym, kind, payload) =>
  rpc(
    'gym_import_command_v1',
    { p_command: { id: randomUUID(), gymId: gym, kind, payload } },
    user.token,
  );
const batchId = randomUUID();
const preview = need(
  await importCommand(owner, gymId, 'import.preview', {
    batchId,
    mode: 'create',
    fileName: 'sample-150-members.csv',
    rows: sampleRows,
  }),
  'import.preview',
);
console.log('preview summary:', JSON.stringify(preview.summary));
assert.equal(preview.summary.valid, 150, 'the sample must preview as 150 valid rows');

// Twelve members with client-made ids, memberships (some already overdue), one payment, one prepared request.
const plans = need(
  await call(`/rest/v1/gym_plans?gym_id=eq.${gymId}&select=id,code,version`, { admin: true }),
  'plans',
);
const plan = Object.fromEntries(plans.map((x) => [x.code, x]));
const ids = {};
const names = [
  'Aarav Rao',
  'Diya Nair',
  'Kabir Kulkarni',
  'Meera Verma',
  'Rohan Iyer',
  'Anaya Shetty',
  'Vihaan Gill',
  'Isha Das',
  'Arjun Menon',
  'Saanvi Patil',
  'Reyansh Rao',
  'Tara Nair',
];
for (const [i, name] of names.entries()) {
  const n = i + 1;
  const memberId = randomUUID();
  ids[n] = memberId;
  need(
    await command(desk, gymId, 'member.save', {
      memberId,
      name,
      phone: `+9190000001${String(n).padStart(2, '0')}`,
      ageStatus: 'adult',
      joinedOn: '2026-10-01',
      noticeVersion: 'dev',
    }),
    `member ${n}`,
  );
  if (n <= 8) {
    const code = ['MON', 'QTR', 'ANN'][n % 3];
    need(
      await command(owner, gymId, 'membership.issue', {
        memberId,
        expectedRevision: 1,
        planId: plan[code].id,
        planVersion: plan[code].version,
        membershipId: randomUUID(),
        startsOn: `2026-10-${String(10 + n).padStart(2, '0')}`,
      }),
      `membership ${n}`,
    );
  }
}
need(
  await command(desk, gymId, 'payment.record', {
    memberId: ids[2],
    expectedRevision: 2,
    paymentId: randomUUID(),
    amountPaise: 50000,
    method: 'cash',
    receivedAt: new Date().toISOString(),
    reference: '',
  }),
  'payment.record',
);
need(
  await command(desk, gymId, 'request.prepare', {
    requestId: randomUUID(),
    memberId: ids[9],
    type: 'membership.issue',
    planId: plan.MON.id,
    planVersion: plan.MON.version,
    startsOn: '2026-12-06',
    reason: 'Asked at the desk',
  }),
  'request.prepare',
);
record.memberIds = ids;
save();

if (process.env.IMPORT_PROOF === '1') {
  // A gym of its own, so a bad imported id cannot spoil the screens above.
  const importer = await account('importer', 'G17 Import Proof Owner', 'en');
  const proofGym = randomUUID();
  record.proofGymId = proofGym;
  save();
  need(
    await command(importer, proofGym, 'gym.create', {
      code: 'P17' + randomUUID().replaceAll('-', '').slice(0, 8).toUpperCase(),
      name: 'G17 Import Proof (disposable)',
      timezone: 'Asia/Kolkata',
    }),
    'proof gym',
  );
  for (const code of ['MON', 'QTR', 'ANN']) {
    const p = plans.find((x) => x.code === code);
    need(
      await command(importer, proofGym, 'plan.save', {
        planId: randomUUID(),
        baseVersion: 0,
        code,
        name: code,
        durationValue: code === 'MON' ? 1 : code === 'QTR' ? 3 : 12,
        durationUnit: 'months',
        feePaise: p ? 100000 : 100000,
        freezeDays: 7,
      }),
      `proof plan ${code}`,
    );
  }
  const proofBatch = randomUUID();
  const proofPreview = need(
    await importCommand(importer, proofGym, 'import.preview', {
      batchId: proofBatch,
      mode: 'create',
      fileName: 'sample-150-members.csv',
      rows: sampleRows,
    }),
    'proof preview',
  );
  const committed = need(
    await importCommand(importer, proofGym, 'import.commit', {
      batchId: proofBatch,
      previewHash: proofPreview.previewHash,
      selectedRows: sampleRows.map((r) => r.row),
      noticeVersion: 'development-notice:v1',
    }),
    'proof commit',
  );
  console.log(
    'import commit:',
    JSON.stringify({ status: committed.status, saved: committed.saved, errors: committed.errors }),
  );
  const members = need(
    await call(`/rest/v1/gym_members?gym_id=eq.${proofGym}&select=id`, { admin: true }),
    'proof members',
  );
  const rfc = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  const invalid = members.filter((m) => !rfc.test(m.id)).length;
  console.log(
    `imported members: ${members.length}; ids that are not valid UUIDs (zod z.uuid, deep-link UUID): ${invalid}`,
  );
}
console.log(`Seeded run ${run}: gym ${gymId}. Credentials in ${out} (mode 0600).`);
