import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chainPlan, refuseUnlessReplay, runChain } from './replay-g13-chain.mjs';
import {
  invokedDirectly,
  LOCAL_API_URL,
  projectId,
  REPO_ROOT,
  spawnRunner,
} from './local-stack.mjs';

// A disposable local Supabase project for sign-in (email, by password or code; no mobile number): the sign-in suite, the identity
// suites it must not break, and the device journeys. It is a copy of supabase/ with its own project_id and 607xx ports, so it never shares a
// container, volume or port with the shared stack at 55321 or with any other replay. Usage:
//   node scripts/backend/replay-g13.mjs create|start|stop <empty directory>
//   node scripts/backend/replay-g13.mjs verify [empty directory]
//   node scripts/backend/replay-g13.mjs chain <directory of a started replay>   the whole `pnpm backend:test` chain on this replay
// `verify` builds a fresh replay from the committed migrations and config, runs the suites below on it, and always stops it and
// removes its containers and volumes afterwards. Suites take `<project directory> <API URL>` and bind to the replay
// through localDatabase / resolveTarget, which refuse any other target.

export const REPLAY_PROJECT_ID = 'fitlog_g13_replay';
export const REPLAY_API_URL = 'http://127.0.0.1:60721';
const PORTS = {
  55321: 60721,
  55322: 60722,
  55320: 60720,
  55329: 60729,
  55323: 60723,
  55324: 60724,
  55327: 60727,
  8183: 60728,
};
/** Any port setting in the shared stack's 553xx range, mapped or not. */
const SHARED_PORT = /^\s*\w*port\s*=\s*553\d\d\b/m;
/** Any port setting of five digits or more outside this replay's 607xx range: another replay's, or the shared stack's. */
const OTHER_REPLAY_PORT = /^\s*\w*port\s*=\s*(?!607\d\d\b)\d{5,}\b/m;
const EXCLUDED =
  'imgproxy,edge-runtime,studio,logflare,vector,supavisor,realtime,storage-api,postgres-meta';

/** The replay's config.toml text from the repository's. Throws if any shared-stack port or the shared project_id survives. */
export function replayConfig(text) {
  const out = text
    .replace(/^project_id = .*$/m, `project_id = "${REPLAY_PROJECT_ID}"`)
    .replace(/^(\s*(?:port|shadow_port|inspector_port)\s*=\s*)(\d+)\s*$/gm, (line, key, port) =>
      PORTS[port] ? `${key}${PORTS[port]}` : line,
    );
  if (projectId(out) !== REPLAY_PROJECT_ID)
    throw new Error('The replay config must name its own project_id');
  if (SHARED_PORT.test(out))
    throw new Error(
      `The replay config still uses a shared-stack port: ${SHARED_PORT.exec(out)[0].trim()}`,
    );
  if (OTHER_REPLAY_PORT.test(out))
    throw new Error(
      `The replay config uses another replay's port: ${OTHER_REPLAY_PORT.exec(out)[0].trim()}`,
    );
  if (!out.includes(`port = ${new URL(REPLAY_API_URL).port}`))
    throw new Error('The replay API port was not applied');
  return out;
}

export function create(dir) {
  const target = resolve(dir);
  if (existsSync(target) && readdirSync(target).length)
    throw new Error(`${target} is not empty; refusing to overwrite it`);
  cpSync(join(REPO_ROOT, 'supabase'), join(target, 'supabase'), {
    recursive: true,
    filter: (path) => !/[/\\]\.(temp|branches)([/\\]|$)/.test(path),
  });
  const config = join(target, 'supabase', 'config.toml');
  writeFileSync(config, replayConfig(readFileSync(config, 'utf8')));
  return target;
}

