// SC-5.staff evidence: a disposable local Supabase project of its own for the device run (AC37 journey and the screen captures).
// It is a copy of supabase/ with project_id fitlog_sc5s_replay and ports 621xx, so it never shares a container, volume or
// port with the shared stack (553xx), the G17.api replay (570xx) or any other replay (564xx to 569xx).
//   node docs/evidence/SC-5.staff/replay-app.mjs create <empty directory>
//   node docs/evidence/SC-5.staff/replay-app.mjs start|stop|status <directory>   (stop removes containers and volumes)
import { cpSync, existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { g17ReplayConfig } from '../../../../scripts/backend/replay-g17.mjs';

export const STAFF_PROJECT_ID = 'fitlog_sc5s_replay';
export const STAFF_API_URL = 'http://127.0.0.1:62021';
const REPO_ROOT = resolve(fileURLToPath(import.meta.url), '../../../../..');
const EXCLUDED =
  'imgproxy,edge-runtime,studio,logflare,vector,supavisor,realtime,storage-api,postgres-meta';

/** The G17.api replay's config (own project id, 570xx ports) moved to this run's own project id and 621xx ports. */
export function staffReplayConfig(text) {
  const moved = g17ReplayConfig(text)
    .replace(/^project_id = .*$/m, `project_id = "${STAFF_PROJECT_ID}"`)
    .replace(
      /^(\s*(?:port|shadow_port|inspector_port)\s*=\s*)57(\d{3})\s*$/gm,
      (_line, key, rest) => `${key}62${rest}`,
    );
  if (/^\s*\w*port\s*=\s*(553|564|565|566|567|568|569|570)\d\d\b/m.test(moved)) {
    throw new Error('The replay config still uses a port of the shared stack or another replay');
  }
  return moved;
}

function create(dir) {
  const target = resolve(dir);
  if (existsSync(target) && readdirSync(target).length)
    throw new Error(`${target} is not empty; refusing to overwrite it`);
  cpSync(join(REPO_ROOT, 'supabase'), join(target, 'supabase'), {
    recursive: true,
    filter: (path) => !/[/\\]\.(temp|branches)([/\\]|$)/.test(path),
  });
  const config = join(target, 'supabase', 'config.toml');
  writeFileSync(config, staffReplayConfig(readFileSync(config, 'utf8')));
}

function supabase(args, dir) {
  const target = resolve(dir);
  const config = readFileSync(join(target, 'supabase', 'config.toml'), 'utf8');
  if (!config.includes(`project_id = "${STAFF_PROJECT_ID}"`))
    throw new Error('Not the SC-5.staff replay project; refusing');
  const out = spawnSync('pnpm', ['exec', 'supabase', ...args, '--workdir', target], {
    cwd: REPO_ROOT,
    stdio: 'inherit',
  });
  if (out.status !== 0) throw new Error(`supabase ${args[0]} failed`);
}

const [cmd, dir] = process.argv.slice(2);
if (import.meta.url === `file://${process.argv[1]}`) {
  if (!dir) throw new Error('usage: replay-app.mjs create|start|stop|status <directory>');
  if (cmd === 'create') create(dir);
  else if (cmd === 'start') supabase(['start', '-x', EXCLUDED], dir);
  else if (cmd === 'stop') supabase(['stop', '--no-backup'], dir);
  else if (cmd === 'status') supabase(['status'], dir);
  else throw new Error('unknown command');
}
