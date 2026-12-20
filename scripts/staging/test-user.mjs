import { randomBytes } from 'node:crypto';
import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertStagingTarget, apiGet } from './deploy.mjs';
import { readNamed } from './env-file.mjs';

// PL-2 box 2: creates (and later checks the rows of) the clearly named STAGING test account the phone run signs in with.
//   node scripts/staging/test-user.mjs create --env-file <.env.ops> [--credentials <file>]
//   node scripts/staging/test-user.mjs rotate --env-file <.env.ops> [--credentials <file>]
//   node scripts/staging/test-user.mjs rows   --env-file <.env.ops> [--credentials <file>]
// The account is confirmed through the auth admin API (the staging secret key is fetched into memory and never printed), so
// no email is sent, then taken through onboarding by the member's own RPCs, the path scripts/backend/verify-onboarding.mjs
// proves. Its address is on the reserved .invalid domain. The password goes in a private file OUTSIDE the repository
// (default ~/.fitlog/staging-test-account.env, mode 0600) and is never printed. `rows` counts the account's workout and meal
// rows with a read-only query through the Management API, ids and counts only.

const NAMES = [
  'SUPABASE_ACCESS_TOKEN',
  'SUPABASE_STAGING_PROJECT_REF',
  'SUPABASE_STAGING_DB_PASSWORD',
];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const DEFAULT_CREDENTIALS = join(homedir(), '.fitlog', 'staging-test-account.env');
/** The setup answers, in the server's step order (private.save_setup_step); the same ones the journey seed uses. */
const SETUP_STEPS = [
  ['units', { weightUnit: 'kg', lengthUnit: 'cm', timezone: 'Asia/Kolkata' }],
  ['experience', { experience: 'returning' }],
  ['schedule', { trainingDays: 3, equipment: ['full_gym'] }],
  ['goal', { goal: 'strength' }],
  ['body', { activity: 'moderate' }],
];

/** A letters-and-digits password (adb input mangles symbols). */
function newPassword() {
  return (
    randomBytes(21)
      .toString('base64')
      .replace(/[^A-Za-z0-9]/g, '')
      .padEnd(28, 'A')
      .slice(0, 28) + 'a1'
  );
}

/** The account: a reserved address, a letters-and-digits password, and a name that says what it is. */
export function testAccount(run) {
  if (!/^[a-z0-9-]{1,40}$/.test(run)) throw new Error('the run label must be plain');
  return {
    email: `pl2-staging-test-${run}@fitlog-staging.invalid`,
    password: newPassword(),
    name: 'STAGING TEST ACCOUNT (PL-2)',
  };
}