function supabase(args, dir, run) {
  const config = readFileSync(join(resolve(dir), 'supabase', 'config.toml'), 'utf8');
  if (
    projectId(config) !== REPLAY_PROJECT_ID ||
    config.includes(`port = ${new URL(LOCAL_API_URL).port}`) ||
    SHARED_PORT.test(config)
  )
    throw new Error('Not the G13.test replay project; refusing');
  const out = run('pnpm', ['exec', 'supabase', ...args, '--workdir', resolve(dir)], {
    cwd: REPO_ROOT,
  });
  if (out.status !== 0)
    throw new Error(
      `supabase ${args[0]} failed (${out.status === null ? out.error : `exit ${out.status}`})`,
    );
}
export const start = (dir, run = spawnRunner) => supabase(['start', '-x', EXCLUDED], dir, run);
export const stop = (dir, run = spawnRunner) => supabase(['stop', '--no-backup'], dir, run);

/**
 * The sign-in suite, then the identity suites the new auth settings must not break (MB-1), each with the arguments that
 * bind it to the replay: [script, ...arguments after the directory].
 */
export const REPLAY_SUITES = [
  ['scripts/backend/verify-signin.mjs', REPLAY_API_URL],
  ['scripts/backend/verify-identity.mjs', REPLAY_API_URL],
  ['scripts/backend/verify-onboarding.mjs', REPLAY_API_URL],
  ['scripts/backend/verify-auth-email.mjs', REPLAY_API_URL],
  ['scripts/backend/verify-ac16.mjs', REPLAY_API_URL],
  ['scripts/backend/verify-identity-guards.mjs', REPLAY_API_URL],
];
const runSuite = (script, args) =>
  spawnSync(process.execPath, [script, ...args], { cwd: REPO_ROOT, stdio: 'inherit' }).status;

/** Creates and starts a fresh replay, runs every suite on it, and always stops it. Returns the scripts that failed. */
export function verify(
  dir = mkdtempSync(join(tmpdir(), 'fitlog-g13-replay-')),
  { run = spawnRunner, suite = runSuite } = {},
) {
  const target = create(dir);
  const failed = [];
  try {
    start(target, run);
    for (const [script, ...rest] of REPLAY_SUITES)
      if (suite(script, [target, ...rest]) !== 0) failed.push(script);
  } finally {
    stop(target, run);
  }
  return failed;
}

if (invokedDirectly(import.meta.url)) {
  const [command, dir] = process.argv.slice(2);
  const commands = { create, start: (d) => start(d), stop: (d) => stop(d) };
  if (command === 'verify') {
    const failed = verify(dir);
    process.stdout.write(
      failed.length
        ? `\nG13.test replay: ${failed.length} of ${REPLAY_SUITES.length} suites failed: ${failed.join(', ')}\n`
        : `\nG13.test replay: all ${REPLAY_SUITES.length} suites passed on a fresh ${REPLAY_PROJECT_ID} (${REPLAY_API_URL}); the replay was stopped\n`,
    );
    process.exitCode = failed.length ? 1 : 0;
  } else if (command === 'chain' && dir) {
    refuseUnlessReplay(dir);
    const script = JSON.parse(readFileSync(join(REPO_ROOT, 'package.json'), 'utf8')).scripts[
      'backend:test'
    ];
    const result = await runChain(chainPlan(script, resolve(dir), REPLAY_API_URL));
    process.stdout.write(
      `\nG13.test chain on ${REPLAY_PROJECT_ID}: ${result.passed} steps passed, ${result.failed.length} failed${result.failed.length ? ` (${result.failed.join(', ')})` : ''}, ${result.skipped.length} skipped (${result.skipped.join(', ')})\n`,
    );
    process.exitCode = result.failed.length ? 1 : 0;
  } else if (!commands[command] || !dir) {
    process.stderr.write(
      'usage: node scripts/backend/replay-g13.mjs create|start|stop|chain <directory> | verify [directory]\n',
    );
    process.exitCode = 1;
  } else {
    commands[command](dir);
    process.stdout.write(`${command}: ${resolve(dir)} (${REPLAY_PROJECT_ID}, ${REPLAY_API_URL})\n`);
  }
}
