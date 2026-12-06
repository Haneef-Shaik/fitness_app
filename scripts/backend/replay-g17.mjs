import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { verifyContracts } from './verify-contracts.mjs';
import { verifyFixtures } from './verify-fixtures.mjs';
import {
  invokedDirectly,
  LOCAL_API_URL,
  projectId,
  REPO_ROOT,
  spawnRunner,
} from './local-stack.mjs';
import { GYM_REPLAY_SUITES } from './replay-gym.mjs';

// A disposable local Supabase project for G17.api: the register, imports, memberships and append-only finance suites, the
// guard mutation checks and the owner-list performance harness. It is a copy of supabase/ with its own project_id and 570xx
// ports, so it never shares a container, volume or port with the shared stack (553xx) or any other replay (564xx to 569xx).
// Every suite is bound to it through the project directory and API URL arguments, which each harness checks with
// `supabase status --workdir` before anything runs. Usage:
//   node scripts/backend/replay-g17.mjs create|start|stop <empty directory>
//   node scripts/backend/replay-g17.mjs verify [empty directory]   (pnpm backend:test:replay-g17)
// `verify` builds a fresh replay from the committed migrations, runs main's suites and G17.api's on it, and always stops it
// and removes its containers and volumes afterwards.

// A second replay can run beside the first: set G17_REPLAY_PROJECT_ID and G17_REPLAY_PORT_BASE (the replay's "55320" port; the API
// is base + 1). Both default to this file's original values (fitlog_g17_replay, 57020). The project id must be `fitlog_g17`, up
// to 30 lowercase letters or digits, then `_replay` (so never the shared stack's or another lane's replay); the base must be a multiple of 10 from 57000 to 57990
// (never the shared stack's 553xx, nor another replay's 564xx to 569xx or the 580xx and 590xx ranges).
export const DEFAULT_G17_PROJECT_ID = 'fitlog_g17_replay';
export const DEFAULT_G17_PORT_BASE = 57020;

/** The project id and port base from the environment (or the defaults). Throws on a value that could name another stack. */
export function g17ReplayTarget(env = process.env) {
  const id = env.G17_REPLAY_PROJECT_ID ?? DEFAULT_G17_PROJECT_ID;
  if (!/^fitlog_g17[a-z0-9]{0,30}_replay$/.test(id))
    throw new Error(`G17_REPLAY_PROJECT_ID "${id}" is not a disposable G17 replay name`);
  const raw = env.G17_REPLAY_PORT_BASE ?? String(DEFAULT_G17_PORT_BASE);
  const base = Number(raw);
  if (!/^\d+$/.test(raw) || base < 57000 || base > 57990 || base % 10 !== 0)
    throw new Error(`G17_REPLAY_PORT_BASE "${raw}" must be a multiple of 10 from 57000 to 57990`);
  return { id, base };
}
const TARGET = g17ReplayTarget();
export const G17_REPLAY_PROJECT_ID = TARGET.id;
export const G17_REPLAY_API_URL = `http://127.0.0.1:${TARGET.base + 1}`;
const PORTS = {
  55321: TARGET.base + 1,
  55322: TARGET.base + 2,
  55320: TARGET.base,
  55329: TARGET.base + 9,
  55323: TARGET.base + 3,
  55324: TARGET.base + 4,
  55327: TARGET.base + 7,
  8183: TARGET.base + 8,
};
/** Any port setting in the shared stack's 553xx range, mapped or not. */
const SHARED_PORT = /^\s*\w*port\s*=\s*553\d\d\b/m;
/** A port in the other disposable replays' ranges (564xx to 569xx). */
const OTHER_REPLAY_PORT = /^\s*\w*port\s*=\s*56[4-9]\d\d\b/m;
const EXCLUDED =
  'imgproxy,edge-runtime,studio,logflare,vector,supavisor,realtime,storage-api,postgres-meta';

/** The replay's config.toml text from the repository's. Throws if any shared-stack port or the shared project_id survives. */
export function g17ReplayConfig(text) {
  const out = text
    .replace(/^project_id = .*$/m, `project_id = "${G17_REPLAY_PROJECT_ID}"`)
    .replace(/^(\s*(?:port|shadow_port|inspector_port)\s*=\s*)(\d+)\s*$/gm, (line, key, port) =>
      PORTS[port] ? `${key}${PORTS[port]}` : line,
    );
  if (projectId(out) !== G17_REPLAY_PROJECT_ID)
    throw new Error('The replay config must name its own project_id');
  const shared = Object.keys(PORTS).filter((port) =>
    new RegExp(`^\\s*(port|shadow_port|inspector_port)\\s*=\\s*${port}\\s*$`, 'm').test(out),
  );
  if (shared.length)
    throw new Error(`The replay config still uses shared-stack port(s) ${shared.join(', ')}`);
  if (SHARED_PORT.test(out))
    throw new Error(
      `The replay config still uses a shared-stack port: ${SHARED_PORT.exec(out)[0].trim()}`,
    );
  if (OTHER_REPLAY_PORT.test(out))
    throw new Error(
      `The replay config uses another replay's port: ${OTHER_REPLAY_PORT.exec(out)[0].trim()}`,
    );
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
  writeFileSync(config, g17ReplayConfig(readFileSync(config, 'utf8')));
  return target;
}

