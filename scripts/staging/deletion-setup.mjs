import { randomUUID } from 'node:crypto';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { accountRegister } from '../../supabase/functions/_shared/account/register.ts';
import { assertStagingTarget } from './deploy.mjs';
import { readNamed } from './env-file.mjs';
import { probeRegister } from './register-probe.mjs';
import { createTestUser } from './test-user.mjs';

// Account deletion and data export on STAGING (PL-5 box 3, QA-12 H4). worker-v1 does both, and needs two settings that a
// deploy does not make: the Vault secrets the database wakes it with, and the write-once register outside Supabase.
//   node scripts/staging/deletion-setup.mjs status       --env-file <.env.ops>   what is set, and requests waiting (reads only)
//        [--request <id>] also shows how far one deletion request is
//   node scripts/staging/deletion-setup.mjs wake         --env-file <.env.ops>   sets the two Vault secrets; run again after the
//                                                                                service-role key is rotated
//   node scripts/staging/deletion-setup.mjs register     --env-file <.env.ops>   checks the store, then sets its Edge secrets
//   node scripts/staging/deletion-setup.mjs export-check --env-file <.env.ops>   a new test account exports its data
//   node scripts/staging/deletion-setup.mjs erase-check  --env-file <.env.ops>   a new test account asks to be deleted; it is
//                                                                                gone about two hours later (`status` shows it)
// Only the staging project is reached, and no secret is printed. docs/operations/DELETION-REGISTER.md has the store's setup.

const NAMES = [
  'SUPABASE_ACCESS_TOKEN',
  'SUPABASE_STAGING_PROJECT_REF',
  'SUPABASE_STAGING_DB_PASSWORD',
];
export const STORE_NAMES = [
  'TOMBSTONE_S3_URL',
  'TOMBSTONE_S3_REGION',
  'TOMBSTONE_S3_ACCESS_KEY_ID',
  'TOMBSTONE_S3_SECRET_ACCESS_KEY',
];
const WAKE_NAMES = ['ai_worker_url', 'ai_worker_key'];
const COMMANDS = ['status', 'wake', 'register', 'export-check', 'erase-check'];
const CHECK_CREDENTIALS = join(homedir(), '.fitlog', 'staging-deletion-check.env');
/** The database wakes the worker once a minute, so an export is ready within two or three. */
const EXPORT_POLLS = 30;
const POLL_MS = 10_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const PRODUCTION = 'SUPABASE_PRODUCTION_PROJECT_REF';
const stdout = (text) => process.stdout.write(text);

const managementApi =
  (token) =>
  (path, init = {}) =>
    fetch(`https://api.supabase.com${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    });

const post = (body) => ({ method: 'POST', body: JSON.stringify(body) });

/** One query. A failure names its status only: a database message can quote the statement, which may hold a secret. */
async function query(api, ref, sql, { readOnly = true, parameters = [] } = {}) {
  const response = await api(
    `/v1/projects/${ref}/database/query`,
    post({ query: sql, parameters, read_only: readOnly }),
  );
  if (!response.ok) throw new Error(`the staging query failed with status ${response.status}`);
  return response.json();
}

/** The project's service-role token, which the function gateway and worker-v1 accept. A new-style secret key is not one. */
async function serviceToken(api, ref) {
  const response = await api(`/v1/projects/${ref}/api-keys?reveal=true`);
  if (!response.ok) throw new Error(`reading the staging keys failed: status ${response.status}`);
  const key = (await response.json()).find(({ name }) => name === 'service_role')?.api_key;
  const refusal = new Error('the project has no service_role token that worker-v1 would accept');
  if (typeof key !== 'string' || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(key)) throw refusal;
  const claims = JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString('utf8'));
  if (claims.role !== 'service_role') throw refusal;
  return key;
}

/** Creates or updates the two Vault secrets of private.ai_wake(). Safe to repeat. */
export async function setWake({ env, api, write = stdout }) {
  const ref = await assertStagingTarget({ env, api });
  const key = await serviceToken(api, ref);
  // The values are bound, never part of the statement: Postgres logs the text of a statement that fails.
  const rows = await query(
    api,
    ref,
    `with wanted(name, value) as (values ('ai_worker_url', $1::text), ('ai_worker_key', $2::text))
     select w.name, case when s.id is null then vault.create_secret(w.value, w.name)::text
       else vault.update_secret(s.id, w.value)::text end is not null as done
     from wanted w left join vault.secrets s on s.name = w.name`,
    { readOnly: false, parameters: [`https://${ref}.supabase.co/functions/v1/worker-v1`, key] },
  );
  if (!WAKE_NAMES.every((name) => rows.some((row) => row.name === name && row.done === true)))
    throw new Error('the database did not confirm both worker secrets');
  write(`staging worker wake: ${WAKE_NAMES.join(' and ')} are set\n`);
}

