import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { verifyContracts } from './verify-contracts.mjs';
import { invokedDirectly, projectId, REPO_ROOT, spawnRunner } from './local-stack.mjs';
import { ap3Config, AP3_PORT_BASE, AP3_SUITES } from './replay-ap3.mjs';

// A disposable local Supabase project for AP-5 (e1RM v2, one-off reschedule, imports). It is a copy of supabase/ with its own
// project_id and 6546x ports, so it never shares a container, volume or port with the shared stack (553xx) or another replay.
// `verify` builds it fresh from the committed migrations, runs the AP-3 replay's suites and AP-5's own, checks the SQL lint and
// the contract, and always stops it and removes its containers and volumes. Usage:
//   node scripts/backend/replay-ap5.mjs create|start|stop <empty directory>
//   node scripts/backend/replay-ap5.mjs verify [empty directory]   (pnpm backend:test:replay-ap5)

export const AP5_PROJECT_ID = 'fitlog_ap5_replay';
export const AP5_PORT_BASE = 65460;
export const AP5_API_URL = `http://127.0.0.1:${AP5_PORT_BASE + 1}`;
const SHARED_PORT = /^\s*\w*port\s*=\s*553\d\d\b/m;
const EXCLUDED =
  'imgproxy,edge-runtime,studio,logflare,vector,supavisor,realtime,storage-api,postgres-meta';

/** The replay's config.toml text from the repository's: AP-3's rewrite, moved to AP-5's project id and ports. */
export function ap5Config(text) {
  const out = ap3Config(text)
    .replace(/^project_id = .*$/m, `project_id = "${AP5_PROJECT_ID}"`)
    .replace(/^(\s*\w*port\s*=\s*)(\d+)(\s*)$/gm, (line, key, port, tail) =>
      Number(port) >= AP3_PORT_BASE && Number(port) < AP3_PORT_BASE + 10
        ? `${key}${AP5_PORT_BASE + (Number(port) - AP3_PORT_BASE)}${tail}`
        : line,
    )
    .replace('# AP-3 replay only', '# AP-5 replay only');
  if (projectId(out) !== AP5_PROJECT_ID)
    throw new Error('The replay config must name its own project_id');
  if (SHARED_PORT.test(out)) throw new Error('The replay config still uses a shared-stack port');
  if (!out.includes(`port = ${new URL(AP5_API_URL).port}`))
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
  writeFileSync(config, ap5Config(readFileSync(config, 'utf8')));
  return target;
}

function supabase(args, dir, run) {
  const config = readFileSync(join(resolve(dir), 'supabase', 'config.toml'), 'utf8');
  if (projectId(config) !== AP5_PROJECT_ID || SHARED_PORT.test(config))
    throw new Error('Not the AP-5 replay project; refusing');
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

export const AP5_OWN_SUITES = ['scripts/backend/verify-parity.mjs'];

/** The AP-3 replay's suites and AP-5's own, all bound to this replay. */
export const AP5_SUITES = [...AP3_SUITES.map(([script]) => script), ...AP5_OWN_SUITES].map(
  (script) => [script, AP5_API_URL],
);
const runSuite = (script, args) =>
  spawnSync(process.execPath, [script, ...args], { cwd: REPO_ROOT, stdio: 'inherit' }).status;

const replayContracts = (dir) =>
  verifyContracts({ projectDir: resolve(dir), expectedApiUrl: AP5_API_URL });

/** `supabase db lint` on the replay: zero warnings and errors. */
const replayLint = (dir) =>
  spawnSync(process.execPath, ['scripts/ci/backend-ci.mjs', 'lint', resolve(dir), AP5_API_URL], {
    cwd: REPO_ROOT,
    stdio: 'inherit',
  }).status;

/** Creates and starts a fresh replay, runs the suites, the SQL lint and the contract check, and always stops it. */
export function verify(
  dir = mkdtempSync(join(tmpdir(), 'fitlog-ap5-replay-')),
  {
    run = spawnRunner,
    suite = runSuite,
    suites = AP5_SUITES,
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
        ? `\nAP-5 replay: ${failed.length} of ${AP5_SUITES.length} suites failed: ${failed.join(', ')}\n`
        : `\nAP-5 replay: all ${AP5_SUITES.length} suites passed on a fresh ${AP5_PROJECT_ID} (${AP5_API_URL}); the replay was stopped\n`,
    );
    process.exitCode = failed.length ? 1 : 0;
  } else if (!commands[command] || !dir) {
    process.stderr.write(
      'usage: node scripts/backend/replay-ap5.mjs create|start|stop <directory> | verify [directory]\n',
    );
    process.exitCode = 1;
  } else {
    commands[command](dir);
    process.stdout.write(`${command}: ${resolve(dir)} (${AP5_PROJECT_ID}, ${AP5_API_URL})\n`);
  }
}
