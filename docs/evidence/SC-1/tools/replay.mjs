// SC-1 evidence: a disposable local Supabase project for the logger journeys on an emulator (boxes 2 and 4).
// It is a copy of supabase/ with its own project_id (fitlog_sc1_replay) and 585xx ports, so it never shares a container,
// volume or port with the shared stack at 55321 or with another replay (MB-6 584xx, QA-11 586xx, others below 585xx).
//   node docs/evidence/SC-1/tools/replay.mjs create|start|stop <empty directory>
// Stop it, with its volumes, when done.
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const REPO = resolve(new URL('../../../..', import.meta.url).pathname);
export const PROJECT = 'fitlog_sc1_replay';
export const API = 'http://127.0.0.1:58521';
const PORTS = {
  55321: 58521,
  55322: 58522,
  55320: 58520,
  55329: 58529,
  55323: 58523,
  55324: 58524,
  55327: 58527,
  8183: 58528,
};
const EXCLUDED =
  'imgproxy,edge-runtime,studio,logflare,vector,supavisor,realtime,storage-api,postgres-meta';

export function replayConfig(text) {
  const out = text
    .replace(/^project_id = .*$/m, `project_id = "${PROJECT}"`)
    .replace(/^(\s*(?:port|shadow_port|inspector_port)\s*=\s*)(\d+)\s*$/gm, (line, key, port) =>
      PORTS[port] ? `${key}${PORTS[port]}` : line,
    );
  if (!out.includes(`project_id = "${PROJECT}"`)) throw new Error('project_id was not replaced');
  const ports = [...out.matchAll(/^\s*\w*port\s*=\s*(\d+)\s*$/gm)].map((m) => Number(m[1]));
  const foreign = ports.filter((p) => p >= 50000 && (p < 58500 || p > 58599));
  if (foreign.length) throw new Error(`ports outside 585xx survive: ${foreign.join(', ')}`);
  return out;
}

function guard(dir) {
  const config = readFileSync(join(resolve(dir), 'supabase', 'config.toml'), 'utf8');
  replayConfig(config);
  if (!config.includes(`project_id = "${PROJECT}"`) || config.includes('port = 55321'))
    throw new Error('Not the SC-1 replay; refusing');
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
  stop: (dir) => supabase(['stop', '--no-backup'], dir),
  key: (dir) => process.stdout.write(status(dir).PUBLISHABLE_KEY),
};

const [command, dir] = process.argv.slice(2);
if (!commands[command] || !dir) {
  process.stderr.write('usage: node replay.mjs create|start|stop|key <directory>\n');
  process.exitCode = 2;
} else {
  await commands[command](dir);
}
