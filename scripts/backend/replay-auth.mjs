import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  invokedDirectly,
  LOCAL_API_URL,
  projectId,
  REPO_ROOT,
  spawnRunner,
} from './local-stack.mjs';

// A disposable local Supabase project for SC-5's device journeys (sign-up, sign-in, reset, Google and Apple, onboarding
// resume). It is a copy of supabase/ with its own project_id and 569xx ports, so it never shares a container, volume or
// port with the shared stack at 55321, with MB-1's replay (564xx), MB-2's (565xx) or MB-5's (566xx). Its auth config adds
// the local fake OIDC issuer (scripts/backend/fake-oidc-issuer.mjs) in GoTrue's generic OIDC slot, which the shared config
// does not have. Usage:
//   node scripts/backend/replay-auth.mjs create|start|stop <empty directory>
// There is no `verify` here: the journeys are run by hand on an emulator (docs/evidence/SC-5). Stop it, with its volumes,
// when done. The project directory is bound to the replay through localDatabase({ projectDir, expectedApiUrl }).

export const REPLAY_PROJECT_ID = 'fitlog_sc5_replay';
export const REPLAY_API_URL = 'http://127.0.0.1:56921';
/** The local mail inbox (Mailpit) web and API port: where the verify and reset emails are read. Nothing is sent out. */
export const REPLAY_MAIL_URL = 'http://127.0.0.1:56924';
export const FAKE_ISSUER_PORT = 56930;
export const FAKE_ISSUER_URL = `http://host.docker.internal:${FAKE_ISSUER_PORT}`;
/** The journey driver's mint endpoint (fake-oidc-mint.mjs): the app reaches it from the emulator as 10.0.2.2:<port>. */
export const MINT_PORT = 56931;
export const FAKE_CLIENT_ID = 'fitlog-local-test';
export const FAKE_AUTH_PROVIDER = 'keycloak';
const PORTS = {
  55321: 56921,
  55322: 56922,
  55320: 56920,
  55329: 56929,
  55323: 56923,
  55324: 56924,
  55327: 56927,
  8183: 56928,
};
/** Any port setting in the shared stack's 553xx range, mapped or not. */
const SHARED_PORT = /^\s*\w*port\s*=\s*553\d\d\b/m;
/** Any port setting in another replay's range: MB-1 564xx, MB-2 565xx, MB-5 566xx (and the unused 567xx and 568xx). */
const OTHER_REPLAY_PORT = /^\s*\w*port\s*=\s*56[4-8]\d\d\b/m;
const EXCLUDED =
  'imgproxy,edge-runtime,studio,logflare,vector,supavisor,realtime,storage-api,postgres-meta';

/** The replay's config.toml text from the repository's. Throws if any shared-stack port or the shared project_id survives. */
export function replayConfig(text) {
  const out = text
    .replace(/^project_id = .*$/m, `project_id = "${REPLAY_PROJECT_ID}"`)
    .replace(/^(\s*(?:port|shadow_port|inspector_port)\s*=\s*)(\d+)\s*$/gm, (line, key, port) =>
      PORTS[port] ? `${key}${PORTS[port]}` : line,
    )
    .replace(
      /^\[auth\.web3\.solana\]$/m,
      `[auth.external.${FAKE_AUTH_PROVIDER}]\nenabled = true\nclient_id = "${FAKE_CLIENT_ID}"\nsecret = "local-test-not-a-secret"\nurl = "${FAKE_ISSUER_URL}"\nskip_nonce_check = false\n\n[auth.web3.solana]`,
    );
  if (projectId(out) !== REPLAY_PROJECT_ID)
    throw new Error('The replay config must name its own project_id');
  if (SHARED_PORT.test(out))
    throw new Error(
      `The replay config still uses a shared-stack port: ${SHARED_PORT.exec(out)[0].trim()}`,
    );
  if (OTHER_REPLAY_PORT.test(out))
    throw new Error(
      `The replay config uses another replay's port: ${OTHER_REPLAY_PORT.exec(out)[0].trim()}`,
    );
  if (!out.includes(`port = ${new URL(REPLAY_API_URL).port}`))
    throw new Error('The replay API port was not applied');
  if (!out.includes(`[auth.external.${FAKE_AUTH_PROVIDER}]`))
    throw new Error('The replay auth config was not applied');
  if (!out.includes('"fitlog://auth/callback"'))
    throw new Error('The replay must allow the app redirect fitlog://auth/callback');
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
  writeFileSync(config, replayConfig(readFileSync(config, 'utf8')));
  return target;
}

function supabase(args, dir, run) {
  const config = readFileSync(join(resolve(dir), 'supabase', 'config.toml'), 'utf8');
  if (
    projectId(config) !== REPLAY_PROJECT_ID ||
    config.includes(`port = ${new URL(LOCAL_API_URL).port}`) ||
    SHARED_PORT.test(config) ||
    OTHER_REPLAY_PORT.test(config)
  )
    throw new Error('Not the SC-5 replay project; refusing');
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

/** The backend suites SC-5's change touches (the identity ones), bound to the replay: [script, ...args after the directory]. */
export const REPLAY_SUITES = [
  ['scripts/backend/verify-identity.mjs', REPLAY_API_URL],
  ['scripts/backend/verify-onboarding.mjs', REPLAY_API_URL],
  ['scripts/backend/verify-auth-email.mjs', REPLAY_API_URL],
];
const runSuite = (script, args) =>
  spawnSync(process.execPath, [script, ...args], { cwd: REPO_ROOT, stdio: 'inherit' }).status;

/** Runs the suites on an already started replay in `target`. Returns the scripts that failed. */
export function runSuites(target, suite = runSuite) {
  const failed = [];
  for (const [script, ...rest] of REPLAY_SUITES)
    if (suite(script, [target, ...rest]) !== 0) failed.push(script);
  return failed;
}

/** Creates and starts a fresh replay, runs the suites on it, and always stops it. Returns the scripts that failed. */
export function verify(
  dir = mkdtempSync(join(tmpdir(), 'fitlog-sc5-replay-')),
  { run = spawnRunner, suite = runSuite } = {},
) {
  const target = create(dir);
  try {
    start(target, run);
    return runSuites(target, suite);
  } finally {
    stop(target, run);
  }
}

if (invokedDirectly(import.meta.url)) {
  const [command, dir] = process.argv.slice(2);
  const commands = { create, start: (d) => start(d), stop: (d) => stop(d) };
  if (!commands[command] || !dir) {
    process.stderr.write(
      'usage: node scripts/backend/replay-auth.mjs create|start|stop <directory>\n',
    );
    process.exitCode = 1;
  } else {
    commands[command](dir);
    process.stdout.write(`${command}: ${resolve(dir)} (${REPLAY_PROJECT_ID}, ${REPLAY_API_URL})\n`);
  }
}
