import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { verifyContracts } from './verify-contracts.mjs';
import { invokedDirectly, projectId, REPO_ROOT, spawnRunner } from './local-stack.mjs';
import { G17OWNER_SUITES } from './replay-g17owner.mjs';

// A disposable local Supabase project for G18.api (adult gym linking and purpose-aware utility messages). It is a copy of supabase/
// with its own project_id and 644xx ports, so it never shares a container, volume or port with the shared stack (553xx) or any other
// replay (564xx to 619xx). `verify` builds it fresh from the committed migrations, runs every suite that sends a gym command beside
// the two G18.api suites, checks the contract and the SQL lint, and always stops it and removes its containers and volumes. Usage:
//   node scripts/backend/replay-g18.mjs create|start|stop <empty directory>
//   node scripts/backend/replay-g18.mjs verify [empty directory]   (pnpm backend:test:replay-g18)
//
// The replay's copy of config.toml also lists a second block of fixed test numbers (916000000101 to 916000000106) with the SAME fixed
// code as G13.test's block. G13.test's numbers cannot be gym register phones (the register takes +91 followed by 6 to 9), and a phone
// claim needs a number that is both. The extra block exists only in this disposable copy: the committed config.toml, the test-number
// guard (check-auth-config) and the shared stack are untouched, and the numbers are written nowhere in the repository's configuration.

export const G18_PROJECT_ID = 'fitlog_g18_replay';
export const G18_PORT_BASE = 64420;
export const G18_API_URL = `http://127.0.0.1:${G18_PORT_BASE + 1}`;
/** The extra fixed test numbers of this replay only: valid register phones (+91, then 6 to 9), written without the plus sign. */
export const G18_TEST_NUMBERS = [101, 102, 103, 104, 105, 106].map((n) => `916000000${n}`);
const PORTS = {
  55321: G18_PORT_BASE + 1,
  55322: G18_PORT_BASE + 2,
  55320: G18_PORT_BASE,
  55329: G18_PORT_BASE + 9,
  55323: G18_PORT_BASE + 3,
  55324: G18_PORT_BASE + 4,
  55327: G18_PORT_BASE + 7,
  8183: G18_PORT_BASE + 8,
};
/** Any port setting in the shared stack's 553xx range, mapped or not. */
const SHARED_PORT = /^\s*\w*port\s*=\s*553\d\d\b/m;
/** A port in another disposable replay's range: 564xx up to 619xx, or any other 644xx port than this replay's own 6442x. */
const OTHER_REPLAY_PORT =
  /^\s*\w*port\s*=\s*(?:(?:56[4-9]|5[7-9]\d|60\d|61\d)\d\d|644(?!2\d)\d\d)\b/m;
const EXCLUDED =
  'imgproxy,edge-runtime,studio,logflare,vector,supavisor,realtime,storage-api,postgres-meta';

/** The replay's config.toml text from the repository's. Throws if any shared-stack port or the shared project_id survives. */
export function g18Config(text) {
  let out = text
    .replace(/^project_id = .*$/m, `project_id = "${G18_PROJECT_ID}"`)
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
    `[auth.sms.test_otp]\n# G18.api replay only: valid gym register phones, same fixed code (see scripts/backend/replay-g18.mjs).\n${G18_TEST_NUMBERS.map((n) => `${n} = "${code}"`).join('\n')}`,
  );
  if (projectId(out) !== G18_PROJECT_ID)
    throw new Error('The replay config must name its own project_id');
  if (SHARED_PORT.test(out))
    throw new Error(
      `The replay config still uses a shared-stack port: ${SHARED_PORT.exec(out)[0].trim()}`,
    );
  if (OTHER_REPLAY_PORT.test(out))
    throw new Error(
      `The replay config uses another replay's port: ${OTHER_REPLAY_PORT.exec(out)[0].trim()}`,
    );
  if (!out.includes(`port = ${new URL(G18_API_URL).port}`))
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
  writeFileSync(config, g18Config(readFileSync(config, 'utf8')));
  return target;
}

function supabase(args, dir, run) {
  const config = readFileSync(join(resolve(dir), 'supabase', 'config.toml'), 'utf8');
  if (projectId(config) !== G18_PROJECT_ID || SHARED_PORT.test(config))
    throw new Error('Not the G18.api replay project; refusing');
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
 * two G18.api suites. Each entry is [script, ...arguments after the directory].
 */
export const G18_SUITES = [
  ...G17OWNER_SUITES.map(([script]) => [script, G18_API_URL]),
  ['scripts/backend/verify-gym-link.mjs', G18_API_URL],
  ['scripts/backend/verify-gym-messages.mjs', G18_API_URL],
];
const runSuite = (script, args) =>
  spawnSync(process.execPath, [script, ...args], { cwd: REPO_ROOT, stdio: 'inherit' }).status;

/** The database half of the contract check (private.contracts against the latest snapshot), bound to the replay. */
const replayContracts = (dir) =>
  verifyContracts({ projectDir: resolve(dir), expectedApiUrl: G18_API_URL });

/** `supabase db lint` on the replay (the repository's own `pnpm backend:lint` step, bound to the replay): zero warnings and errors. */
const replayLint = (dir) =>
  spawnSync(process.execPath, ['scripts/ci/backend-ci.mjs', 'lint', resolve(dir), G18_API_URL], {
    cwd: REPO_ROOT,
    stdio: 'inherit',
  }).status;

/** Creates and starts a fresh replay, runs the given suites (default: all), the SQL lint and the contract check on it, and always stops it. Returns the failures. */
export function verify(
  dir = mkdtempSync(join(tmpdir(), 'fitlog-g18-replay-')),
  {
    run = spawnRunner,
    suite = runSuite,
    suites = G18_SUITES,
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
        ? `\nG18.api replay: ${failed.length} of ${G18_SUITES.length} suites failed: ${failed.join(', ')}\n`
        : `\nG18.api replay: all ${G18_SUITES.length} suites passed on a fresh ${G18_PROJECT_ID} (${G18_API_URL}); the replay was stopped\n`,
    );
    process.exitCode = failed.length ? 1 : 0;
  } else if (!commands[command] || !dir) {
    process.stderr.write(
      'usage: node scripts/backend/replay-g18.mjs create|start|stop <directory> | verify [directory]\n',
    );
    process.exitCode = 1;
  } else {
    commands[command](dir);
    process.stdout.write(`${command}: ${resolve(dir)} (${G18_PROJECT_ID}, ${G18_API_URL})\n`);
  }
}
