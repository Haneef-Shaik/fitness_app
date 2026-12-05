import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { verifyContracts } from './verify-contracts.mjs';
import {
  invokedDirectly,
  LOCAL_API_URL,
  projectId,
  REPO_ROOT,
  spawnRunner,
} from './local-stack.mjs';

// A disposable local Supabase project for G16.api's gym suites and guard mutation checks. It is a copy of supabase/ with
// its own project_id and 568xx ports, so it never shares a container, volume or port with the shared stack (553xx) or
// MB-1's replay (564xx). Every suite is bound to it through the project directory and API URL arguments, which the
// harness checks with `supabase status --workdir` before anything runs. Usage:
//   node scripts/backend/replay-gym.mjs create|start|stop <empty directory>
//   node scripts/backend/replay-gym.mjs verify [empty directory]   (pnpm backend:test:replay-gym)
// `verify` builds a fresh replay from the committed migrations, runs the gym suites on it, and always stops it and
// removes its containers and volumes afterwards.

export const GYM_REPLAY_PROJECT_ID = 'fitlog_g16_replay';
export const GYM_REPLAY_API_URL = 'http://127.0.0.1:56821';
const PORTS = {
  55321: 56821,
  55322: 56822,
  55320: 56820,
  55329: 56829,
  55323: 56823,
  55324: 56824,
  55327: 56827,
  8183: 56828,
};
/** Any port setting in the shared stack's 553xx range, mapped or not. */
const SHARED_PORT = /^\s*\w*port\s*=\s*553\d\d\b/m;
/** A port in the other disposable replays' ranges (MB-1 564xx, MB-2 565xx, MB-5 566xx, MB-1 follow-ups 567xx). */
const OTHER_REPLAY_PORT = /^\s*\w*port\s*=\s*56[4-7]\d\d\b/m;
const EXCLUDED =
  'imgproxy,edge-runtime,studio,logflare,vector,supavisor,realtime,storage-api,postgres-meta';

/** The replay's config.toml text from the repository's. Throws if any shared-stack port or the shared project_id survives. */
export function gymReplayConfig(text) {
  const out = text
    .replace(/^project_id = .*$/m, `project_id = "${GYM_REPLAY_PROJECT_ID}"`)
    .replace(/^(\s*(?:port|shadow_port|inspector_port)\s*=\s*)(\d+)\s*$/gm, (line, key, port) =>
      PORTS[port] ? `${key}${PORTS[port]}` : line,
    );
  if (projectId(out) !== GYM_REPLAY_PROJECT_ID)
    throw new Error('The replay config must name its own project_id');
  const shared = Object.keys(PORTS).filter((port) =>
    new RegExp(`^\\s*(port|shadow_port|inspector_port)\\s*=\\s*${port}\\s*$`, 'm').test(out),
  );
  if (shared.length)
    throw new Error(`The replay config still uses shared-stack port(s) ${shared.join(', ')}`);
  if (SHARED_PORT.test(out))
    throw new Error(
      `The replay config still uses a shared-stack port: ${SHARED_PORT.exec(out)[0].trim()}`,
    );
  if (OTHER_REPLAY_PORT.test(out))
    throw new Error(
      `The replay config uses another replay's port: ${OTHER_REPLAY_PORT.exec(out)[0].trim()}`,
    );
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
  writeFileSync(config, gymReplayConfig(readFileSync(config, 'utf8')));
  return target;
}

function supabase(args, dir, run) {
  const config = readFileSync(join(resolve(dir), 'supabase', 'config.toml'), 'utf8');
  if (
    projectId(config) !== GYM_REPLAY_PROJECT_ID ||
    config.includes(`port = ${new URL(LOCAL_API_URL).port}`) ||
    SHARED_PORT.test(config)
  )
    throw new Error('Not the G16.api replay project; refusing');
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

/** Every gym suite, with the arguments that bind it to the replay: [script, ...arguments after the directory]. */
export const GYM_REPLAY_SUITES = [
  ['scripts/backend/verify-gym.mjs', GYM_REPLAY_API_URL],
  ['scripts/backend/verify-freezes.mjs', GYM_REPLAY_API_URL],
  ['scripts/backend/verify-gym-tenancy.mjs', GYM_REPLAY_API_URL],
  ['scripts/backend/verify-gym-roles.mjs', GYM_REPLAY_API_URL],
  ['scripts/backend/verify-gym-jobs.mjs', GYM_REPLAY_API_URL],
  // Main's plan and food suites, so the replay shows they still pass beside the two G16 migrations.
  ['scripts/backend/verify-plans.mjs', GYM_REPLAY_API_URL],
  ['scripts/backend/verify-schedule.mjs', GYM_REPLAY_API_URL],
  ['scripts/backend/verify-snapshots.mjs', GYM_REPLAY_API_URL],
  ['scripts/backend/verify-plans-guards.mjs', GYM_REPLAY_API_URL],
  ['scripts/backend/verify-food.mjs', GYM_REPLAY_API_URL],
  ['scripts/backend/verify-diary.mjs', GYM_REPLAY_API_URL],
  ['scripts/backend/verify-food-guards.mjs', GYM_REPLAY_API_URL],
];
const runSuite = (script, args) =>
  spawnSync(process.execPath, [script, ...args], { cwd: REPO_ROOT, stdio: 'inherit' }).status;

/** The database half of the contract check (private.contracts against the latest snapshot), bound to the replay. */
const replayContracts = (dir) =>
  verifyContracts({ projectDir: resolve(dir), expectedApiUrl: GYM_REPLAY_API_URL });

/** Creates and starts a fresh replay, runs the given suites (default: all) and the contract check on it, and always stops it. Returns the failures. */
export function verify(
  dir = mkdtempSync(join(tmpdir(), 'fitlog-g16-replay-')),
  {
    run = spawnRunner,
    suite = runSuite,
    suites = GYM_REPLAY_SUITES,
    contracts = replayContracts,
  } = {},
) {
  const target = create(dir);
  const failed = [];
  try {
    start(target, run);
    for (const [script, ...rest] of suites)
      if (suite(script, [target, ...rest]) !== 0) failed.push(script);
    const checked = contracts(target);
    process.stdout.write(
      checked.problems.length
        ? `verify-contracts failed:\n- ${checked.problems.join('\n- ')}\n`
        : `${checked.line}\n`,
    );
    if (checked.problems.length) failed.push('verify-contracts');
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
        ? `\nG16.api replay: ${failed.length} of ${GYM_REPLAY_SUITES.length} suites failed: ${failed.join(', ')}\n`
        : `\nG16.api replay: all ${GYM_REPLAY_SUITES.length} suites passed on a fresh ${GYM_REPLAY_PROJECT_ID} (${GYM_REPLAY_API_URL}); the replay was stopped\n`,
    );
    process.exitCode = failed.length ? 1 : 0;
  } else if (!commands[command] || !dir) {
    process.stderr.write(
      'usage: node scripts/backend/replay-gym.mjs create|start|stop <directory> | verify [directory]\n',
    );
    process.exitCode = 1;
  } else {
    commands[command](dir);
    process.stdout.write(
      `${command}: ${resolve(dir)} (${GYM_REPLAY_PROJECT_ID}, ${GYM_REPLAY_API_URL})\n`,
    );
  }
}
