import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { verifyContracts } from './verify-contracts.mjs';
import { invokedDirectly, projectId, REPO_ROOT, spawnRunner } from './local-stack.mjs';
import { EXCLUDED } from './replay-account.mjs';

// A disposable local Supabase project for AI-3 (food AI jobs). It is a copy of supabase/ with its own project_id and 641xx
// ports, so it never shares a container, volume or port with the shared stack at 55321 or with any other replay. Its functions
// get AI_PROVIDER=test and nothing else. `verify` builds it fresh from the committed migrations, runs the AI-3 job suite and
// AI-1's ledger and function suites over the same database, the SQL lint and the contract check, and always stops it and
// removes its containers and volumes. Usage:
//   node scripts/backend/replay-ai3.mjs create|start|stop <empty directory>
//   node scripts/backend/replay-ai3.mjs verify [empty directory]   (pnpm backend:test:replay-ai3)

export const AI3_PROJECT_ID = 'fitlog_ai3_replay';
export const AI3_API_URL = 'http://127.0.0.1:64101';
const PORTS = {
  55321: 64101,
  55322: 64102,
  55320: 64100,
  55329: 64109,
  55323: 64103,
  55324: 64104,
  55327: 64107,
  8183: 64108,
};
/** Any port setting in the shared stack's 553xx range, mapped or not. */
const SHARED_PORT = /^\s*\w*port\s*=\s*553\d\d\b/m;
/** Any port setting that is not one of this replay's own (641xx). */
const FOREIGN_PORT = /^\s*(?:port|shadow_port|inspector_port)\s*=\s*(?!641\d\d\s*$)\d+\s*$/m;

/** The replay's config.toml text from the repository's. Throws if any shared-stack port or the shared project_id survives. */
export function ai3Config(text) {
  const out = text
    .replace(/^project_id = .*$/m, `project_id = "${AI3_PROJECT_ID}"`)
    .replace(/^(\s*(?:port|shadow_port|inspector_port)\s*=\s*)(\d+)\s*$/gm, (line, key, port) =>
      PORTS[port] ? `${key}${PORTS[port]}` : line,
    );
  if (projectId(out) !== AI3_PROJECT_ID)
    throw new Error('The replay config must name its own project_id');
  if (SHARED_PORT.test(out))
    throw new Error(
      `The replay config still uses a shared-stack port: ${SHARED_PORT.exec(out)[0].trim()}`,
    );
  if (!out.includes(`port = ${new URL(AI3_API_URL).port}`))
    throw new Error('The replay API port was not applied');
  return out;
}

/** The only function setting of the replay. No key: the test provider needs none. */
export const AI3_FUNCTION_ENV = 'AI_PROVIDER=test\n';

export function create(dir) {
  const target = resolve(dir);
  if (existsSync(target) && readdirSync(target).length)
    throw new Error(`${target} is not empty; refusing to overwrite it`);
  cpSync(join(REPO_ROOT, 'supabase'), join(target, 'supabase'), {
    recursive: true,
    // A developer's local function secrets (supabase/functions/.env) never enter the replay.
    filter: (path) => !/[/\\](\.temp|\.branches)([/\\]|$)|[/\\]\.env[^/\\]*$/.test(path),
  });
  writeFileSync(join(target, 'supabase', 'functions', '.env'), AI3_FUNCTION_ENV);
  const config = join(target, 'supabase', 'config.toml');
  writeFileSync(config, ai3Config(readFileSync(config, 'utf8')));
  return target;
}

function supabase(args, dir, run) {
  const config = readFileSync(join(resolve(dir), 'supabase', 'config.toml'), 'utf8');
  if (projectId(config) !== AI3_PROJECT_ID || SHARED_PORT.test(config) || FOREIGN_PORT.test(config))
    throw new Error('Not the AI-3 replay project; refusing');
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

/** The AI-3 jobs through the real RPCs and worker-v1, then AI-1's ledger and deployed check: [script, API URL]. */
export const AI3_SUITES = [
  ['scripts/backend/verify-ai-jobs.mjs', AI3_API_URL],
  ['scripts/backend/verify-ai-jobs-replay.mjs', AI3_API_URL],
  ['scripts/backend/verify-ai.mjs', AI3_API_URL],
  ['scripts/backend/verify-ai-function.mjs', AI3_API_URL],
];
const runSuite = (script, args) =>
  spawnSync(process.execPath, [script, ...args], { cwd: REPO_ROOT, stdio: 'inherit' }).status;
const replayContracts = (dir) =>
  verifyContracts({ projectDir: resolve(dir), expectedApiUrl: AI3_API_URL });
/** `supabase db lint` on the replay (the repository's `pnpm backend:lint` step, bound to the replay): zero warnings and errors. */
const replayLint = (dir) =>
  spawnSync(process.execPath, ['scripts/ci/backend-ci.mjs', 'lint', resolve(dir), AI3_API_URL], {
    cwd: REPO_ROOT,
    stdio: 'inherit',
  }).status;

/** Creates and starts a fresh replay, runs the suites and checks, and always stops it. Returns what failed. */
export function verify(
  dir = mkdtempSync(join(tmpdir(), 'fitlog-ai3-replay-')),
  {
    run = spawnRunner,
    suite = runSuite,
    suites = AI3_SUITES,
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
        ? `\nAI-3 replay: ${failed.length} failed: ${failed.join(', ')}\n`
        : `\nAI-3 replay: all ${AI3_SUITES.length} suites, the SQL lint and the contract check passed on a fresh ${AI3_PROJECT_ID} (${AI3_API_URL}); the replay was stopped\n`,
    );
    process.exitCode = failed.length ? 1 : 0;
  } else if (!commands[command] || !dir) {
    process.stderr.write(
      'usage: node scripts/backend/replay-ai3.mjs create|start|stop <directory> | verify [directory]\n',
    );
    process.exitCode = 1;
  } else {
    commands[command](dir);
    process.stdout.write(`${command}: ${resolve(dir)} (${AI3_PROJECT_ID}, ${AI3_API_URL})\n`);
  }
}
