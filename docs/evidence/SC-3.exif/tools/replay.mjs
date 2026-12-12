// SC-3 evidence: a disposable local Supabase project for the logger journeys on an emulator (boxes 2 and 4).
// It is a copy of supabase/ with its own project_id (fitlog_sc3exif_replay) and 601xx ports, so it never shares a container,
// volume or port with the shared stack at 55321 or with another replay (MB-6 584xx, QA-11 586xx, others below 601xx).
//   node docs/evidence/SC-3.exif/tools/replay.mjs create|start|stop <empty directory>
// Stop it, with its volumes, when done.
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const REPO = resolve(new URL('../../../..', import.meta.url).pathname);
export const PROJECT = 'fitlog_sc3exif_replay';
export const API = 'http://127.0.0.1:60121';
const PORTS = {
  55321: 60121,
  55322: 60122,
  55320: 60120,
  55329: 60129,
  55323: 60123,
  55324: 60124,
  55327: 60127,
  8183: 60128,
};
// Storage and the Edge runtime run (attempt 2): I-05 photos go through personal-image-url-v1 and the private bucket.
const EXCLUDED = 'imgproxy,studio,logflare,vector,supavisor,realtime,postgres-meta';

export function replayConfig(text) {
  const out = text
    .replace(/^project_id = .*$/m, `project_id = "${PROJECT}"`)
    .replace(/^(\s*(?:port|shadow_port|inspector_port)\s*=\s*)(\d+)\s*$/gm, (line, key, port) =>
      PORTS[port] ? `${key}${PORTS[port]}` : line,
    );
  if (!out.includes(`project_id = "${PROJECT}"`)) throw new Error('project_id was not replaced');
  const ports = [...out.matchAll(/^\s*\w*port\s*=\s*(\d+)\s*$/gm)].map((m) => Number(m[1]));
  const foreign = ports.filter((p) => p >= 50000 && (p < 60100 || p > 60199));
  if (foreign.length) throw new Error(`ports outside 601xx survive: ${foreign.join(', ')}`);
  return out;
}

function guard(dir) {
  // Checks the file as it is on disk (not a rewritten copy): exactly this project id, and every port in 601xx.
  const config = readFileSync(join(resolve(dir), 'supabase', 'config.toml'), 'utf8');
  const ids = [...config.matchAll(/^project_id\s*=\s*"([^"]*)"\s*$/gm)].map((m) => m[1]);
  const ports = [...config.matchAll(/^\s*\w*port\s*=\s*(\d+)\s*$/gm)].map((m) => Number(m[1]));
  if (
    ids.length !== 1 ||
    ids[0] !== PROJECT ||
    ports.some((p) => p >= 50000 && (p < 60100 || p > 60199))
  )
    throw new Error('Not the SC-3 replay; refusing');
}

function supabase(args, dir) {
  guard(dir);
  const out = spawnSync('pnpm', ['exec', 'supabase', ...args, '--workdir', resolve(dir)], {
    cwd: REPO,
    stdio: 'inherit',
  });
  if (out.status !== 0) throw new Error(`supabase ${args[0]} failed`);
}

function status(dir) {
  guard(dir);
  const json = execFileSync(
    'pnpm',
    ['exec', 'supabase', 'status', '-o', 'json', '--workdir', resolve(dir)],
    { cwd: REPO, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
  );
  const s = JSON.parse(json);
  if (s.API_URL !== API) throw new Error(`replay API is ${s.API_URL}, expected ${API}`);
  return s;
}

const commands = {
  create(dir) {
    const target = resolve(dir);
    if (existsSync(target) && readdirSync(target).length) throw new Error(`${target} is not empty`);
    cpSync(join(REPO, 'supabase'), join(target, 'supabase'), {
      recursive: true,
      filter: (path) => !/[/\\]\.(temp|branches)([/\\]|$)/.test(path),
    });
    const config = join(target, 'supabase', 'config.toml');
    writeFileSync(config, replayConfig(readFileSync(config, 'utf8')));
  },
  start: (dir) => supabase(['start', '-x', EXCLUDED], dir),
  stop: (dir) => {
    status(dir); // the running API must be the replay's before its volumes are removed
    supabase(['stop', '--no-backup'], dir);
  },
  key: (dir) => process.stdout.write(status(dir).PUBLISHABLE_KEY),
};

const [command, dir] = process.argv.slice(2);
if (!commands[command] || !dir) {
  process.stderr.write('usage: node replay.mjs create|start|stop|key <directory>\n');
  process.exitCode = 2;
} else {
  await commands[command](dir);
}
