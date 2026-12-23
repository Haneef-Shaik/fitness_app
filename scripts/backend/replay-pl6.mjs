import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { verifyContracts } from './verify-contracts.mjs';
import { invokedDirectly, projectId, REPO_ROOT, spawnRunner } from './local-stack.mjs';
import { EXCLUDED, REPLAY_SUITES as ACCOUNT_SUITES } from './replay-account.mjs';

// A disposable local Supabase project for PL-6 (push). It is a copy of supabase/ with its own project_id and 642xx ports, so it
// never shares a container, volume or port with the shared stack at 55321 or with any other replay. It runs the Storage API and
// the Edge runtime (the push function and account erasure need them). `verify` builds it fresh from the committed migrations,
// runs the push suite with every suite of the MB-7 replay (account, erasure and inbox first), the SQL lint and the contract
// check, and always stops it and removes its containers and volumes. Usage:
//   node scripts/backend/replay-pl6.mjs create|start|stop <empty directory>
//   node scripts/backend/replay-pl6.mjs verify [empty directory]   (pnpm backend:test:replay-pl6)

export const PL6_PROJECT_ID = 'fitlog_pl6_replay';
export const PL6_API_URL = 'http://127.0.0.1:64201';
const PORTS = {
  55321: 64201,
  55322: 64202,
  55320: 64200,
  55329: 64209,
  55323: 64203,
  55324: 64204,
  55327: 64207,
  8183: 64208,
};
/** Any port setting in the shared stack's 553xx range, mapped or not. */
const SHARED_PORT = /^\s*\w*port\s*=\s*553\d\d\b/m;
/** Any port setting that is not one of this replay's own (642xx). */
const FOREIGN_PORT = /^\s*(?:port|shadow_port|inspector_port)\s*=\s*(?!642\d\d\s*$)\d+\s*$/m;

/** The replay's config.toml text from the repository's. Throws if any shared-stack port or the shared project_id survives. */
export function pl6Config(text) {
  const out = text
    .replace(/^project_id = .*$/m, `project_id = "${PL6_PROJECT_ID}"`)
    .replace(/^(\s*(?:port|shadow_port|inspector_port)\s*=\s*)(\d+)\s*$/gm, (line, key, port) =>
      PORTS[port] ? `${key}${PORTS[port]}` : line,
    );
  if (projectId(out) !== PL6_PROJECT_ID)
    throw new Error('The replay config must name its own project_id');
  if (SHARED_PORT.test(out))
    throw new Error(
      `The replay config still uses a shared-stack port: ${SHARED_PORT.exec(out)[0].trim()}`,
    );
  if (!out.includes(`port = ${new URL(PL6_API_URL).port}`))
    throw new Error('The replay API port was not applied');
  return out;
}

export function create(dir) {
  const target = resolve(dir);
  if (existsSync(target) && readdirSync(target).length)
    throw new Error(`${target} is not empty; refusing to overwrite it`);
  cpSync(join(REPO_ROOT, 'supabase'), join(target, 'supabase'), {
    recursive: true,
    // A developer's local function secrets (supabase/functions/.env) never enter the replay.
    filter: (path) => !/[/\\](\.temp|\.branches)([/\\]|$)|[/\\]\.env[^/\\]*$/.test(path),
  });
  const config = join(target, 'supabase', 'config.toml');
  writeFileSync(config, pl6Config(readFileSync(config, 'utf8')));
  return target;
}

function supabase(args, dir, run) {
  const config = readFileSync(join(resolve(dir), 'supabase', 'config.toml'), 'utf8');
  if (projectId(config) !== PL6_PROJECT_ID || SHARED_PORT.test(config) || FOREIGN_PORT.test(config))
    throw new Error('Not the PL-6 replay project; refusing');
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

/** The push suite first, then every suite of the MB-7 replay, bound to this replay: [script, API URL]. */
export const PL6_SUITES = [
  ['scripts/backend/verify-push.mjs', PL6_API_URL],
  ...ACCOUNT_SUITES.map(([script]) => [script, PL6_API_URL]),
];
const runSuite = (script, args) =>
  spawnSync(process.execPath, [script, ...args], { cwd: REPO_ROOT, stdio: 'inherit' }).status;
const replayContracts = (dir) =>
  verifyContracts({ projectDir: resolve(dir), expectedApiUrl: PL6_API_URL });
/** `supabase db lint` on the replay (the repository's `pnpm backend:lint` step, bound to the replay): zero warnings and errors. */
const replayLint = (dir) =>
  spawnSync(process.execPath, ['scripts/ci/backend-ci.mjs', 'lint', resolve(dir), PL6_API_URL], {
    cwd: REPO_ROOT,
    stdio: 'inherit',
  }).status;

/** Creates and starts a fresh replay, runs the suites and checks, and always stops it. Returns what failed. */
export function verify(
  dir = mkdtempSync(join(tmpdir(), 'fitlog-pl6-replay-')),
  {
    run = spawnRunner,
    suite = runSuite,
    suites = PL6_SUITES,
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
        ? `\nPL-6 replay: ${failed.length} failed: ${failed.join(', ')}\n`
        : `\nPL-6 replay: all ${PL6_SUITES.length} suites, the SQL lint and the contract check passed on a fresh ${PL6_PROJECT_ID} (${PL6_API_URL}); the replay was stopped\n`,
    );
    process.exitCode = failed.length ? 1 : 0;
  } else if (!commands[command] || !dir) {
    process.stderr.write(
      'usage: node scripts/backend/replay-pl6.mjs create|start|stop <directory> | verify [directory]\n',
    );
    process.exitCode = 1;
  } else {
    commands[command](dir);
    process.stdout.write(`${command}: ${resolve(dir)} (${PL6_PROJECT_ID}, ${PL6_API_URL})\n`);
  }
}
