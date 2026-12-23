import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { create, g15Config } from '../../../../scripts/backend/replay-g15.mjs';
import { invokedDirectly, REPO_ROOT } from '../../../../scripts/backend/local-stack.mjs';
import { EXCLUDED } from '../../../../scripts/backend/replay-account.mjs';

// G15.app's own disposable replay: the G15 replay under another project id and on 653xx ports, so it never meets the shared
// stack or another run's G15 replay. With `--stand-in`, the replay's copy of the store adapter (never the repository's) is
// replaced by stand-in-server.ts, for the phone captures of the states that need a store.
//   node replay.mjs create <empty dir> [--stand-in] | start <dir> | stop <dir>

export const APP_PROJECT_ID = 'fitlog_g15app_replay';
export const APP_API_URL = 'http://127.0.0.1:65301';

export function appConfig(text) {
  const out = g15Config(text)
    .replace(/^project_id = .*$/m, `project_id = "${APP_PROJECT_ID}"`)
    .replace(/^(\s*(?:port|shadow_port|inspector_port)\s*=\s*)652(\d\d)\s*$/gm, '$1653$2');
  if (!out.includes('port = 65301')) throw new Error('The replay ports were not applied');
  return out;
}

if (invokedDirectly(import.meta.url)) {
  const [command, dir, flag] = process.argv.slice(2);
  if (!command || !dir) throw new Error('usage: create|start|stop <dir> [--stand-in]');
  const target = resolve(dir);
  const config = join(target, 'supabase', 'config.toml');
  if (command === 'create') {
    create(target);
    writeFileSync(
      config,
      appConfig(readFileSync(join(REPO_ROOT, 'supabase', 'config.toml'), 'utf8')),
    );
    if (flag === '--stand-in')
      writeFileSync(
        join(target, 'supabase', 'functions', '_shared', 'store', 'adapter.ts'),
        readFileSync(new URL('./stand-in-server.ts', import.meta.url), 'utf8'),
      );
  } else {
    if (!readFileSync(config, 'utf8').includes(`project_id = "${APP_PROJECT_ID}"`))
      throw new Error('Not the G15.app replay; refusing');
    const args = command === 'start' ? ['start', '-x', EXCLUDED] : ['stop', '--no-backup'];
    const out = spawnSync('pnpm', ['exec', 'supabase', ...args, '--workdir', target], {
      cwd: REPO_ROOT,
      stdio: 'inherit',
    });
    process.exitCode = out.status ?? 1;
  }
}