const awsSigner = async ({ accessKeyId, secretAccessKey, region }) => {
  const { AwsClient } = await import('aws4fetch');
  const client = new AwsClient({ accessKeyId, secretAccessKey, region, service: 's3', retries: 0 });
  return (url, init) => client.fetch(url, init);
};

/** Checks the store with the worker's own credential, and only then gives both to the worker. */
export async function setRegister({ env, api, signer = awsSigner, write = stdout }) {
  const ref = await assertStagingTarget({ env, api });
  // The worker also accepts a local http address, for tests. A hosted project never may.
  const secure = /^https:\/\//i.test(env.TOMBSTONE_S3_URL ?? '');
  // The worker's own reading of the settings: it must accept them, or every append would be refused as misconfigured.
  const refusal = await accountRegister(
    (name) => env[name],
    async () => async () => ({ status: 200 }),
  )
    .append({ actorId: randomUUID(), erasedAt: new Date().toISOString(), jobId: randomUUID() })
    .then(
      () => null,
      (error) => error.code,
    );
  if (refusal || !secure)
    throw new Error(
      'the worker would refuse these settings: TOMBSTONE_S3_URL must be a plain https bucket address, with a region and a key',
    );
  const send = await signer({
    accessKeyId: env.TOMBSTONE_S3_ACCESS_KEY_ID,
    secretAccessKey: env.TOMBSTONE_S3_SECRET_ACCESS_KEY,
    region: env.TOMBSTONE_S3_REGION,
  });
  const { passed, failed } = await probeRegister({ url: env.TOMBSTONE_S3_URL, send });
  for (const rule of passed) write(`  ok      ${rule}\n`);
  for (const rule of failed) write(`  FAILED  ${rule}\n`);
  if (failed.length)
    throw new Error('the store did not pass its check, so nothing was set on staging');
  const response = await api(
    `/v1/projects/${ref}/secrets`,
    post(STORE_NAMES.map((name) => ({ name, value: env[name] }))),
  );
  if (!response.ok) throw new Error(`setting the Edge secrets failed: status ${response.status}`);
  write('staging register: the store passed and the worker has its settings\n');
}

/** What is set, and what is waiting. Names and counts only. */
export async function readiness({ env, api, request }) {
  if (request !== undefined && !UUID.test(request)) throw new Error('that is not a request id');
  const ref = await assertStagingTarget({ env, api });
  const response = await api(`/v1/projects/${ref}/secrets`);
  if (!response.ok) throw new Error(`reading the secret names failed: status ${response.status}`);
  const edge = (await response.json()).map(({ name }) => name);
  const vault = await query(api, ref, 'select name from vault.secrets');
  const [requests] = await query(
    api,
    ref,
    `select count(*) filter (where completed_at is null)::int waiting, count(completed_at)::int completed,
       min(due_at) filter (where completed_at is null) due from private.account_erasures`,
  );
  const [asked] = request
    ? await query(api, ref, 'select private.account_deletion_status($1::uuid) as request', {
        parameters: [request],
      })
    : [];
  return {
    wake: WAKE_NAMES.every((name) => vault.some((secret) => secret.name === name)),
    register: STORE_NAMES.every((name) => edge.includes(name)),
    ...requests,
    ...asked,
  };
}

