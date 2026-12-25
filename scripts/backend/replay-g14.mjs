import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { readContent, seedSql } from '../food/seed-sql.mjs';
import {
  invokedDirectly,
  LOCAL_API_URL,
  localDatabase,
  projectId,
  psqlFailure,
  REPO_ROOT,
  spawnRunner,
} from './local-stack.mjs';

// A disposable local Supabase project for G14.data's fresh-replay proof of the licensed food catalogue. It is a copy of supabase/
// with its own project_id and 598xx ports, so it never shares a container, volume or port with the shared stack at 55321
// or with the other goals' replays (564xx to 566xx, 585xx, 599xx, 600xx). Usage:
//   node scripts/backend/replay-g14.mjs create|start|stop <empty directory>
//   node scripts/backend/replay-g14.mjs verify [empty directory]
// `verify` builds a fresh replay from the committed migrations, runs every G14.data suite on it, and always stops it and
// removes its containers and volumes afterwards. Suites take `<project directory> <API URL>` and bind to the replay
// through localDatabase / resolveTarget, which refuse any other target.

export const REPLAY_PROJECT_ID = 'fitlog_g14_replay';
export const REPLAY_API_URL = 'http://127.0.0.1:59821';
const PORTS = {
  55321: 59821,
  55322: 59822,
  55320: 59820,
  55329: 59829,
  55323: 59823,
  55324: 59824,
  55327: 59827,
  8183: 59828,
};
/** Any port setting in the shared stack's 553xx range, mapped or not. */
const SHARED_PORT = /^\s*\w*port\s*=\s*553\d\d\b/m;
/** Any port setting in another replay's range (564xx to 566xx, 585xx, 599xx, 600xx). */
const OTHER_REPLAY_PORT = /^\s*\w*port\s*=\s*(?:56[456]|585|599|600)\d\d\b/m;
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
    throw new Error('Not the G14.data replay project; refusing');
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

/** Every G14.data suite, with the arguments that bind it to the replay: [script, ...arguments after the directory]. */
export const REPLAY_SUITES = [
  ['scripts/backend/verify-catalogue-guards.mjs', REPLAY_API_URL],
  ['scripts/backend/verify-catalogue.mjs', REPLAY_API_URL],
  ['scripts/backend/verify-packaged-foods.mjs', REPLAY_API_URL],
];
/** Loads the committed catalogue seed (scripts/food/seed-sql.mjs) into the replay's own database, and into no other. */
export function loadSeed(
  dir,
  {
    sql = seedSql(readContent()),
    db = localDatabase({ projectDir: dir, expectedApiUrl: REPLAY_API_URL }),
  } = {},
) {
  const out = db.psql(['-q', '-f', '-'], sql);
  if (out.status !== 0) throw new Error(`loading the catalogue seed failed: ${psqlFailure(out)}`);
  return sql.length;
}
const runSuite = (script, args) =>
  spawnSync(process.execPath, [script, ...args], { cwd: REPO_ROOT, stdio: 'inherit' }).status;

/** Creates and starts a fresh replay, runs every suite on it, and always stops it. Returns the scripts that failed. */
export function verify(
  dir = mkdtempSync(join(tmpdir(), 'fitlog-g14-replay-')),
  { run = spawnRunner, suite = runSuite, seed = loadSeed } = {},
) {
  const target = create(dir);
  const failed = [];
  try {
    start(target, run);
    seed(target);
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
        ? `\nG14.data replay: ${failed.length} of ${REPLAY_SUITES.length} suites failed: ${failed.join(', ')}\n`
        : `\nG14.data replay: all ${REPLAY_SUITES.length} suites passed on a fresh ${REPLAY_PROJECT_ID} (${REPLAY_API_URL}); the replay was stopped\n`,
    );
    process.exitCode = failed.length ? 1 : 0;
  } else if (!commands[command] || !dir) {
    process.stderr.write(
      'usage: node scripts/backend/replay-g14.mjs create|start|stop <directory> | verify [directory]\n',
    );
    process.exitCode = 1;
  } else {
    commands[command](dir);
    process.stdout.write(`${command}: ${resolve(dir)} (${REPLAY_PROJECT_ID}, ${REPLAY_API_URL})\n`);
  }
}