export async function createTestUser({
  env,
  api,
  send = fetch,
  credentialsFile = DEFAULT_CREDENTIALS,
  // date and time to the minute, so a retry after a half-finished run does not collide with the account it left behind
  run = new Date().toISOString().slice(0, 16).replace(/\D/g, ''),
  write = (t) => process.stdout.write(t),
}) {
  const call = api ?? apiGet(env.SUPABASE_ACCESS_TOKEN);
  const ref = await assertStagingTarget({ env, api: call });
  const keyResponse = await call(`/v1/projects/${ref}/api-keys?reveal=true`);
  if (!keyResponse.ok)
    throw new Error(`reading the staging keys failed with status ${keyResponse.status}`);
  const keys = await keyResponse.json();
  const admin = keys.find((key) => key.name === 'service_role')?.api_key;
  const publishable = keys.find((key) => key.type === 'publishable')?.api_key;
  if (!admin || !publishable)
    throw new Error('the staging project is missing its service-role or publishable key');
  const base = `https://${ref}.supabase.co`;
  const request = async (path, { body, token, adminCall = false }) => {
    const response = await send(`${base}${path}`, {
      method: 'POST',
      headers: {
        apikey: adminCall ? admin : publishable,
        Authorization: `Bearer ${token ?? admin}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify(body),
    });
    const text = await response.text();
    if (!response.ok)
      throw new Error(`${path.split('/').pop().split('?')[0]} failed with ${response.status}`);
    return text ? JSON.parse(text) : null;
  };
  const account = testAccount(run);
  const created = await request('/auth/v1/admin/users', {
    adminCall: true,
    body: {
      email: account.email,
      password: account.password,
      email_confirm: true,
      user_metadata: { test_account: true, display_name: account.name },
    },
  });
  const login = await request('/auth/v1/token?grant_type=password', {
    body: { email: account.email, password: account.password },
  });
  const token = login.access_token;
  await request('/rest/v1/rpc/complete_onboarding', {
    token,
    body: {
      p_name: account.name,
      p_dob: '1995-01-01',
      p_timezone: 'Asia/Kolkata',
      p_locale: 'en',
      p_terms: 'pl2-staging',
      p_privacy: 'pl2-staging',
    },
  });
  let profile = null;
  for (const [step, answers] of SETUP_STEPS)
    profile = await request('/rest/v1/rpc/save_setup_step_v1', {
      token,
      body: { p_step: step, p_answers: answers },
    });
  if (profile?.setup_step !== 'done')
    throw new Error(`setup ended at ${profile?.setup_step ?? 'nothing'}, not done`);
  mkdirSync(dirname(credentialsFile), { recursive: true, mode: 0o700 });
  writeFileSync(
    credentialsFile,
    `STAGING_TEST_EMAIL=${account.email}\nSTAGING_TEST_PASSWORD=${account.password}\nSTAGING_TEST_USER_ID=${created.id}\n`,
    { mode: 0o600 },
  );
  chmodSync(credentialsFile, 0o600);
  write(`staging test account created: user ${created.id}; credentials in ${credentialsFile}\n`);
  return { userId: created.id, email: account.email };
}

/**
 * Gives the saved test account a new password through the auth admin API and rewrites the private file. The new value is never
 * printed or returned; the file keeps its old content if the call fails.
 */
export async function rotateTestPassword({
  env,
  api,
  send = fetch,
  credentialsFile = DEFAULT_CREDENTIALS,
  write = (text) => process.stdout.write(text),
}) {
  const call = api ?? apiGet(env.SUPABASE_ACCESS_TOKEN);
  const ref = await assertStagingTarget({ env, api: call });
  const saved = readNamed(credentialsFile, ['STAGING_TEST_EMAIL', 'STAGING_TEST_USER_ID']);
  if (!UUID.test(saved.STAGING_TEST_USER_ID)) throw new Error('the saved user id is not a uuid');
  const keyResponse = await call(`/v1/projects/${ref}/api-keys?reveal=true`);
  if (!keyResponse.ok)
    throw new Error(`reading the staging keys failed with status ${keyResponse.status}`);
  const admin = (await keyResponse.json()).find((key) => key.name === 'service_role')?.api_key;
  if (!admin) throw new Error('the staging project is missing its service-role key');
  const password = newPassword();
  const response = await send(
    `https://${ref}.supabase.co/auth/v1/admin/users/${saved.STAGING_TEST_USER_ID}`,
    {
      method: 'PUT',
      headers: {
        apikey: admin,
        Authorization: `Bearer ${admin}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ password }),
    },
  );
  if (!response.ok) throw new Error(`users failed with ${response.status}`);
  writeFileSync(
    credentialsFile,
    `STAGING_TEST_EMAIL=${saved.STAGING_TEST_EMAIL}\nSTAGING_TEST_PASSWORD=${password}\nSTAGING_TEST_USER_ID=${saved.STAGING_TEST_USER_ID}\n`,
    { mode: 0o600 },
  );
  chmodSync(credentialsFile, 0o600);
  write(
    `staging test account password rotated for user ${saved.STAGING_TEST_USER_ID}; new value in ${credentialsFile}\n`,
  );
  return { userId: saved.STAGING_TEST_USER_ID };
}

/** Counts of one account's rows, as one read-only query. The id is checked as a uuid before it is put in the text. */
export function rowCountsSql(userId) {
  if (!UUID.test(userId)) throw new Error('the owner must be a uuid');
  return `select
 (select count(*) from public.workout_sessions where owner_id = '${userId}' and status = 'completed' and deleted_at is null) as completed_sessions,
 (select count(*) from public.performed_sets where owner_id = '${userId}' and deleted_at is null) as sets,
 (select count(*) from public.meal_items where owner_id = '${userId}' and deleted_at is null) as meal_items`;
}

async function main(argv) {
  const [command] = argv;
  const at = (flag) => (argv.includes(flag) ? argv[argv.indexOf(flag) + 1] : undefined);
  const env = { ...process.env, ...(at('--env-file') ? readNamed(at('--env-file'), NAMES) : {}) };
  const credentialsFile = at('--credentials') ?? DEFAULT_CREDENTIALS;
  if (command === 'create') {
    await createTestUser({ env, credentialsFile });
    return 0;
  }
  if (command === 'rotate') {
    await rotateTestPassword({ env, credentialsFile });
    return 0;
  }
  if (command === 'rows') {
    const ref = await assertStagingTarget({ env });
    const { STAGING_TEST_USER_ID } = readNamed(credentialsFile, ['STAGING_TEST_USER_ID']);
    const response = await fetch(`https://api.supabase.com/v1/projects/${ref}/database/query`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.SUPABASE_ACCESS_TOKEN}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ query: rowCountsSql(STAGING_TEST_USER_ID), read_only: true }),
    });
    if (!response.ok) throw new Error(`the read-only query failed with status ${response.status}`);
    process.stdout.write(
      `staging rows for test user ${STAGING_TEST_USER_ID}: ${JSON.stringify((await response.json())[0])}\n`,
    );
    return 0;
  }
  process.stderr.write(
    'usage: test-user.mjs create|rotate|rows --env-file <.env.ops> [--credentials <file>]\n',
  );
  return 2;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then(
    (code) => (process.exitCode = code),
    (error) => {
      process.stderr.write(`${error.message}\n`);
      process.exitCode = 1;
    },
  );
}
