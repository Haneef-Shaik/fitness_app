// SC-5.staff evidence: seed the SC-5.staff replay (replay.mjs, 621xx) through auth and the API only.
//   REPLAY_DIR=<replay directory> node docs/evidence/SC-5.staff/tools/seed.mjs <credentials file>
// Creates, each activated through complete_onboarding (so each has a profile at setup step `units`, as every real staff
// account has: gym_roles.user_id references profiles):
//   owner      creates the gym (gym.create), English
//   desk       front desk of that gym, no register link: the staff-only account (English)
//   deskhi     front desk of that gym, no register link, Hindi profile
//   newmember  no role, no link: a new member, who must still meet the setup
// Refuses any API other than the replay's.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { chmodSync, writeFileSync } from 'node:fs';

const out = process.argv[2];
assert.ok(
  out && process.env.REPLAY_DIR,
  'usage: REPLAY_DIR=<dir> node seed.mjs <credentials file>',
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
assert.equal(config.API_URL, 'http://127.0.0.1:62021', 'The SC-5.staff replay only');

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
const need = (result, what) => {
  assert.equal(result.ok, true, `${what}: ${result.status} ${JSON.stringify(result.data)}`);
  return result.data;
};
const save = () => {
  writeFileSync(out, JSON.stringify(record), { mode: 0o600 });
  chmodSync(out, 0o600);
};

async function account(label, name, locale) {
  const email = `sc5s-${label}-${run}@example.invalid`;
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
        p_terms: 'sc5s-evidence',
        p_privacy: 'sc5s-evidence',
      },
      login.access_token,
    ),
    `onboard ${label}`,
  );
  return { ...record.users[label], token: login.access_token };
}

const owner = await account('owner', 'SC5S Evidence Owner', 'en');
const desk = await account('desk', 'SC5S Front Desk', 'en');
const deskhi = await account('deskhi', 'SC5S Front Desk Hindi', 'hi');
await account('newmember', 'SC5S New Member', 'en');

const gymId = randomUUID();
record.gymId = gymId;
need(
  await rpc(
    'gym_command_v1',
    {
      p_command: {
        id: randomUUID(),
        gymId,
        ownerId: owner.id,
        kind: 'gym.create',
        payload: {
          code: 'S5S' + randomUUID().replaceAll('-', '').slice(0, 8).toUpperCase(),
          name: 'SC5S Evidence Gym (disposable)',
          timezone: 'Asia/Kolkata',
        },
      },
    },
    owner.token,
  ),
  'gym.create',
);
for (const [user, role] of [
  [desk, 'front_desk'],
  [deskhi, 'front_desk'],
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
// The premise of the goal, proven on the database: a staff role cannot exist for an account with no profile.
const bare = need(
  await call('/auth/v1/admin/users', {
    method: 'POST',
    admin: true,
    body: {
      email: `sc5s-bare-${run}@example.invalid`,
      password: randomUUID() + 'aA1',
      email_confirm: true,
    },
  }),
  'create bare',
);
const refused = await call('/rest/v1/gym_roles', {
  method: 'POST',
  admin: true,
  body: { gym_id: gymId, user_id: bare.id, role: 'front_desk' },
});
record.noProfileRoleRefused = {
  ok: refused.ok,
  status: refused.status,
  message: refused.data?.message,
};
save();
console.log(
  `gym ${gymId}; role for an account with no profile: ${refused.ok ? 'ACCEPTED' : 'refused'} (${refused.data?.message ?? ''}). Credentials in ${out} (mode 0600).`,
);
process.exit(0);
