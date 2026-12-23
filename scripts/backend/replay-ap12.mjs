import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { verifyContracts } from './verify-contracts.mjs';
import { invokedDirectly, projectId, REPO_ROOT, spawnRunner } from './local-stack.mjs';
import { EXCLUDED } from './replay-account.mjs';

// A disposable local Supabase project for AP-12 (nutrition depth). It is a copy of supabase/ with its own project_id and
// 643xx ports, so it never shares a container, volume or port with the shared stack at 55321 or with any other replay. Its
// functions get AI_PROVIDER=test and nothing else. `verify` builds it fresh from the committed migrations, runs the
// micronutrient suite and the suites of everything the migration touches (food, diary, AI jobs, account), the SQL lint and
// the contract check, and always stops it and removes its containers and volumes. Usage:
//   node scripts/backend/replay-ap12.mjs create|start|stop <empty directory>
//   node scripts/backend/replay-ap12.mjs verify [empty directory]

export const AP12_PROJECT_ID = 'fitlog_ap12_replay';
export const AP12_API_URL = 'http://127.0.0.1:64301';
const PORTS = {
  55321: 64301,
  55322: 64302,
  55320: 64300,
  55329: 64309,
  55323: 64303,
  55324: 64304,
  55327: 64307,
  8183: 64308,
};
/** Any port setting in the shared stack's 553xx range, mapped or not. */
const SHARED_PORT = /^\s*\w*port\s*=\s*553\d\d\b/m;
/** Any port setting that is not one of this replay's own (643xx). */
const FOREIGN_PORT = /^\s*(?:port|shadow_port|inspector_port)\s*=\s*(?!643\d\d\s*$)\d+\s*$/m;

/** The replay's config.toml text from the repository's. Throws if any shared-stack port or the shared project_id survives. */
export function ap12Config(text) {
  const out = text
    .replace(/^project_id = .*$/m, `project_id = "${AP12_PROJECT_ID}"`)
    .replace(/^(\s*(?:port|shadow_port|inspector_port)\s*=\s*)(\d+)\s*$/gm, (line, key, port) =>
      PORTS[port] ? `${key}${PORTS[port]}` : line,
    );
  if (projectId(out) !== AP12_PROJECT_ID)
    throw new Error('The replay config must name its own project_id');
  if (SHARED_PORT.test(out))
    throw new Error(
      `The replay config still uses a shared-stack port: ${SHARED_PORT.exec(out)[0].trim()}`,
    );
  if (!out.includes(`port = ${new URL(AP12_API_URL).port}`))
    throw new Error('The replay API port was not applied');
  return out;
}

/** The only function setting of the replay. No key: the test provider needs none. */
export const AP12_FUNCTION_ENV = 'AI_PROVIDER=test\n';

export function create(dir) {
  const target = resolve(dir);
  if (existsSync(target) && readdirSync(target).length)
    throw new Error(`${target} is not empty; refusing to overwrite it`);
  cpSync(join(REPO_ROOT, 'supabase'), join(target, 'supabase'), {
    recursive: true,
    // A developer's local function secrets (supabase/functions/.env) never enter the replay.
    filter: (path) => !/[/\\](\.temp|\.branches)([/\\]|$)|[/\\]\.env[^/\\]*$/.test(path),
  });
  writeFileSync(join(target, 'supabase', 'functions', '.env'), AP12_FUNCTION_ENV);
  const config = join(target, 'supabase', 'config.toml');
  writeFileSync(config, ap12Config(readFileSync(config, 'utf8')));
  return target;
}

function supabase(args, dir, run) {
  const config = readFileSync(join(resolve(dir), 'supabase', 'config.toml'), 'utf8');
  if (
    projectId(config) !== AP12_PROJECT_ID ||
    SHARED_PORT.test(config) ||
    FOREIGN_PORT.test(config)
  )
    throw new Error('Not the AP-12 replay project; refusing');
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

/** What the migration touches, each through the real RPCs: [script, API URL]. */
export const AP12_SUITES = [
  ['scripts/backend/verify-micronutrients.mjs', AP12_API_URL],
  ['scripts/backend/verify-food.mjs', AP12_API_URL],
  ['scripts/backend/verify-diary.mjs', AP12_API_URL],
  ['scripts/backend/verify-food-guards.mjs', AP12_API_URL],
  ['scripts/backend/verify-ai-jobs.mjs', AP12_API_URL],
  ['scripts/backend/verify-account.mjs', AP12_API_URL],
];
const runSuite = (script, args) =>
  spawnSync(process.execPath, [script, ...args], { cwd: REPO_ROOT, stdio: 'inherit' }).status;
const replayContracts = (dir) =>
  verifyContracts({ projectDir: resolve(dir), expectedApiUrl: AP12_API_URL });
/** `supabase db lint` on the replay (the repository's `pnpm backend:lint` step, bound to the replay): zero warnings and errors. */
const replayLint = (dir) =>
  spawnSync(process.execPath, ['scripts/ci/backend-ci.mjs', 'lint', resolve(dir), AP12_API_URL], {
    cwd: REPO_ROOT,
    stdio: 'inherit',
  }).status;

/** Creates and starts a fresh replay, runs the suites and checks, and always stops it. Returns what failed. */
export function verify(
  dir = mkdtempSync(join(tmpdir(), 'fitlog-ap12-replay-')),
  {
    run = spawnRunner,
    suite = runSuite,
    suites = AP12_SUITES,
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
        ? `\nAP-12 replay: ${failed.length} failed: ${failed.join(', ')}\n`
        : `\nAP-12 replay: all ${AP12_SUITES.length} suites, the SQL lint and the contract check passed on a fresh ${AP12_PROJECT_ID} (${AP12_API_URL}); the replay was stopped\n`,
    );
    process.exitCode = failed.length ? 1 : 0;
  } else if (!commands[command] || !dir) {
    process.stderr.write(
      'usage: node scripts/backend/replay-ap12.mjs create|start|stop <directory> | verify [directory]\n',
    );
    process.exitCode = 1;
  } else {
    commands[command](dir);
    process.stdout.write(`${command}: ${resolve(dir)} (${AP12_PROJECT_ID}, ${AP12_API_URL})\n`);
  }
}
