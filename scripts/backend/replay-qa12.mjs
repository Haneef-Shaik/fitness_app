import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { invokedDirectly, projectId, REPO_ROOT, spawnRunner } from './local-stack.mjs';
import { EXCLUDED } from './replay-account.mjs';
import { verifyBodyFixtures } from './verify-body-fixtures.mjs';
import { verifyContracts } from './verify-contracts.mjs';
import { verifyFixtures } from './verify-fixtures.mjs';

// A disposable local Supabase project for QA-12 (pre-launch security review). It is a copy of supabase/ with its own
// project_id and 642xx ports, so it never shares a container, volume or port with the shared stack at 55321 or with any
// other replay. Its functions get AI_PROVIDER=test and nothing else. Usage:
//   node scripts/backend/replay-qa12.mjs create|start|stop <empty directory>
//   node scripts/backend/replay-qa12.mjs run <directory> <suite name...>   (each suite gets the directory and API URL)
//   node scripts/backend/replay-qa12.mjs verify [empty directory]          (pnpm backend:test:replay-qa12)

export const QA12_PROJECT_ID = 'fitlog_qa12_replay';
export const QA12_API_URL = 'http://127.0.0.1:64201';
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
export function qa12Config(text) {
  const out = text
    .replace(/^project_id = .*$/m, `project_id = "${QA12_PROJECT_ID}"`)
    .replace(/^(\s*(?:port|shadow_port|inspector_port)\s*=\s*)(\d+)\s*$/gm, (line, key, port) =>
      PORTS[port] ? `${key}${PORTS[port]}` : line,
    );
  if (projectId(out) !== QA12_PROJECT_ID)
    throw new Error('The replay config must name its own project_id');
  if (SHARED_PORT.test(out))
    throw new Error(
      `The replay config still uses a shared-stack port: ${SHARED_PORT.exec(out)[0].trim()}`,
    );
  if (!out.includes(`port = ${new URL(QA12_API_URL).port}`))
    throw new Error('The replay API port was not applied');
  return out;
}

export const QA12_FUNCTION_ENV = 'AI_PROVIDER=test\n';

export function create(dir) {
  const target = resolve(dir);
  if (existsSync(target) && readdirSync(target).length)
    throw new Error(`${target} is not empty; refusing to overwrite it`);
  cpSync(join(REPO_ROOT, 'supabase'), join(target, 'supabase'), {
    recursive: true,
    // A developer's local function secrets (supabase/functions/.env) never enter the replay.
    filter: (path) => !/[/\\](\.temp|\.branches)([/\\]|$)|[/\\]\.env[^/\\]*$/.test(path),
  });
  writeFileSync(join(target, 'supabase', 'functions', '.env'), QA12_FUNCTION_ENV);
  const config = join(target, 'supabase', 'config.toml');
  writeFileSync(config, qa12Config(readFileSync(config, 'utf8')));
  return target;
}

function assertReplay(dir) {
  const config = readFileSync(join(resolve(dir), 'supabase', 'config.toml'), 'utf8');
  if (
    projectId(config) !== QA12_PROJECT_ID ||
    SHARED_PORT.test(config) ||
    FOREIGN_PORT.test(config)
  )
    throw new Error('Not the QA-12 replay project; refusing');
}

function supabase(args, dir, run) {
  assertReplay(dir);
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

/** Every suite `pnpm backend:test` runs against a stack, in its order, read from package.json so none is left out. */
export function backendSuites(root = REPO_ROOT) {
  const chain = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).scripts[
    'backend:test'
  ].split(' && ');
  return chain.flatMap((step) => {
    const found = /^node scripts\/backend\/(verify[\w-]*)\.mjs$/.exec(step);
    return found ? [found[1]] : [];
  });
}

/** Suites whose command line takes a SQL or snapshot file, not a target: they are called with the replay's target here. */
const FILE_ARGUMENT_SUITES = {
  'verify-contracts': verifyContracts,
  'verify-fixtures': verifyFixtures,
  'verify-body-fixtures': verifyBodyFixtures,
};

function runSuite(name, dir) {
  assertReplay(dir);
  const direct = FILE_ARGUMENT_SUITES[name];
  if (!direct)
    return spawnSync(
      process.execPath,
      [`scripts/backend/${name}.mjs`, resolve(dir), QA12_API_URL],
      { cwd: REPO_ROOT, stdio: 'inherit' },
    ).status;
  const checked = direct({ projectDir: resolve(dir), expectedApiUrl: QA12_API_URL });
  process.stdout.write(
    checked.problems.length
      ? `${name} failed:\n- ${checked.problems.join('\n- ')}\n`
      : `${checked.line}\n`,
  );
  return checked.problems.length ? 1 : 0;
}

/** Creates and starts a fresh replay, runs every backend:test suite on it, and always stops it. Returns what failed. */
export function verify(
  dir = mkdtempSync(join(tmpdir(), 'fitlog-qa12-replay-')),
  { run = spawnRunner, suite = runSuite, suites = backendSuites() } = {},
) {
  const target = create(dir);
  const failed = [];
  try {
    start(target, run);
    for (const name of suites) if (suite(name, target) !== 0) failed.push(name);
  } finally {
    stop(target, run);
  }
  return failed;
}

if (invokedDirectly(import.meta.url)) {
  const [command, dir, ...names] = process.argv.slice(2);
  const commands = { create, start: (d) => start(d), stop: (d) => stop(d) };
  if (command === 'verify') {
    const failed = verify(dir);
    process.stdout.write(
      failed.length
        ? `\nQA-12 replay: ${failed.length} failed: ${failed.join(', ')}\n`
        : `\nQA-12 replay: all ${backendSuites().length} suites passed on a fresh ${QA12_PROJECT_ID} (${QA12_API_URL}); the replay was stopped\n`,
    );
    process.exitCode = failed.length ? 1 : 0;
  } else if (command === 'run' && dir && names.length) {
    const failed = names.filter((name) => runSuite(name, dir) !== 0);
    process.stdout.write(`\nran ${names.length}, failed: ${failed.join(', ') || 'none'}\n`);
    process.exitCode = failed.length ? 1 : 0;
  } else if (!commands[command] || !dir) {
    process.stderr.write(
      'usage: node scripts/backend/replay-qa12.mjs create|start|stop <directory> | run <directory> <suite...> | verify [directory]\n',
    );
    process.exitCode = 1;
  } else {
    commands[command](dir);
    process.stdout.write(`${command}: ${resolve(dir)} (${QA12_PROJECT_ID}, ${QA12_API_URL})\n`);
  }
}
