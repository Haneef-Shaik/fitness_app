// SC-6 evidence: the disposable local Supabase project the settings journeys run on. It is a copy of supabase/ with its
// own project_id (fitlog_sc6_replay) and 593xx ports, so it never shares a container, volume or port with the shared stack
// at 55321 or with any other replay. Storage and the Edge runtime stay on: the export bundle is read from Storage, and
// erasure deletes objects through Storage. Same shape as scripts/backend/replay-account.mjs (MB-7), which is not edited.
//   node replay.mjs create|start|stop <empty directory>
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { projectId, REPO_ROOT } from '../../../../scripts/backend/local-stack.mjs';

export const REPLAY_PROJECT_ID = 'fitlog_sc6_replay';
export const REPLAY_API_URL = 'http://127.0.0.1:59321';
const PORTS = {
  55321: 59321,
  55322: 59322,
  55320: 59320,
  55329: 59329,
  55323: 59323,
  55324: 59324,
  55327: 59327,
  8183: 59328,
};
const SHARED_PORT = /^\s*\w*port\s*=\s*553\d\d\b/m;
const EXCLUDED = 'imgproxy,studio,logflare,vector,supavisor,realtime,postgres-meta';

function replayConfig(text) {
  const out = text
    .replace(/^project_id = .*$/m, `project_id = "${REPLAY_PROJECT_ID}"`)
    .replace(/^(\s*(?:port|shadow_port|inspector_port)\s*=\s*)(\d+)\s*$/gm, (line, key, port) =>
      PORTS[port] ? `${key}${PORTS[port]}` : line,
    );
  if (projectId(out) !== REPLAY_PROJECT_ID)
    throw new Error('The replay must name its own project_id');
  if (SHARED_PORT.test(out))
    throw new Error(`A shared-stack port survived: ${SHARED_PORT.exec(out)[0].trim()}`);
  const other = /^\s*\w*port\s*=\s*(\d+)\s*$/gm;
  for (const [, port] of out.matchAll(other))
    if (Number(port) >= 54000 && !/^593\d\d$/.test(port))
      throw new Error(`A port outside 593xx survived: ${port}`);
  return out;
}

function create(dir) {
  const target = resolve(dir);
  if (existsSync(target) && readdirSync(target).length) throw new Error(`${target} is not empty`);
  cpSync(join(REPO_ROOT, 'supabase'), join(target, 'supabase'), {
    recursive: true,
    filter: (path) => !/[/\\]\.(temp|branches)([/\\]|$)/.test(path),
  });
  const config = join(target, 'supabase', 'config.toml');
  writeFileSync(config, replayConfig(readFileSync(config, 'utf8')));
}

function supabase(args, dir) {
  const config = readFileSync(join(resolve(dir), 'supabase', 'config.toml'), 'utf8');
  if (projectId(config) !== REPLAY_PROJECT_ID || SHARED_PORT.test(config))
    throw new Error('Not the SC-6 replay; refusing');
  const out = spawnSync('pnpm', ['exec', 'supabase', ...args, '--workdir', resolve(dir)], {
    cwd: REPO_ROOT,
    stdio: 'inherit',
  });
  if (out.status !== 0) throw new Error(`supabase ${args[0]} failed (exit ${out.status})`);
}

const [command, dir] = process.argv.slice(2);
const commands = {
  create,
  start: (d) => supabase(['start', '-x', EXCLUDED], d),
  stop: (d) => supabase(['stop', '--no-backup'], d),
};
if (!commands[command] || !dir) {
  process.stderr.write('usage: node replay.mjs create|start|stop <directory>\n');
  process.exitCode = 2;
} else {
  commands[command](dir);
  process.stdout.write(`${command}: ${resolve(dir)} (${REPLAY_PROJECT_ID}, ${REPLAY_API_URL})\n`);
}
