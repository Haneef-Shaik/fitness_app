import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { verifyContracts } from './verify-contracts.mjs';
import { invokedDirectly, projectId, REPO_ROOT, spawnRunner } from './local-stack.mjs';
import { G17_REPLAY_SUITES } from './replay-g17.mjs';

// A disposable local Supabase project for G17.owner (decision D16: an owner id on gym_command_v1). It is a copy of supabase/ with
// its own project_id and 615xx ports, so it never shares a container, volume or port with the shared stack (553xx) or any other
// replay (564xx to 600xx). `verify` builds it fresh from the committed migrations, runs every suite that sends a gym command
// (the gym, plan and food suites, G17.api's finance, register, import and lifecycle suites) beside the new owner suite, checks the
// contract, and always stops it and removes its containers and volumes. Usage:
//   node scripts/backend/replay-g17owner.mjs create|start|stop <empty directory>
//   node scripts/backend/replay-g17owner.mjs verify [empty directory]   (pnpm backend:test:replay-g17owner)

export const G17OWNER_PROJECT_ID = 'fitlog_g17o_replay';
export const G17OWNER_PORT_BASE = 61520;
export const G17OWNER_API_URL = `http://127.0.0.1:${G17OWNER_PORT_BASE + 1}`;
const PORTS = {
  55321: G17OWNER_PORT_BASE + 1,
  55322: G17OWNER_PORT_BASE + 2,
  55320: G17OWNER_PORT_BASE,
  55329: G17OWNER_PORT_BASE + 9,
  55323: G17OWNER_PORT_BASE + 3,
  55324: G17OWNER_PORT_BASE + 4,
  55327: G17OWNER_PORT_BASE + 7,
  8183: G17OWNER_PORT_BASE + 8,
};
/** Any port setting in the shared stack's 553xx range, mapped or not. */
const SHARED_PORT = /^\s*\w*port\s*=\s*553\d\d\b/m;
/** A port in another disposable replay's range: 564xx up to 619xx, except this replay's own 6152x. */
const OTHER_REPLAY_PORT =
  /^\s*\w*port\s*=\s*(?:(?:56[4-9]|5[7-9]\d|60\d|61[0-4]|61[6-9])\d\d|615[013-9]\d)\b/m;
const EXCLUDED =
  'imgproxy,edge-runtime,studio,logflare,vector,supavisor,realtime,storage-api,postgres-meta';

/** The replay's config.toml text from the repository's. Throws if any shared-stack port or the shared project_id survives. */
export function g17ownerConfig(text) {
  const out = text
    .replace(/^project_id = .*$/m, `project_id = "${G17OWNER_PROJECT_ID}"`)
    .replace(/^(\s*(?:port|shadow_port|inspector_port)\s*=\s*)(\d+)\s*$/gm, (line, key, port) =>
      PORTS[port] ? `${key}${PORTS[port]}` : line,
    );
  if (projectId(out) !== G17OWNER_PROJECT_ID)
    throw new Error('The replay config must name its own project_id');
  if (SHARED_PORT.test(out))
    throw new Error(
      `The replay config still uses a shared-stack port: ${SHARED_PORT.exec(out)[0].trim()}`,
    );
  if (OTHER_REPLAY_PORT.test(out))
    throw new Error(
      `The replay config uses another replay's port: ${OTHER_REPLAY_PORT.exec(out)[0].trim()}`,
    );
  if (!out.includes(`port = ${new URL(G17OWNER_API_URL).port}`))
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
  writeFileSync(config, g17ownerConfig(readFileSync(config, 'utf8')));
  return target;
}

function supabase(args, dir, run) {
  const config = readFileSync(join(resolve(dir), 'supabase', 'config.toml'), 'utf8');
  if (projectId(config) !== G17OWNER_PROJECT_ID || SHARED_PORT.test(config))
    throw new Error('Not the G17.owner replay project; refusing');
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
 * Every suite that sends a gym command, bound to this replay: G17.api's list (main's identity suites, the gym, plan and food suites,
 * finance, register, import, lifecycle and freeze projection), without its timing run (a timing check belongs on a quiet machine),
 * plus the owner suite. Each entry is [script, ...arguments after the directory].
 */
export const G17OWNER_SUITES = [
  ...G17_REPLAY_SUITES.filter(([script]) => !script.endsWith('perf-register.mjs')).map(
    ([script]) => [script, G17OWNER_API_URL],
  ),
  ['scripts/backend/verify-gym-owner.mjs', G17OWNER_API_URL],
];
const runSuite = (script, args) =>
  spawnSync(process.execPath, [script, ...args], { cwd: REPO_ROOT, stdio: 'inherit' }).status;

/** The database half of the contract check (private.contracts against the latest snapshot), bound to the replay. */
const replayContracts = (dir) =>
  verifyContracts({ projectDir: resolve(dir), expectedApiUrl: G17OWNER_API_URL });

/** `supabase db lint` on the replay (the repository's own `pnpm backend:lint` step, bound to the replay): zero warnings and errors. */
const replayLint = (dir) =>
  spawnSync(
    process.execPath,
    ['scripts/ci/backend-ci.mjs', 'lint', resolve(dir), G17OWNER_API_URL],
    { cwd: REPO_ROOT, stdio: 'inherit' },
  ).status;

/** Creates and starts a fresh replay, runs the given suites (default: all), the SQL lint and the contract check on it, and always stops it. Returns the failures. */
export function verify(
  dir = mkdtempSync(join(tmpdir(), 'fitlog-g17owner-replay-')),
  {
    run = spawnRunner,
    suite = runSuite,
    suites = G17OWNER_SUITES,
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
        ? `\nG17.owner replay: ${failed.length} of ${G17OWNER_SUITES.length} suites failed: ${failed.join(', ')}\n`
        : `\nG17.owner replay: all ${G17OWNER_SUITES.length} suites passed on a fresh ${G17OWNER_PROJECT_ID} (${G17OWNER_API_URL}); the replay was stopped\n`,
    );
    process.exitCode = failed.length ? 1 : 0;
  } else if (!commands[command] || !dir) {
    process.stderr.write(
      'usage: node scripts/backend/replay-g17owner.mjs create|start|stop <directory> | verify [directory]\n',
    );
    process.exitCode = 1;
  } else {
    commands[command](dir);
    process.stdout.write(
      `${command}: ${resolve(dir)} (${G17OWNER_PROJECT_ID}, ${G17OWNER_API_URL})\n`,
    );
  }
}
