import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { verifyContracts } from './verify-contracts.mjs';
import { verifyFixtures } from './verify-fixtures.mjs';
import {
  invokedDirectly,
  LOCAL_API_URL,
  projectId,
  REPO_ROOT,
  spawnRunner,
} from './local-stack.mjs';

// A disposable local Supabase project for MB-4: the history and analytics suite, the regression suites of the goals whose
// routes MB-4's router passes through (plans, sessions, food), the contract check, the training.v1 SQL fixture check and the
// guard mutation checks. It is a copy of supabase/ with its own project_id and 582xx ports, so it never shares a container,
// volume or port with the shared stack at 55321 or with any other replay (564xx to 570xx, 580xx, 590xx). Usage:
//   node scripts/backend/replay-history.mjs create|start|stop <empty directory>
//   node scripts/backend/replay-history.mjs verify [empty directory]   (pnpm backend:test:replay:history)
// `verify` builds a fresh replay from the committed migrations, runs every suite and both checks on it, and always stops it
// and removes its containers and volumes afterwards. Suites take `<project directory> <API URL>` and bind to the replay
// through localDatabase / resolveTarget, which refuse any other target.

export const REPLAY_PROJECT_ID = 'fitlog_mb4_replay';
export const REPLAY_API_URL = 'http://127.0.0.1:58221';
const PORTS = {
  55321: 58221,
  55322: 58222,
  55320: 58220,
  55329: 58229,
  55323: 58223,
  55324: 58224,
  55327: 58227,
  8183: 58228,
};
/** Any port setting in the shared stack's 553xx range, mapped or not. */
const SHARED_PORT = /^\s*\w*port\s*=\s*553\d\d\b/m;
/** Any port setting in another replay's range: 564xx to 569xx, 570xx (G17.api, and its 57000-57990 bases), 580xx, 590xx. */
const OTHER_REPLAY_PORT = /^\s*\w*port\s*=\s*(56[4-9]\d\d|57\d\d\d|580\d\d|590\d\d)\b/m;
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
    throw new Error('Not the MB-4 replay project; refusing');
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
 * Every suite, with the arguments that bind it to the replay: [script, ...arguments after the directory]. MB-4's suite first,
 * then the suites whose routes go through the router MB-4 recreates (sessions, plans, food) and the identity suite.
 */
export const REPLAY_SUITES = [
  'verify-history',
  'verify-logging',
  'verify-plans',
  'verify-schedule',
  'verify-snapshots',
  'verify-plans-guards',
  'verify-food',
  'verify-diary',
  'verify-food-guards',
  'verify-identity',
].map((name) => [`scripts/backend/${name}.mjs`, REPLAY_API_URL]);
const runSuite = (script, args) =>
  spawnSync(process.execPath, [script, ...args], { cwd: REPO_ROOT, stdio: 'inherit' }).status;

/** The database half of the contract check (private.contracts against the latest snapshot), bound to the replay. */
const replayContracts = (dir) =>
  verifyContracts({ projectDir: resolve(dir), expectedApiUrl: REPLAY_API_URL });
/** The training.v1 SQL check (verify-fixtures), bound to the replay. */
const replayFixtures = (dir) =>
  verifyFixtures({ projectDir: resolve(dir), expectedApiUrl: REPLAY_API_URL });
const report = (name, checked, failed) => {
  process.stdout.write(
    checked.problems.length
      ? `${name} failed:\n- ${checked.problems.join('\n- ')}\n`
      : `${checked.line}\n`,
  );
  if (checked.problems.length) failed.push(name);
};

/** Creates and starts a fresh replay, runs the suites and both checks on it, and always stops it. Returns what failed. */
export function verify(
  dir = mkdtempSync(join(tmpdir(), 'fitlog-mb4-replay-')),
  {
    run = spawnRunner,
    suite = runSuite,
    suites = REPLAY_SUITES,
    contracts = replayContracts,
    fixtures = replayFixtures,
  } = {},
) {
  const target = create(dir);
  const failed = [];
  try {
    start(target, run);
    for (const [script, ...rest] of suites)
      if (suite(script, [target, ...rest]) !== 0) failed.push(script);
    report('verify-contracts', contracts(target), failed);
    report('verify-fixtures', fixtures(target), failed);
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
        ? `\nMB-4 replay: ${failed.length} failed: ${failed.join(', ')}\n`
        : `\nMB-4 replay: all ${REPLAY_SUITES.length} suites, the contract check and the training.v1 fixture check passed on a fresh ${REPLAY_PROJECT_ID} (${REPLAY_API_URL}); the replay was stopped\n`,
    );
    process.exitCode = failed.length ? 1 : 0;
  } else if (!commands[command] || !dir) {
    process.stderr.write(
      'usage: node scripts/backend/replay-history.mjs create|start|stop <directory> | verify [directory]\n',
    );
    process.exitCode = 1;
  } else {
    commands[command](dir);
    process.stdout.write(`${command}: ${resolve(dir)} (${REPLAY_PROJECT_ID}, ${REPLAY_API_URL})\n`);
  }
}
