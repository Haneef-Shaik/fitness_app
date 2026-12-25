import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PUBLIC_NAMES, REPORT_URL } from '../staging/build-aab.mjs';
import { parseEnvText } from '../staging/env-file.mjs';

// The owner runs this once (docs/operations/BUG-LOOP.md): it makes the two environments of the Play release, which only main may
// use, and copies into them what it needs, from the git-ignored env files. "play-build" holds what ends up in the app anyway;
// "play" holds the signing key and the store credential, and waits for the owner's approval. Values travel on stdin and are
// never printed.
//   FITLOG_MAIN_CHECKOUT=<checkout> node scripts/release/ci-values.mjs --repo owner/name

/** Every secret and variable of each environment, by name; throws naming each one that has no value. */
export function playValues({ ops, app, readFile }) {
  const file = (path, encoding) => (path ? readFile(path, encoding) : '');
  const secrets = {
    ANDROID_UPLOAD_KEYSTORE_BASE64: file(ops.ANDROID_UPLOAD_KEYSTORE_PATH, 'base64'),
    ANDROID_UPLOAD_KEY_ALIAS: ops.ANDROID_UPLOAD_KEY_ALIAS,
    ANDROID_UPLOAD_KEYSTORE_PASSWORD: ops.ANDROID_UPLOAD_KEYSTORE_PASSWORD,
    PLAY_SERVICE_ACCOUNT_JSON: file(ops.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON_PATH, 'utf8'),
    REPORT_RELEASE_KEY: ops.REPORT_RELEASE_KEY,
    [REPORT_URL]: app[REPORT_URL],
  };
  const variables = Object.fromEntries(PUBLIC_NAMES.map((name) => [name, app[name]]));
  const missing = Object.entries({ ...secrets, ...variables })
    .filter(([, value]) => !value)
    .map(([name]) => name);
  if (missing.length) throw new Error(`no value yet for ${missing.join(', ')}`);
  return {
    'play-build': { secrets: { [REPORT_URL]: secrets[REPORT_URL] }, variables },
    play: { secrets, variables: {} },
  };
}

/** The numeric id GitHub wants for a reviewer: the person running this. */
function owner(exec) {
  const { status, stdout } = exec('gh', ['api', 'user', '--jq', '.id'], { encoding: 'utf8' });
  const id = Number(stdout);
  if (status !== 0 || !Number.isInteger(id) || id < 1) throw new Error('gh is not signed in');
  return id;
}

export function setPlayValues({ repo, values, exec, log = console.log }) {
  const reviewers = { play: [{ type: 'User', id: owner(exec) }], 'play-build': [] };
  for (const [name, group] of Object.entries(values))
    setEnvironment({ repo, name, group, reviewers: reviewers[name], exec, log });
}

function setEnvironment({ repo, name: target, group: values, reviewers, exec, log }) {
  const gh = (args, input, what) => {
    const { status } = exec('gh', args, { input, encoding: 'utf8' });
    if (status !== 0) throw new Error(`could not ${what} (gh exit ${status})`);
    log(what);
  };
  const environment = `repos/${repo}/environments/${target}`;
  const policy = {
    reviewers,
    deployment_branch_policy: { protected_branches: false, custom_branch_policies: true },
  };
  gh(
    ['api', '-X', 'PUT', environment, '--input', '-', '--silent'],
    JSON.stringify(policy),
    `make the ${target} environment`,
  );
  const listed = exec(
    'gh',
    ['api', `${environment}/deployment-branch-policies`, '--jq', '.branch_policies[].name'],
    {
      encoding: 'utf8',
    },
  );
  if (listed.status !== 0)
    throw new Error(`could not read the branch policy (gh exit ${listed.status})`);
  const branches = listed.stdout.split('\n').filter(Boolean);
  if (branches.some((name) => name !== 'main'))
    throw new Error(
      `the ${target} environment admits ${branches.join(', ')}; it may admit main only`,
    );
  if (!branches.length)
    gh(
      [
        'api',
        '-X',
        'POST',
        `${environment}/deployment-branch-policies`,
        '-f',
        'name=main',
        '--silent',
      ],
      undefined,
      `admit main only to ${target}`,
    );
  for (const [kind, group] of [
    ['secret', values.secrets],
    ['variable', values.variables],
  ])
    for (const [name, value] of Object.entries(group))
      gh(
        [kind, 'set', name, '--env', target, '--repo', repo],
        value,
        `set ${kind} ${name} in ${target}`,
      );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const main = process.env.FITLOG_MAIN_CHECKOUT;
    const repo = process.argv[process.argv.indexOf('--repo') + 1];
    if (!main || !process.argv.includes('--repo') || !repo)
      throw new Error('usage: see the header of scripts/release/ci-values.mjs');
    const env = (path) => parseEnvText(readFileSync(join(main, path), 'utf8'));
    const values = playValues({
      ops: env('.env.ops'),
      app: env('apps/mobile/.env.staging'),
      readFile: (path, encoding) => readFileSync(path, encoding),
    });
    setPlayValues({ repo, values, exec: spawnSync });
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
