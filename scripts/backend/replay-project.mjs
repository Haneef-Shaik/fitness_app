import { cpSync, existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { invokedDirectly, LOCAL_API_URL, projectId, REPO_ROOT, spawnRunner } from './local-stack.mjs';

// A disposable local Supabase project for MB-1's guard mutation checks and the provider-linking suite. It is a copy of
// supabase/ with its own project_id and 564xx ports, so it never shares a container, volume or port with the shared stack
// at 55321. Its auth config adds what the shared config does not have: manual linking and the local fake OIDC issuer
// (scripts/backend/fake-oidc-issuer.mjs) in GoTrue's generic OIDC slot. Usage:
//   node scripts/backend/replay-project.mjs create|start|stop <empty directory>

export const REPLAY_PROJECT_ID = 'fitlog_mb1_replay';
export const REPLAY_API_URL = 'http://127.0.0.1:56421';
export const FAKE_ISSUER_PORT = 56430;
export const FAKE_ISSUER_URL = `http://host.docker.internal:${FAKE_ISSUER_PORT}`;
export const FAKE_CLIENT_ID = 'fitlog-local-test';
export const FAKE_AUTH_PROVIDER = 'keycloak';
const PORTS = { 55321: 56421, 55322: 56422, 55320: 56420, 55329: 56429, 55323: 56423, 55324: 56424, 55327: 56427, 8183: 56428 };
const EXCLUDED = 'imgproxy,edge-runtime,studio,logflare,vector,supavisor,realtime,storage-api,postgres-meta';

/** The replay's config.toml text from the repository's. Throws if any shared-stack port or the shared project_id survives. */
export function replayConfig(text) {
  let out = text.replace(/^project_id = .*$/m, `project_id = "${REPLAY_PROJECT_ID}"`)
    .replace(/^(\s*(?:port|shadow_port|inspector_port)\s*=\s*)(\d+)\s*$/gm, (line, key, port) => (PORTS[port] ? `${key}${PORTS[port]}` : line))
    .replace(/^enable_manual_linking = false$/m, 'enable_manual_linking = true')
    .replace(/^\[auth\.web3\.solana\]$/m, `[auth.external.${FAKE_AUTH_PROVIDER}]\nenabled = true\nclient_id = "${FAKE_CLIENT_ID}"\nsecret = "local-test-not-a-secret"\nurl = "${FAKE_ISSUER_URL}"\nskip_nonce_check = false\n\n[auth.web3.solana]`);
  if (projectId(out) !== REPLAY_PROJECT_ID) throw new Error('The replay config must name its own project_id');
  const shared = Object.keys(PORTS).filter((port) => new RegExp(`^\\s*(port|shadow_port|inspector_port)\\s*=\\s*${port}\\s*$`, 'm').test(out));
  if (shared.length) throw new Error(`The replay config still uses shared-stack port(s) ${shared.join(', ')}`);
  if (!out.includes('enable_manual_linking = true') || !out.includes(`[auth.external.${FAKE_AUTH_PROVIDER}]`)) throw new Error('The replay auth config was not applied');
  return out;
}

export function create(dir) {
  const target = resolve(dir);
  if (existsSync(target) && readdirSync(target).length) throw new Error(`${target} is not empty; refusing to overwrite it`);
  cpSync(join(REPO_ROOT, 'supabase'), join(target, 'supabase'), { recursive: true, filter: (path) => !/[/\\]\.(temp|branches)([/\\]|$)/.test(path) });
  const config = join(target, 'supabase', 'config.toml');
  writeFileSync(config, replayConfig(readFileSync(config, 'utf8')));
  return target;
}

function supabase(args, dir, run) {
  const config = readFileSync(join(resolve(dir), 'supabase', 'config.toml'), 'utf8');
  if (projectId(config) !== REPLAY_PROJECT_ID || config.includes(`port = ${new URL(LOCAL_API_URL).port}`)) throw new Error('Not the replay project; refusing');
  const out = run('pnpm', ['exec', 'supabase', ...args, '--workdir', resolve(dir)], { cwd: REPO_ROOT });
  if (out.status !== 0) throw new Error(`supabase ${args[0]} failed (${out.status === null ? out.error : `exit ${out.status}`})`);
}
export const start = (dir, run = spawnRunner) => supabase(['start', '-x', EXCLUDED], dir, run);
export const stop = (dir, run = spawnRunner) => supabase(['stop', '--no-backup'], dir, run);

if (invokedDirectly(import.meta.url)) {
  const [command, dir] = process.argv.slice(2);
  const commands = { create, start: (d) => start(d), stop: (d) => stop(d) };
  if (!commands[command] || !dir) { process.stderr.write('usage: node scripts/backend/replay-project.mjs create|start|stop <directory>\n'); process.exitCode = 1; }
  else { commands[command](dir); process.stdout.write(`${command}: ${resolve(dir)} (${REPLAY_PROJECT_ID}, ${REPLAY_API_URL})\n`); }
}
