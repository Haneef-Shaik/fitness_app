import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { projectId, REPO_ROOT } from '../backend/local-stack.mjs';
import {
  EXCLUDED_SERVICES,
  JOURNEY_API_URL,
  JOURNEY_PORT_BLOCK,
  JOURNEY_PORT_PATTERN,
  JOURNEY_PORTS,
  JOURNEY_PROJECT_ID,
} from './config.mjs';

// The journey suite's disposable Supabase project: a copy of supabase/ with its own project_id and 586xx ports,
// replayed from the committed migrations and seeds on every run, and stopped (volumes removed) afterwards.
// It follows scripts/backend/replay-logging.mjs. Commands are argument arrays, never a shell, and no key is printed.

const PORT_LINE = /^(\s*\w*port\s*=\s*)(\d+)\s*$/gm;

/** The replay's config.toml from the repository's. Throws if any port ends up outside 586xx or the id is not set. */
export function journeyConfig(text) {
  if (!/^project_id = .*$/m.test(text)) throw new Error('config.toml has no top-level project_id');
  const out = text
    .replace(/^project_id = .*$/m, `project_id = "${JOURNEY_PROJECT_ID}"`)
    .replace(PORT_LINE, (line, key, port) =>
      JOURNEY_PORTS[port] ? `${key}${JOURNEY_PORTS[port]}` : line,
    );
  if (projectId(out) !== JOURNEY_PROJECT_ID)
    throw new Error('The replay must name its own project_id');
  for (const [, , port] of out.matchAll(PORT_LINE))
    if (!JOURNEY_PORT_PATTERN.test(port))
      throw new Error(`The replay config has port ${port}, outside ${JOURNEY_PORT_BLOCK}xx`);
  if (!out.includes(`port = ${new URL(JOURNEY_API_URL).port}`))
    throw new Error('The replay API port was not applied');
  return out;
}

/** Copies supabase/ into an empty directory and rewrites its config. */
export function create(dir) {
  const target = resolve(dir);
  if (existsSync(target) && readdirSync(target).length)
    throw new Error(`${target} is not empty; refusing to overwrite it`);
  cpSync(join(REPO_ROOT, 'supabase'), join(target, 'supabase'), {
    recursive: true,
    filter: (path) => !/[/\\]\.(temp|branches)([/\\]|$)/.test(path),
  });
  const config = join(target, 'supabase', 'config.toml');
  writeFileSync(config, journeyConfig(readFileSync(config, 'utf8')));
  return target;
}

/** The pnpm arguments for one supabase command on the replay; refuses any directory whose config is not the replay's. */
export function stackCommand(args, dir) {
  const config = readFileSync(join(resolve(dir), 'supabase', 'config.toml'), 'utf8');
  let same;
  try {
    same = journeyConfig(config) === config && projectId(config) === JOURNEY_PROJECT_ID;
  } catch {
    same = false;
  }
  if (!same) throw new Error(`${resolve(dir)} is not the QA-11 journey replay; refusing`);
  return ['exec', 'supabase', ...args, '--workdir', resolve(dir)];
}

function supabase(args, dir, run) {
  const out = run('pnpm', stackCommand(args, dir), { cwd: REPO_ROOT });
  if (out.status !== 0)
    throw new Error(
      `supabase ${args[0]} failed (${out.status === null ? out.error : `exit ${out.status}`})`,
    );
  return out.stdout;
}

/** The replay's URL and keys from `supabase status -o json`. Refuses any other API URL; never echoes the text. */
export function readKeys(text) {
  let status;
  try {
    status = JSON.parse(text);
  } catch {
    throw new Error(
      'supabase status did not print JSON; its output is not shown because it holds keys',
    );
  }
  if (status?.API_URL !== JOURNEY_API_URL)
    throw new Error(`The stack reports another API URL; refusing (expected ${JOURNEY_API_URL})`);
  const { PUBLISHABLE_KEY: publishableKey, SECRET_KEY: secretKey } = status;
  if (
    typeof publishableKey !== 'string' ||
    !publishableKey ||
    typeof secretKey !== 'string' ||
    !secretKey
  )
    throw new Error('supabase status did not report both keys');
  return { apiUrl: status.API_URL, publishableKey, secretKey };
}

/** Runs a command from an argument array with no shell, capturing its output; a first start can take minutes. */
export function spawnRunner(command, args, { cwd } = {}) {
  const run = spawnSync(command, args, {
    cwd,
    stdio: ['ignore', 'pipe', 'pipe'],
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    timeout: 900_000,
  });
  return run.error
    ? { status: null, stdout: '', stderr: '', error: run.error.message }
    : { status: run.status, stdout: run.stdout, stderr: run.stderr };
}

export const start = (dir, run = spawnRunner) =>
  supabase(['start', '-x', EXCLUDED_SERVICES], dir, run);
export const stop = (dir, run = spawnRunner) => supabase(['stop', '--no-backup'], dir, run);
export const keys = (dir, run = spawnRunner) =>
  readKeys(supabase(['status', '-o', 'json'], dir, run));
