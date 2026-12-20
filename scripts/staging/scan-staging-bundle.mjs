import { fileURLToPath } from 'node:url';
import { assertStagingTarget, apiGet, scrubber } from './deploy.mjs';
import { readNamed } from './env-file.mjs';
import { main } from './scan-privileged.mjs';

// PL-2 box 3: the privileged-key scan (scan-privileged.mjs) for a staging build, with the staging project's own secret and
// service-role keys fetched into memory (Management API, after the staging-target check) and looked for by value, together
// with the operator access token and database password. Nothing is printed but file names and kinds.
//   node scripts/staging/scan-staging-bundle.mjs <export directory or .apk> [--env-file <.env.ops>]

/** The staging project's secret key and legacy service-role key, by value. */
export async function privilegedKeys({ env, api }) {
  const call = api ?? apiGet(env.SUPABASE_ACCESS_TOKEN);
  const ref = await assertStagingTarget({ env, api: call });
  const response = await call(`/v1/projects/${ref}/api-keys?reveal=true`);
  if (!response.ok)
    throw new Error(`reading the staging keys failed with status ${response.status}`);
  const keys = (await response.json())
    .filter((key) => key.type === 'secret' || key.name === 'service_role')
    .map((key) => key.api_key)
    .filter(Boolean)
    .sort();
  if (!keys.length)
    throw new Error(
      'the staging project reported no privileged key, so the scan would look for nothing',
    );
  return keys;
}

const NAMES = [
  'SUPABASE_ACCESS_TOKEN',
  'SUPABASE_STAGING_PROJECT_REF',
  'SUPABASE_STAGING_DB_PASSWORD',
];

export async function scanStagingBundle(
  argv,
  { env = process.env, api, stdout = process.stdout, stderr = process.stderr } = {},
) {
  const at = argv.indexOf('--env-file');
  const merged = at >= 0 ? { ...env, ...readNamed(argv[at + 1], NAMES) } : env;
  try {
    const keys = await privilegedKeys({ env: merged, api });
    const target = argv.find((arg, i) => !arg.startsWith('--') && argv[i - 1] !== '--env-file');
    const operator = [merged.SUPABASE_ACCESS_TOKEN, merged.SUPABASE_STAGING_DB_PASSWORD];
    return main(target ? [target] : [], {
      stdout,
      stderr,
      env: {},
      extraKnown: [...keys, ...operator],
    });
  } catch (error) {
    stderr.write(`staging bundle scan refused: ${scrubber(merged)(error.message)}\n`);
    return 2;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  scanStagingBundle(process.argv.slice(2)).then((code) => (process.exitCode = code));