/** A member's calls: signs in with the saved check account and returns `rpc(name, body)`. */
async function checkMember({ env, api, write }) {
  const ref = await assertStagingTarget({ env, api });
  await createTestUser({ env, api, credentialsFile: CHECK_CREDENTIALS, write });
  const saved = readNamed(CHECK_CREDENTIALS, ['STAGING_TEST_EMAIL', 'STAGING_TEST_PASSWORD']);
  const keys = await (await api(`/v1/projects/${ref}/api-keys?reveal=true`)).json();
  const apikey = keys.find(({ type }) => type === 'publishable')?.api_key;
  const request = async (path, body, token = apikey) => {
    const response = await fetch(`https://${ref}.supabase.co${path}`, {
      ...post(body),
      headers: { apikey, Authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    });
    if (!response.ok) throw new Error(`${path.split('?')[0]} failed with ${response.status}`);
    return response.json();
  };
  const session = await request('/auth/v1/token?grant_type=password', {
    email: saved.STAGING_TEST_EMAIL,
    password: saved.STAGING_TEST_PASSWORD,
  });
  return (name, body = {}) => request(`/rest/v1/rpc/${name}`, body, session.access_token);
}

/** Proves the wake: the database calls the deployed worker, which builds this member's export. */
export async function exportCheck({
  member,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  write = stdout,
}) {
  const { jobId } = await member('account_export_request_v1', { p_operation_id: randomUUID() });
  let status = 'queued';
  for (let poll = 0; poll < EXPORT_POLLS; poll += 1) {
    status = (await member('account_exports_v1')).find((job) => job.jobId === jobId)?.status;
    if (status === 'succeeded') {
      write('staging export check: the hosted worker built the export\n');
      return { status };
    }
    if (status === 'failed') break;
    await sleep(POLL_MS);
  }
  throw new Error(`the export is still ${status}: the worker did not finish it`);
}

/** Starts a real deletion of a new test account, only when it can finish. */
export async function eraseCheck({ state, member, write = stdout }) {
  if (!state.wake || !state.register)
    throw new Error('staging is not ready to finish a deletion: see `status`');
  const rpc = await member();
  const { requestId, dueBy } = await rpc('account_deletion_request_v1', {
    p_operation_id: randomUUID(),
    p_confirmed: true,
  });
  write(
    `staging deletion check: request ${requestId}, due ${dueBy}; look at \`status --request ${requestId}\` in 2.5 hours\n`,
  );
}

const option = (args, flag) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined);

/** The named settings, and the production ref when the file has one, so that project is refused by its ref too. */
function readSettings(file, names) {
  const settings = readNamed(file, names);
  try {
    return { ...settings, ...readNamed(file, [PRODUCTION]) };
  } catch {
    return settings;
  }
}

/** A message without any value of the env file: a header or a URL that fails is quoted in its error. */
const scrub = (env, text) =>
  Object.values(env)
    .filter((value) => value.length >= 6)
    .reduce((clean, value) => clean.split(value).join('***'), String(text));

export async function main(
  [command, ...rest],
  { out = stdout, err = (text) => process.stderr.write(text), connect = managementApi } = {},
) {
  const file = option(rest, '--env-file');
  if (!COMMANDS.includes(command) || !file) {
    err(`usage: deletion-setup.mjs ${COMMANDS.join(' | ')} --env-file <.env.ops>\n`);
    return 2;
  }
  let env = {};
  try {
    env = readSettings(file, command === 'register' ? [...NAMES, ...STORE_NAMES] : NAMES);
    const api = connect(env.SUPABASE_ACCESS_TOKEN);
    const ports = { env, api, write: out };
    if (command === 'wake') await setWake(ports);
    else if (command === 'register') await setRegister(ports);
    else if (command === 'export-check')
      await exportCheck({ member: await checkMember(ports), write: out });
    else {
      const state = await readiness({ ...ports, request: option(rest, '--request') });
      if (command === 'erase-check')
        await eraseCheck({ state, member: () => checkMember(ports), write: out });
      else out(`${JSON.stringify(state, null, 2)}\n`);
    }
    return 0;
  } catch (error) {
    err(`${scrub(env, error.message)}\n`);
    return 1;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  main(process.argv.slice(2)).then((code) => (process.exitCode = code));
