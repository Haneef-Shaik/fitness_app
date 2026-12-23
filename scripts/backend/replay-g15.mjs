import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { verifyContracts } from './verify-contracts.mjs';
import { invokedDirectly, projectId, REPO_ROOT, spawnRunner } from './local-stack.mjs';
import { EXCLUDED } from './replay-account.mjs';

// A disposable local Supabase project for G15.api (Pro entitlements and the AI allowance). It is a copy of supabase/ with its
// own project_id and 652xx ports, so it never shares a container, volume or port with the shared stack at 55321 or with any
// other replay. Its functions get AI_PROVIDER=test and nothing else: no store provider is chosen, so its store functions
// answer that none is configured. `verify` builds it fresh from the committed migrations, runs the suites whose behaviour G15.api can
// change, the SQL lint and the contract check, and always stops it and removes its containers and volumes. Usage:
//   node scripts/backend/replay-g15.mjs create|start|stop <empty directory>
//   node scripts/backend/replay-g15.mjs verify [empty directory]   (pnpm backend:test:replay-g15)

export const G15_PROJECT_ID = 'fitlog_g15_replay';
export const G15_API_URL = 'http://127.0.0.1:65201';
const PORTS = {
  55321: 65201,
  55322: 65202,
  55320: 65200,
  55329: 65209,
  55323: 65203,
  55324: 65204,
  55327: 65207,
  8183: 65208,
};
/** Any port setting in the shared stack's 553xx range, mapped or not. */
const SHARED_PORT = /^\s*\w*port\s*=\s*553\d\d\b/m;
/** Any port setting that is not one of this replay's own (652xx). */
const FOREIGN_PORT = /^\s*(?:port|shadow_port|inspector_port)\s*=\s*(?!652\d\d\s*$)\d+\s*$/m;

/** The replay's config.toml text from the repository's. Throws if any shared-stack port or the shared project_id survives. */
export function g15Config(text) {
  const out = text
    .replace(/^project_id = .*$/m, `project_id = "${G15_PROJECT_ID}"`)
    .replace(/^(\s*(?:port|shadow_port|inspector_port)\s*=\s*)(\d+)\s*$/gm, (line, key, port) =>
      PORTS[port] ? `${key}${PORTS[port]}` : line,
    );
  // The store's notification carries no Supabase token (003 4.11). supabase/config.toml is S1's; until it has this block the
  // replay adds it, so that the webhook is reached as it will be deployed.
  const withStore = /^\[functions\.billing-webhook-v1\]/m.test(out)
    ? out
    : `${out}\n[functions.billing-webhook-v1]\nverify_jwt = false\n`;
  if (projectId(out) !== G15_PROJECT_ID)
    throw new Error('The replay config must name its own project_id');
  if (SHARED_PORT.test(out))
    throw new Error(
      `The replay config still uses a shared-stack port: ${SHARED_PORT.exec(out)[0].trim()}`,
    );
  if (!out.includes(`port = ${new URL(G15_API_URL).port}`))
    throw new Error('The replay API port was not applied');
  return withStore;
}

/** The only function setting of the replay. No key: the test provider needs none. */
export const G15_FUNCTION_ENV = 'AI_PROVIDER=test\n';

export function create(dir) {
  const target = resolve(dir);
  if (existsSync(target) && readdirSync(target).length)
    throw new Error(`${target} is not empty; refusing to overwrite it`);
  cpSync(join(REPO_ROOT, 'supabase'), join(target, 'supabase'), {
    recursive: true,
    // A developer's local function secrets (supabase/functions/.env) never enter the replay.
    filter: (path) => !/[/\\](\.temp|\.branches)([/\\]|$)|[/\\]\.env[^/\\]*$/.test(path),
  });
  writeFileSync(join(target, 'supabase', 'functions', '.env'), G15_FUNCTION_ENV);
  const config = join(target, 'supabase', 'config.toml');
  writeFileSync(config, g15Config(readFileSync(config, 'utf8')));
  return target;
}

function supabase(args, dir, run) {
  const config = readFileSync(join(resolve(dir), 'supabase', 'config.toml'), 'utf8');
  if (projectId(config) !== G15_PROJECT_ID || SHARED_PORT.test(config) || FOREIGN_PORT.test(config))
    throw new Error('Not the G15 replay project; refusing');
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
 * G15.api's own suites, then every suite whose behaviour it can change: food AI, the spend ledger, the kill switches, the
 * analytics events, export and erasure, and the photo gate. [script, API URL].
 */
export const G15_SUITES = [
  'verify-pro',
  'verify-pro-allowance',
  'verify-ai-jobs',
  'verify-ai-jobs-replay',
  'verify-ai',
  'verify-ai-function',
  'verify-ops',
  'verify-analytics',
  'verify-account',
  'verify-erasure',
  'verify-photos',
].map((name) => [`scripts/backend/${name}.mjs`, G15_API_URL]);
const runSuite = (script, args) =>
  spawnSync(process.execPath, [script, ...args], { cwd: REPO_ROOT, stdio: 'inherit' }).status;
const replayContracts = (dir) =>
  verifyContracts({ projectDir: resolve(dir), expectedApiUrl: G15_API_URL });
/** `supabase db lint` on the replay (the repository's `pnpm backend:lint` step, bound to the replay): zero warnings and errors. */
const replayLint = (dir) =>
  spawnSync(process.execPath, ['scripts/ci/backend-ci.mjs', 'lint', resolve(dir), G15_API_URL], {
    cwd: REPO_ROOT,
    stdio: 'inherit',
  }).status;

/** Creates and starts a fresh replay, runs the suites and checks, and always stops it. Returns what failed. */
export function verify(
  dir = mkdtempSync(join(tmpdir(), 'fitlog-g15-replay-')),
  {
    run = spawnRunner,
    suite = runSuite,
    suites = G15_SUITES,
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
        ? `\nG15 replay: ${failed.length} failed: ${failed.join(', ')}\n`
        : `\nG15 replay: all ${G15_SUITES.length} suites, the SQL lint and the contract check passed on a fresh ${G15_PROJECT_ID} (${G15_API_URL}); the replay was stopped\n`,
    );
    process.exitCode = failed.length ? 1 : 0;
  } else if (!commands[command] || !dir) {
    process.stderr.write(
      'usage: node scripts/backend/replay-g15.mjs create|start|stop <directory> | verify [directory]\n',
    );
    process.exitCode = 1;
  } else {
    commands[command](dir);
    process.stdout.write(`${command}: ${resolve(dir)} (${G15_PROJECT_ID}, ${G15_API_URL})\n`);
  }
}
