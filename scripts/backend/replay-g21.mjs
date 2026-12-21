import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { verifyContracts } from './verify-contracts.mjs';
import { invokedDirectly, projectId, REPO_ROOT, spawnRunner } from './local-stack.mjs';
import { G17OWNER_SUITES } from './replay-g17owner.mjs';

// A disposable local Supabase project for G21.api (programme offers and member-owned copies). It is a copy of supabase/
// with its own project_id and 650xx ports, so it never shares a container, volume or port with the shared stack (553xx) or any other
// replay (564xx to 619xx). `verify` builds it fresh from the committed migrations, runs every suite that sends a gym command beside
// the G18.api and G21.api suites, checks the contract and the SQL lint, and always stops it and removes its containers and volumes. Usage:
//   node scripts/backend/replay-g21.mjs create|start|stop <empty directory>
//   node scripts/backend/replay-g21.mjs verify [empty directory]   (pnpm backend:test:replay-g21)
//
// The replay's copy of config.toml also lists a second block of fixed test numbers (916000000101 to 916000000106, for the G18.api link suites
// that still run here) with the SAME fixed code as G13.test's block. G13.test's numbers cannot be gym register phones (the register takes +91 followed by 6 to 9), and a phone
// claim needs a number that is both. The extra block exists only in this disposable copy: the committed config.toml, the test-number
// guard (check-auth-config) and the shared stack are untouched, and the numbers are written nowhere in the repository's configuration.

export const G21_PROJECT_ID = 'fitlog_g21_replay';
export const G21_PORT_BASE = 65040;
export const G21_API_URL = `http://127.0.0.1:${G21_PORT_BASE + 1}`;
/** The extra fixed test numbers of this replay only: valid register phones (+91, then 6 to 9), written without the plus sign. */
export const G21_TEST_NUMBERS = [101, 102, 103, 104, 105, 106].map((n) => `916000000${n}`);
const PORTS = {
  55321: G21_PORT_BASE + 1,
  55322: G21_PORT_BASE + 2,
  55320: G21_PORT_BASE,
  55329: G21_PORT_BASE + 9,
  55323: G21_PORT_BASE + 3,
  55324: G21_PORT_BASE + 4,
  55327: G21_PORT_BASE + 7,
  8183: G21_PORT_BASE + 8,
};
/** Any port setting in the shared stack's 553xx range, mapped or not. */
const SHARED_PORT = /^\s*\w*port\s*=\s*553\d\d\b/m;
/** A port in another disposable replay's range: 564xx up to 619xx, or 644xx up to 649xx (the G18.api to G20.api replays). */
const OTHER_REPLAY_PORT = /^\s*\w*port\s*=\s*(?:(?:56[4-9]|5[7-9]\d|60\d|61\d)\d\d|64[4-9]\d\d)\b/m;
/** Storage and the Edge runtime stay on, as in the MB-7 account replay: the account and erasure suites upload and delete objects. */
const EXCLUDED = 'imgproxy,studio,logflare,vector,supavisor,realtime,postgres-meta';

/** The replay's config.toml text from the repository's. Throws if any shared-stack port or the shared project_id survives. */
export function g21Config(text) {
  let out = text
    .replace(/^project_id = .*$/m, `project_id = "${G21_PROJECT_ID}"`)
    .replace(/^(\s*(?:port|shadow_port|inspector_port)\s*=\s*)(\d+)\s*$/gm, (line, key, port) =>
      PORTS[port] ? `${key}${PORTS[port]}` : line,
    );
  const header = /^\[auth\.sms\.test_otp\]$/m;
  const at = out.search(header);
  const code = at < 0 ? undefined : /^\d{12}\s*=\s*"(\d{6})"\s*$/m.exec(out.slice(at))?.[1];
  if (!code)
    throw new Error('supabase/config.toml lists no fixed test code to reuse for the replay block');
  out = out.replace(
    header,
    `[auth.sms.test_otp]\n# G21.api replay only: valid gym register phones, same fixed code (see scripts/backend/replay-g21.mjs).\n${G21_TEST_NUMBERS.map((n) => `${n} = "${code}"`).join('\n')}`,
  );
  if (projectId(out) !== G21_PROJECT_ID)
    throw new Error('The replay config must name its own project_id');
  if (SHARED_PORT.test(out))
    throw new Error(
      `The replay config still uses a shared-stack port: ${SHARED_PORT.exec(out)[0].trim()}`,
    );
  if (OTHER_REPLAY_PORT.test(out))
    throw new Error(
      `The replay config uses another replay's port: ${OTHER_REPLAY_PORT.exec(out)[0].trim()}`,
    );
  if (!out.includes(`port = ${new URL(G21_API_URL).port}`))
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
  writeFileSync(config, g21Config(readFileSync(config, 'utf8')));
  return target;
}

