import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { verifyContracts } from './verify-contracts.mjs';
import { invokedDirectly, projectId, REPO_ROOT, spawnRunner } from './local-stack.mjs';

// A disposable local Supabase project for AP-1 (manage programmes, exercises and foods). It is a copy of supabase/ with its own
// project_id and 618xx ports, so it never shares a container, volume or port with the shared stack (553xx) or any other replay.
// `verify` builds it fresh from the committed migrations, runs every suite whose route goes through the router AP-1's migration
// recreates (plans, schedule, snapshots, food, history, logging, set merge, body) beside the new manage suite, lints the database,
// checks the contract, and always stops it and removes its containers and volumes. Usage:
//   node scripts/backend/replay-ap1.mjs create|start|stop <empty directory>
//   node scripts/backend/replay-ap1.mjs verify [empty directory]   (pnpm backend:test:replay-ap1)

export const AP1_PROJECT_ID = 'fitlog_ap1_replay';
export const AP1_PORT_BASE = 61820;
export const AP1_API_URL = `http://127.0.0.1:${AP1_PORT_BASE + 1}`;
const PORTS = {
  55321: AP1_PORT_BASE + 1,
  55322: AP1_PORT_BASE + 2,
  55320: AP1_PORT_BASE,
  55329: AP1_PORT_BASE + 9,
  55323: AP1_PORT_BASE + 3,
  55324: AP1_PORT_BASE + 4,
  55327: AP1_PORT_BASE + 7,
  8183: AP1_PORT_BASE + 8,
};
/** Any port setting in the shared stack's 553xx range, mapped or not. */
const SHARED_PORT = /^\s*\w*port\s*=\s*553\d\d\b/m;
/** A port in another disposable replay's range: 564xx up to 619xx, except this replay's own 6182x. */
const OTHER_REPLAY_PORT =
  /^\s*\w*port\s*=\s*(?:(?:56[4-9]|5[7-9]\d|60\d|61[0-7]|619)\d\d|618[013-9]\d)\b/m;
const EXCLUDED =
  'imgproxy,edge-runtime,studio,logflare,vector,supavisor,realtime,storage-api,postgres-meta';

/** The replay's config.toml text from the repository's. Throws if any shared-stack port or the shared project_id survives. */
export function ap1Config(text) {
  const out = text
    .replace(/^project_id = .*$/m, `project_id = "${AP1_PROJECT_ID}"`)
    .replace(/^(\s*(?:port|shadow_port|inspector_port)\s*=\s*)(\d+)\s*$/gm, (line, key, port) =>
      PORTS[port] ? `${key}${PORTS[port]}` : line,
    );
  if (projectId(out) !== AP1_PROJECT_ID)
    throw new Error('The replay config must name its own project_id');
  if (SHARED_PORT.test(out))
    throw new Error(
      `The replay config still uses a shared-stack port: ${SHARED_PORT.exec(out)[0].trim()}`,
    );
  if (OTHER_REPLAY_PORT.test(out))
    throw new Error(
      `The replay config uses another replay's port: ${OTHER_REPLAY_PORT.exec(out)[0].trim()}`,
    );
  if (!out.includes(`port = ${new URL(AP1_API_URL).port}`))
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
  writeFileSync(config, ap1Config(readFileSync(config, 'utf8')));
  return target;
}

function supabase(args, dir, run) {
  const config = readFileSync(join(resolve(dir), 'supabase', 'config.toml'), 'utf8');
  if (projectId(config) !== AP1_PROJECT_ID || SHARED_PORT.test(config))
    throw new Error('Not the AP-1 replay project; refusing');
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

/** Every suite whose route goes through the router AP-1 recreates, bound to this replay, then the AP-1 manage suite. */
export const AP1_SUITES = [
  ...[
    'verify-plans',
    'verify-schedule',
    'verify-snapshots',
    'verify-plans-guards',
    'verify-food',
    'verify-diary',
    'verify-food-guards',
    'verify-history',
    'verify-logging',
    'verify-set-merge',
    'verify-body',
    'verify-manage',
  ].map((name) => [`scripts/backend/${name}.mjs`, AP1_API_URL]),
];
const runSuite = (script, args) =>
  spawnSync(process.execPath, [script, ...args], { cwd: REPO_ROOT, stdio: 'inherit' }).status;

/** The database half of the contract check (private.contracts against the latest snapshot), bound to the replay. */
const replayContracts = (dir) =>
  verifyContracts({ projectDir: resolve(dir), expectedApiUrl: AP1_API_URL });

/** `supabase db lint` on the replay (the repository's own `pnpm backend:lint` step, bound to the replay): zero warnings and errors. */
const replayLint = (dir) =>
  spawnSync(process.execPath, ['scripts/ci/backend-ci.mjs', 'lint', resolve(dir), AP1_API_URL], {
    cwd: REPO_ROOT,
    stdio: 'inherit',
  }).status;

/** Creates and starts a fresh replay, runs the given suites (default: all), the SQL lint and the contract check on it, and always stops it. Returns the failures. */
export function verify(
  dir = mkdtempSync(join(tmpdir(), 'fitlog-ap1-replay-')),
  {
    run = spawnRunner,
    suite = runSuite,
    suites = AP1_SUITES,
    contracts = replayContracts,
    lint = replayLint,
  } = {},
) {
  const target = create(dir);
  const failed = [];
  try {
    start(target, run);
    for (const [script, ...rest] of suites)
      if (suite(script, [target, ...rest]) !== 0) failed.push(script);
    if (lint(target) !== 0) failed.push('backend:lint');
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
        ? `\nAP-1 replay: ${failed.length} of ${AP1_SUITES.length} suites failed: ${failed.join(', ')}\n`
        : `\nAP-1 replay: all ${AP1_SUITES.length} suites passed on a fresh ${AP1_PROJECT_ID} (${AP1_API_URL}); the replay was stopped\n`,
    );
    process.exitCode = failed.length ? 1 : 0;
  } else if (!commands[command] || !dir) {
    process.stderr.write(
      'usage: node scripts/backend/replay-ap1.mjs create|start|stop <directory> | verify [directory]\n',
    );
    process.exitCode = 1;
  } else {
    commands[command](dir);
    process.stdout.write(`${command}: ${resolve(dir)} (${AP1_PROJECT_ID}, ${AP1_API_URL})\n`);
  }
}
