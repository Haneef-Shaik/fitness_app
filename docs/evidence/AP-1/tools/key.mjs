// AP-1 evidence: prints the publishable key of the disposable AP-1 replay (fitlog_ap1_replay, http://127.0.0.1:61821) and nothing else.
//   node key.mjs <replay dir>
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const REPO = resolve(new URL('../../../..', import.meta.url).pathname);
const dir = resolve(process.argv[2] ?? '');
const config = readFileSync(resolve(dir, 'supabase/config.toml'), 'utf8');
if (!config.includes('project_id = "fitlog_ap1_replay"') || !config.includes('port = 61821'))
  throw new Error('Not the AP-1 replay; refusing');
const status = JSON.parse(
  execFileSync('pnpm', ['exec', 'supabase', 'status', '-o', 'json', '--workdir', dir], {
    cwd: REPO,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }),
);
if (status.API_URL !== 'http://127.0.0.1:61821') throw new Error(`replay API is ${status.API_URL}`);
process.stdout.write(status.PUBLISHABLE_KEY);