function supabase(args, dir, run) {
  const config = readFileSync(join(resolve(dir), 'supabase', 'config.toml'), 'utf8');
  if (projectId(config) !== G21_PROJECT_ID || SHARED_PORT.test(config))
    throw new Error('Not the G21.api replay project; refusing');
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
 * Every suite that sends a gym command (G17.owner's list, which is G17.api's without its timing run), bound to this replay, plus the
 * G18.api suites and the G21.api suites. Each entry is [script, ...arguments after the directory].
 */
export const G21_SUITES = [
  ...G17OWNER_SUITES.map(([script]) => [script, G21_API_URL]),
  ['scripts/backend/verify-gym-link.mjs', G21_API_URL],
  ['scripts/backend/verify-gym-messages.mjs', G21_API_URL],
  ['scripts/backend/verify-gym-visits.mjs', G21_API_URL],
  ['scripts/backend/verify-gym-visit-history.mjs', G21_API_URL],
  ['scripts/backend/verify-gym-visit-eligibility.mjs', G21_API_URL],
  // MB-2 programme and schedule suites and the MB-7 export and erasure suites: a member-owned copy is a programme, so it joins both.
  ...[
    'verify-plans',
    'verify-schedule',
    'verify-snapshots',
    'verify-plans-guards',
    'verify-account',
    'verify-erasure',
  ].map((name) => [`scripts/backend/${name}.mjs`, G21_API_URL]),
  ['scripts/backend/verify-gym-offers.mjs', G21_API_URL],
  ['scripts/backend/verify-gym-offer-privacy.mjs', G21_API_URL],
];
const runSuite = (script, args) =>
  spawnSync(process.execPath, [script, ...args], { cwd: REPO_ROOT, stdio: 'inherit' }).status;

/** The database half of the contract check (private.contracts against the latest snapshot), bound to the replay. */
const replayContracts = (dir) =>
  verifyContracts({ projectDir: resolve(dir), expectedApiUrl: G21_API_URL });

/** `supabase db lint` on the replay (the repository's own `pnpm backend:lint` step, bound to the replay): zero warnings and errors. */
const replayLint = (dir) =>
  spawnSync(process.execPath, ['scripts/ci/backend-ci.mjs', 'lint', resolve(dir), G21_API_URL], {
    cwd: REPO_ROOT,
    stdio: 'inherit',
  }).status;

/** Creates and starts a fresh replay, runs the given suites (default: all), the SQL lint and the contract check on it, and always stops it. Returns the failures. */
export function verify(
  dir = mkdtempSync(join(tmpdir(), 'fitlog-g21-replay-')),
  {
    run = spawnRunner,
    suite = runSuite,
    suites = G21_SUITES,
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
        ? `\nG21.api replay: ${failed.length} of ${G21_SUITES.length} suites failed: ${failed.join(', ')}\n`
        : `\nG21.api replay: all ${G21_SUITES.length} suites passed on a fresh ${G21_PROJECT_ID} (${G21_API_URL}); the replay was stopped\n`,
    );
    process.exitCode = failed.length ? 1 : 0;
  } else if (!commands[command] || !dir) {
    process.stderr.write(
      'usage: node scripts/backend/replay-g21.mjs create|start|stop <directory> | verify [directory]\n',
    );
    process.exitCode = 1;
  } else {
    commands[command](dir);
    process.stdout.write(`${command}: ${resolve(dir)} (${G21_PROJECT_ID}, ${G21_API_URL})\n`);
  }
}
