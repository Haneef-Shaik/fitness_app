import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { verifyContracts } from './verify-contracts.mjs';
import { invokedDirectly, projectId, REPO_ROOT, spawnRunner } from './local-stack.mjs';
import { EXCLUDED, REPLAY_SUITES as ACCOUNT_SUITES } from './replay-account.mjs';

// A disposable local Supabase project for PL-11 (the erasure signal). It is a copy of supabase/ with its own project_id and
// 650xx ports, so it never shares a container, volume or port with the shared stack at 55321 or with any other replay.
// `verify` builds it fresh from the committed migrations, runs the erasure-status suite with every suite of the MB-7 replay
// (erasure, account and the anonymous-access guards among them), the SQL lint and the contract check, and always stops it and
// removes its containers and volumes. Usage:
//   node scripts/backend/replay-pl11.mjs create|start|stop <empty directory>
//   node scripts/backend/replay-pl11.mjs verify [empty directory]   (pnpm backend:test:replay-pl11)

export const PL11_PROJECT_ID = 'fitlog_pl11_replay';
export const PL11_API_URL = 'http://127.0.0.1:65001';
const PORTS = {
  55321: 65001,
  55322: 65002,
  55320: 65000,
  55329: 65009,
  55323: 65003,
  55324: 65004,
  55327: 65007,
  8183: 65008,
};
/** Any port setting in the shared stack's 553xx range, mapped or not. */
const SHARED_PORT = /^\s*\w*port\s*=\s*553\d\d\b/m;
/** Any port setting that is not one of this replay's own (650xx). */
const FOREIGN_PORT = /^\s*(?:port|shadow_port|inspector_port)\s*=\s*(?!650\d\d\s*$)\d+\s*$/m;

/** The replay's config.toml text from the repository's. Throws if any shared-stack port or the shared project_id survives. */
export function pl11Config(text) {
  const out = text
    .replace(/^project_id = .*$/m, `project_id = "${PL11_PROJECT_ID}"`)
    .replace(/^(\s*(?:port|shadow_port|inspector_port)\s*=\s*)(\d+)\s*$/gm, (line, key, port) =>
      PORTS[port] ? `${key}${PORTS[port]}` : line,
    );
  if (projectId(out) !== PL11_PROJECT_ID)
    throw new Error('The replay config must name its own project_id');
  if (SHARED_PORT.test(out))
    throw new Error(
      `The replay config still uses a shared-stack port: ${SHARED_PORT.exec(out)[0].trim()}`,
    );
  if (!out.includes(`port = ${new URL(PL11_API_URL).port}`))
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
  writeFileSync(config, pl11Config(readFileSync(config, 'utf8')));
  return target;
}

function supabase(args, dir, run) {
  const config = readFileSync(join(resolve(dir), 'supabase', 'config.toml'), 'utf8');
  if (
    projectId(config) !== PL11_PROJECT_ID ||
    SHARED_PORT.test(config) ||
    FOREIGN_PORT.test(config)
  )
    throw new Error('Not the PL-11 replay project; refusing');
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

/** The erasure-status suite first, then every suite of the MB-7 replay, bound to this replay: [script, API URL]. */
export const PL11_SUITES = [
  ['scripts/backend/verify-erasure-status.mjs', PL11_API_URL],
  ...ACCOUNT_SUITES.map(([script]) => [script, PL11_API_URL]),
];
const runSuite = (script, args) =>
  spawnSync(process.execPath, [script, ...args], { cwd: REPO_ROOT, stdio: 'inherit' }).status;
const replayContracts = (dir) =>
  verifyContracts({ projectDir: resolve(dir), expectedApiUrl: PL11_API_URL });
/** `supabase db lint` on the replay (the repository's `pnpm backend:lint` step, bound to the replay). */
const replayLint = (dir) =>
  spawnSync(process.execPath, ['scripts/ci/backend-ci.mjs', 'lint', resolve(dir), PL11_API_URL], {
    cwd: REPO_ROOT,
    stdio: 'inherit',
  }).status;

/** Creates and starts a fresh replay, runs the suites and checks, and always stops it. Returns what failed. */
export function verify(
  dir = mkdtempSync(join(tmpdir(), 'fitlog-pl11-replay-')),
  {
    run = spawnRunner,
    suite = runSuite,
    suites = PL11_SUITES,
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
        ? `\nPL-11 replay: ${failed.length} failed: ${failed.join(', ')}\n`
        : `\nPL-11 replay: all ${PL11_SUITES.length} suites, the SQL lint and the contract check passed on a fresh ${PL11_PROJECT_ID} (${PL11_API_URL}); the replay was stopped\n`,
    );
    process.exitCode = failed.length ? 1 : 0;
  } else if (!commands[command] || !dir) {
    process.stderr.write(
      'usage: node scripts/backend/replay-pl11.mjs create|start|stop <directory> | verify [directory]\n',
    );
    process.exitCode = 1;
  } else {
    commands[command](dir);
    process.stdout.write(`${command}: ${resolve(dir)} (${PL11_PROJECT_ID}, ${PL11_API_URL})\n`);
  }
}
