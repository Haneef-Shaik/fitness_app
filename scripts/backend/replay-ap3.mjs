import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { verifyContracts } from './verify-contracts.mjs';
import { invokedDirectly, projectId, REPO_ROOT, spawnRunner } from './local-stack.mjs';
import { G20_PORT_BASE, g20Config } from './replay-g20.mjs';
import { G22_SUITES } from './replay-g22.mjs';

// A disposable local Supabase project for AP-3 (progression rules). It is a copy of supabase/ with its own project_id and 6544x
// ports, so it never shares a container, volume or port with the shared stack (553xx) or another replay. `verify` builds it
// fresh from the committed migrations, runs every suite of the G22.api replay, the member training suites and the progression
// suite, checks the SQL lint and the contract, and always stops it and removes its containers and volumes. Usage:
//   node scripts/backend/replay-ap3.mjs create|start|stop <empty directory>
//   node scripts/backend/replay-ap3.mjs verify [empty directory]   (pnpm backend:test:replay-ap3)

export const AP3_PROJECT_ID = 'fitlog_ap3_replay';
export const AP3_PORT_BASE = 65440;
export const AP3_API_URL = `http://127.0.0.1:${AP3_PORT_BASE + 1}`;
/** Any port setting in the shared stack's 553xx range. */
const SHARED_PORT = /^\s*\w*port\s*=\s*553\d\d\b/m;
/** A port in another disposable replay's range: 564xx to 619xx, 644xx to 653xx, 6541x to 6543x or 655xx. */
const OTHER_REPLAY_PORT =
  /^\s*\w*port\s*=\s*(?:(?:56[4-9]|5[7-9]\d|60\d|61\d)\d\d|(?:64[4-9]|65[0-35])\d\d|654(?!4)\d\d)\b/m;
const EXCLUDED =
  'imgproxy,edge-runtime,studio,logflare,vector,supavisor,realtime,storage-api,postgres-meta';

/** The replay's config.toml text from the repository's. Throws if any shared-stack or other-replay port survives. */
export function ap3Config(text) {
  const out = g20Config(text)
    .replace(/^project_id = .*$/m, `project_id = "${AP3_PROJECT_ID}"`)
    .replace(/^(\s*\w*port\s*=\s*)(\d+)(\s*)$/gm, (line, key, port, tail) =>
      Number(port) >= G20_PORT_BASE && Number(port) < G20_PORT_BASE + 10
        ? `${key}${AP3_PORT_BASE + (Number(port) - G20_PORT_BASE)}${tail}`
        : line,
    )
    .replace('# G20.api replay only', '# AP-3 replay only');
  if (projectId(out) !== AP3_PROJECT_ID)
    throw new Error('The replay config must name its own project_id');
  if (SHARED_PORT.test(out))
    throw new Error(
      `The replay config still uses a shared-stack port: ${SHARED_PORT.exec(out)[0].trim()}`,
    );
  if (OTHER_REPLAY_PORT.test(out))
    throw new Error(
      `The replay config uses another replay's port: ${OTHER_REPLAY_PORT.exec(out)[0].trim()}`,
    );
  if (!out.includes(`port = ${new URL(AP3_API_URL).port}`))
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
  writeFileSync(config, ap3Config(readFileSync(config, 'utf8')));
  return target;
}

function supabase(args, dir, run) {
  const config = readFileSync(join(resolve(dir), 'supabase', 'config.toml'), 'utf8');
  if (projectId(config) !== AP3_PROJECT_ID || SHARED_PORT.test(config))
    throw new Error('Not the AP-3 replay project; refusing');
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

export const AP3_OWN_SUITES = ['scripts/backend/verify-progression.mjs'];

/** The G22.api replay's suites, the training suites it leaves out and AP-3's own, all bound to this replay. */
export const AP3_SUITES = [
  ...G22_SUITES.map(([script]) => script),
  ...['verify-logging', 'verify-set-merge', 'verify-history', 'verify-manage', 'verify-fixtures'].map(
    (name) => `scripts/backend/${name}.mjs`,
  ),
  ...AP3_OWN_SUITES,
].map((script) => [script, AP3_API_URL]);
const runSuite = (script, args) =>
  spawnSync(process.execPath, [script, ...args], { cwd: REPO_ROOT, stdio: 'inherit' }).status;

/** The database half of the contract check (private.contracts against the latest snapshot), bound to the replay. */
const replayContracts = (dir) =>
  verifyContracts({ projectDir: resolve(dir), expectedApiUrl: AP3_API_URL });

/** `supabase db lint` on the replay: zero warnings and errors. */
const replayLint = (dir) =>
  spawnSync(process.execPath, ['scripts/ci/backend-ci.mjs', 'lint', resolve(dir), AP3_API_URL], {
    cwd: REPO_ROOT,
    stdio: 'inherit',
  }).status;

/** Creates and starts a fresh replay, runs the given suites (default: all), the SQL lint and the contract check, and always stops it. */
export function verify(
  dir = mkdtempSync(join(tmpdir(), 'fitlog-ap3-replay-')),
  {
    run = spawnRunner,
    suite = runSuite,
    suites = AP3_SUITES,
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
        ? `\nAP-3 replay: ${failed.length} of ${AP3_SUITES.length} suites failed: ${failed.join(', ')}\n`
        : `\nAP-3 replay: all ${AP3_SUITES.length} suites passed on a fresh ${AP3_PROJECT_ID} (${AP3_API_URL}); the replay was stopped\n`,
    );
    process.exitCode = failed.length ? 1 : 0;
  } else if (!commands[command] || !dir) {
    process.stderr.write(
      'usage: node scripts/backend/replay-ap3.mjs create|start|stop <directory> | verify [directory]\n',
    );
    process.exitCode = 1;
  } else {
    commands[command](dir);
    process.stdout.write(`${command}: ${resolve(dir)} (${AP3_PROJECT_ID}, ${AP3_API_URL})\n`);
  }
}
