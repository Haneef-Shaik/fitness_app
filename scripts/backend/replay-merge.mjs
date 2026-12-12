import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  invokedDirectly,
  LOCAL_API_URL,
  projectId,
  REPO_ROOT,
  spawnRunner,
} from './local-stack.mjs';

// A disposable local Supabase project for MB-3.merge (set conflicts, PRD 20.3): the two-device merge checks, their guard
// mutation checks and the SQL lint. It is a copy of supabase/ with its own project_id and 600xx ports, so it never shares a
// container, volume or port with the shared stack at 55321 or with the MB-1 to MB-3 (564xx to 567xx), MB-7 (588xx) and
// PL-1 CI (599xx) replays. Usage:
//   node scripts/backend/replay-merge.mjs create|start|stop <empty directory>
//   node scripts/backend/replay-merge.mjs verify [empty directory]
// `verify` builds a fresh replay from the committed migrations, runs the MB-3 logging suite on it, and always stops it and
// removes its containers and volumes afterwards. Suites take `<project directory> <API URL>` and bind to the replay
// through localDatabase / resolveTarget, which refuse any other target.

export const REPLAY_PROJECT_ID = 'fitlog_mb3merge_replay';
export const REPLAY_API_URL = 'http://127.0.0.1:60021';
const PORTS = {
  55321: 60021,
  55322: 60022,
  55320: 60020,
  55329: 60029,
  55323: 60023,
  55324: 60024,
  55327: 60027,
  8183: 60028,
};
/** Any port setting in the shared stack's 553xx range, mapped or not. */
const SHARED_PORT = /^\s*\w*port\s*=\s*553\d\d\b/m;
/** Any port setting in another replay's range: MB-1 to MB-3 (564xx to 567xx), MB-7 (588xx) and PL-1 CI (599xx). */
const OTHER_REPLAY_PORT = /^\s*\w*port\s*=\s*(?:56[4567]|588|599)\d\d\b/m;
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
    throw new Error('Not the MB-3.merge replay project; refusing');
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

/** Every MB-3 and MB-3.merge suite, with the arguments that bind it to the replay: [script, ...arguments after the directory]. */
export const REPLAY_SUITES = [
  ['scripts/backend/verify-logging.mjs', REPLAY_API_URL],
  ['scripts/backend/verify-set-merge.mjs', REPLAY_API_URL],
];
const runSuite = (script, args) =>
  spawnSync(process.execPath, [script, ...args], { cwd: REPO_ROOT, stdio: 'inherit' }).status;

/** Creates and starts a fresh replay, runs every suite on it, and always stops it. Returns the scripts that failed. */
export function verify(
  dir = mkdtempSync(join(tmpdir(), 'fitlog-mb3-replay-')),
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
        ? `\nMB-3 replay: ${failed.length} of ${REPLAY_SUITES.length} suites failed: ${failed.join(', ')}\n`
        : `\nMB-3 replay: all ${REPLAY_SUITES.length} suites passed on a fresh ${REPLAY_PROJECT_ID} (${REPLAY_API_URL}); the replay was stopped\n`,
    );
    process.exitCode = failed.length ? 1 : 0;
  } else if (!commands[command] || !dir) {
    process.stderr.write(
      'usage: node scripts/backend/replay-merge.mjs create|start|stop <directory> | verify [directory]\n',
    );
    process.exitCode = 1;
  } else {
    commands[command](dir);
    process.stdout.write(`${command}: ${resolve(dir)} (${REPLAY_PROJECT_ID}, ${REPLAY_API_URL})\n`);
  }
}
