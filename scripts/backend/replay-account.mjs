import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { verifyContracts } from './verify-contracts.mjs';
import { verifyBodyFixtures } from './verify-body-fixtures.mjs';
import { verifyFixtures } from './verify-fixtures.mjs';
import {
  invokedDirectly,
  LOCAL_API_URL,
  projectId,
  REPO_ROOT,
  spawnRunner,
} from './local-stack.mjs';

// A disposable local Supabase project for MB-7: account export, erasure with the tombstone register, the notification inbox
// and reminders, and the public deletion request, with the regression suites of every goal whose functions MB-7 recreates
// (onboarding, member_active, the photo and gym routes), the contract check and both SQL fixture checks. It runs the Storage
// API and the Edge runtime, because erasure deletes photo objects through Storage and the photo suite needs its function.
// It is a copy of supabase/ with its own project_id and 588xx ports, so it never shares a container, volume or port with the
// shared stack at 55321 or with any other replay (564xx to 579xx, 580xx, 582xx, 584xx, 590xx). Usage:
//   node scripts/backend/replay-account.mjs create|start|stop <empty directory>
//   node scripts/backend/replay-account.mjs verify [empty directory]   (pnpm backend:test:replay:account)
// `verify` builds a fresh replay from the committed migrations, runs every suite and the checks on it, and always stops it
// and removes its containers and volumes afterwards.

export const REPLAY_PROJECT_ID = 'fitlog_mb7_replay';
export const REPLAY_API_URL = 'http://127.0.0.1:58821';
const PORTS = {
  55321: 58821,
  55322: 58822,
  55320: 58820,
  55329: 58829,
  55323: 58823,
  55324: 58824,
  55327: 58827,
  8183: 58828,
};
/** Any port setting in the shared stack's 553xx range, mapped or not. */
const SHARED_PORT = /^\s*\w*port\s*=\s*553\d\d\b/m;
/** Any port setting in another replay's range: 564xx to 579xx, 580xx, 582xx (MB-4), 584xx (MB-6) and 590xx. */
const OTHER_REPLAY_PORT =
  /^\s*\w*port\s*=\s*(56[4-9]\d\d|57\d\d\d|580\d\d|582\d\d|584\d\d|590\d\d)\b/m;
/** Storage and the Edge runtime stay on: erasure deletes objects through Storage, and the photo suite needs its function. */
export const EXCLUDED = 'imgproxy,studio,logflare,vector,supavisor,realtime,postgres-meta';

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
    throw new Error('Not the MB-7 replay project; refusing');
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
 * Every suite, with the arguments that bind it to the replay. MB-7's suites first, then the identity, member and gym suites
 * whose functions or foreign keys MB-7 recreates or re-points.
 */
export const REPLAY_SUITES = [
  'verify-account',
  'verify-erasure',
  'verify-inbox',
  // QA-3.rest: the time-zone rules (AC16) and the real worker-process crash and restart (AC32) on the same replay.
  'verify-timezone',
  'verify-worker-crash',
  'verify-body',
  'verify-photos',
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
  'verify-onboarding',
  'verify-identity-guards',
  // The gym suites: MB-7 re-points every gym actor reference from profiles to private.actors.
  'verify-gym',
  'verify-freezes',
  'verify-gym-tenancy',
  'verify-gym-roles',
  'verify-gym-jobs',
  'verify-gym-finance',
  'verify-gym-register',
  'verify-gym-import',
  'verify-gym-lifecycle',
].map((name) => [`scripts/backend/${name}.mjs`, REPLAY_API_URL]);
const runSuite = (script, args) =>
  spawnSync(process.execPath, [script, ...args], { cwd: REPO_ROOT, stdio: 'inherit' }).status;

const replayContracts = (dir) =>
  verifyContracts({ projectDir: resolve(dir), expectedApiUrl: REPLAY_API_URL });
const replayFixtures = (dir) =>
  verifyFixtures({ projectDir: resolve(dir), expectedApiUrl: REPLAY_API_URL });
const replayBodyFixtures = (dir) =>
  verifyBodyFixtures({ projectDir: resolve(dir), expectedApiUrl: REPLAY_API_URL });
const report = (name, checked, failed) => {
  process.stdout.write(
    checked.problems.length
      ? `${name} failed:\n- ${checked.problems.join('\n- ')}\n`
      : `${checked.line}\n`,
  );
  if (checked.problems.length) failed.push(name);
};

/** Creates and starts a fresh replay, runs the suites and the checks on it, and always stops it. Returns what failed. */
export function verify(
  dir = mkdtempSync(join(tmpdir(), 'fitlog-mb7-replay-')),
  {
    run = spawnRunner,
    suite = runSuite,
    suites = REPLAY_SUITES,
    contracts = replayContracts,
    fixtures = replayFixtures,
    bodyFixtures = replayBodyFixtures,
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
    report('verify-body-fixtures', bodyFixtures(target), failed);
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
        ? `\nMB-7 replay: ${failed.length} failed: ${failed.join(', ')}\n`
        : `\nMB-7 replay: all ${REPLAY_SUITES.length} suites, the contract check and both SQL fixture checks passed on a fresh ${REPLAY_PROJECT_ID} (${REPLAY_API_URL}); the replay was stopped\n`,
    );
    process.exitCode = failed.length ? 1 : 0;
  } else if (!commands[command] || !dir) {
    process.stderr.write(
      'usage: node scripts/backend/replay-account.mjs create|start|stop <directory> | verify [directory]\n',
    );
    process.exitCode = 1;
  } else {
    commands[command](dir);
    process.stdout.write(`${command}: ${resolve(dir)} (${REPLAY_PROJECT_ID}, ${REPLAY_API_URL})\n`);
  }
}
