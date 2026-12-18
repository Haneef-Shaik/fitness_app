// MB-1.offline evidence: create a disposable account on the MB-1.offline replay (never the shared stack), already verified, and
// optionally set up on the server (activated, every setup step saved), so a journey does not have to click through
// onboarding. Used for accounts the device has never seen.
//   node make-member.mjs <replay dir> <email@example.invalid> <password> [onboarded|new]
// "onboarded" (default) runs complete_onboarding_v1 and the five setup steps as that user, through the same RPCs the app
// calls; "new" leaves the account verified but with no profile (the app would show the notices first).
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const [dir, email, password, mode = 'onboarded'] = process.argv.slice(2);
if (!dir || !email || !password || !/@example\.invalid$/.test(email)) {
  process.stderr.write(
    'usage: node make-member.mjs <replay dir> <x@example.invalid> <password> [onboarded|new]\n',
  );
  process.exit(2);
}
const API = 'http://127.0.0.1:62121';
const DB = 'supabase_db_fitlog_mb1o_replay';
// `supabase status` inspects every local Supabase container on the host, so it fails for a moment whenever another agent's
// replay is being torn down: it is asked again (a few times) before it counts as a failure.
function readStatus() {
  // `status.json` in the replay directory is what `replay.mjs start` printed; it is read first so a torn-down neighbour cannot stop a run.
  if (existsSync(join(dir, 'status.json')))
    return JSON.parse(readFileSync(join(dir, 'status.json'), 'utf8'));
  let last;
  for (let attempt = 0; attempt < 8; attempt += 1) {
    try {
      return JSON.parse(
        execFileSync('pnpm', ['exec', 'supabase', 'status', '-o', 'json', '--workdir', dir], {
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'ignore'],
        }),
      );
    } catch (error) {
      last = error;
      execFileSync('sleep', ['5']);
    }
  }
  throw last;
}
const status = readStatus();
if (status.API_URL !== API) throw new Error('not the MB-1.offline replay');
const sql = (text) =>
  execFileSync(
    'docker',
    [
      'exec',
      '-i',
      DB,
      'psql',
      '-U',
      'postgres',
      '-d',
      'postgres',
      '-X',
      '-t',
      '-A',
      '-v',
      'ON_ERROR_STOP=1',
    ],
    {
      input: text,
      encoding: 'utf8',
    },
  ).trim();

const made = await fetch(`${API}/auth/v1/admin/users`, {
  method: 'POST',
  headers: {
    'content-type': 'application/json',
    apikey: status.SERVICE_ROLE_KEY,
    authorization: `Bearer ${status.SERVICE_ROLE_KEY}`,
  },
  body: JSON.stringify({ email, password, email_confirm: true }),
});
const user = await made.json();
if (!made.ok || !user.id) throw new Error(`create user failed: ${made.status}`);
if (mode === 'onboarded') {
  // Sign in as that user and call the RPCs the app calls, with the real access token (the server asks for a verified sign-in).
  const signIn = await fetch(`${API}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', apikey: status.PUBLISHABLE_KEY },
    body: JSON.stringify({ email, password }),
  });
  const token = (await signIn.json()).access_token;
  if (!signIn.ok || !token) throw new Error(`sign-in failed: ${signIn.status}`);
  const rpc = async (name, args) => {
    const res = await fetch(`${API}/rest/v1/rpc/${name}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        apikey: status.PUBLISHABLE_KEY,
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(args),
    });
    if (!res.ok) throw new Error(`${name} failed: ${res.status}`);
  };
  await rpc('complete_onboarding_v1', {
    p_name: 'Offline Tester',
    p_dob: '1990-05-01',
    p_timezone: 'Asia/Kolkata',
    p_locale: 'en',
    p_terms: 'development-2026-10-17',
    p_privacy: 'development-2026-10-17',
  });
  const steps = [
    ['units', { weightUnit: 'kg', lengthUnit: 'cm', timezone: 'Asia/Kolkata' }],
    ['experience', { experience: 'new' }],
    ['schedule', { trainingDays: 3, equipment: ['bodyweight'] }],
    ['goal', { goal: 'strength' }],
    ['body', {}],
  ];
  for (const [p_step, p_answers] of steps) await rpc('save_setup_step_v1', { p_step, p_answers });
  const step = sql(`select setup_step from profiles where id='${user.id}'`);
  if (step !== 'done') throw new Error(`setup_step is ${step}, expected done`);
}
process.stdout.write(`${user.id}\n`);