function supabase(args, dir, run) {
  const config = readFileSync(join(resolve(dir), 'supabase', 'config.toml'), 'utf8');
  if (
    projectId(config) !== G17_REPLAY_PROJECT_ID ||
    config.includes(`port = ${new URL(LOCAL_API_URL).port}`) ||
    SHARED_PORT.test(config)
  )
    throw new Error('Not the G17.api replay project; refusing');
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

/** Rebinds one of main's or G16's suites (bound to the G16 replay's URL in its list) to this replay. */
const bind = ([script]) => [script, G17_REPLAY_API_URL];

/**
 * Every suite, with the arguments that bind it to the replay: [script, ...arguments after the directory]. The G16 list holds
 * the gym suites and main's plan and food suites, so combined behaviour is proven; G17.api's suites follow.
 */
export const G17_REPLAY_SUITES = [
  // MB-1's identity suites (main's `backend:test` runs them too). verify-identity-providers is not here: it needs MB-1's own replay
  // (its fake sign-in provider and 564xx ports).
  ...[
    'verify-identity',
    'verify-onboarding',
    'verify-auth-email',
    'verify-ac16',
    'verify-identity-guards',
  ].map((name) => [`scripts/backend/${name}.mjs`, G17_REPLAY_API_URL]),
  ...GYM_REPLAY_SUITES.map(bind),
  ['scripts/backend/verify-gym-finance.mjs', G17_REPLAY_API_URL],
  ['scripts/backend/verify-gym-register.mjs', G17_REPLAY_API_URL],
  ['scripts/backend/verify-gym-import.mjs', G17_REPLAY_API_URL],
  ['scripts/backend/verify-gym-lifecycle.mjs', G17_REPLAY_API_URL],
  ['scripts/backend/verify-freeze-projection.mjs', G17_REPLAY_API_URL],
  // Last: the owner-list timing (NF-02). Local replay, synthetic data; set G17_PERF_EVIDENCE=<dir> to record it.
  ['scripts/backend/perf-register.mjs', G17_REPLAY_API_URL],
];
const runSuite = (script, args) =>
  spawnSync(process.execPath, [script, ...args], { cwd: REPO_ROOT, stdio: 'inherit' }).status;

/** The database half of the contract check (private.contracts against the latest snapshot), bound to the replay. */
const replayContracts = (dir) =>
  verifyContracts({ projectDir: resolve(dir), expectedApiUrl: G17_REPLAY_API_URL });

/** The training.v1 SQL check (verify-fixtures), bound to the replay; its command line takes no target, so it is called here. */
const replayFixtures = (dir) =>
  verifyFixtures({ projectDir: resolve(dir), expectedApiUrl: G17_REPLAY_API_URL });

/** Creates and starts a fresh replay, runs the given suites (default: all) and the contract check on it, and always stops it. Returns the failures. */
export function verify(
  dir = mkdtempSync(join(tmpdir(), 'fitlog-g17-replay-')),
  {
    run = spawnRunner,
    suite = runSuite,
    suites = G17_REPLAY_SUITES,
    contracts = replayContracts,
    fixtures = replayFixtures,
  } = {},
) {
  const target = create(dir);
  const failed = [];
  try {
    start(target, run);
    for (const [script, ...rest] of suites)
      if (suite(script, [target, ...rest]) !== 0) failed.push(script);
    const checked = contracts(target);
    process.stdout.write(
      checked.problems.length
        ? `verify-contracts failed:\n- ${checked.problems.join('\n- ')}\n`
        : `${checked.line}\n`,
    );
    if (checked.problems.length) failed.push('verify-contracts');
    const trained = fixtures(target);
    process.stdout.write(
      trained.problems.length
        ? `verify-fixtures failed:\n- ${trained.problems.join('\n- ')}\n`
        : `${trained.line}\n`,
    );
    if (trained.problems.length) failed.push('verify-fixtures');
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
        ? `\nG17.api replay: ${failed.length} of ${G17_REPLAY_SUITES.length} suites failed: ${failed.join(', ')}\n`
        : `\nG17.api replay: all ${G17_REPLAY_SUITES.length} suites passed on a fresh ${G17_REPLAY_PROJECT_ID} (${G17_REPLAY_API_URL}); the replay was stopped\n`,
    );
    process.exitCode = failed.length ? 1 : 0;
  } else if (!commands[command] || !dir) {
    process.stderr.write(
      'usage: node scripts/backend/replay-g17.mjs create|start|stop <directory> | verify [directory]\n',
    );
    process.exitCode = 1;
  } else {
    commands[command](dir);
    process.stdout.write(
      `${command}: ${resolve(dir)} (${G17_REPLAY_PROJECT_ID}, ${G17_REPLAY_API_URL})\n`,
    );
  }
}
