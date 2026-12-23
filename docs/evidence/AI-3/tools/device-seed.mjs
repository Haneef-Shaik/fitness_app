import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { localDatabase, psqlFailure, REPO_ROOT } from '../../../../scripts/backend/local-stack.mjs';
import { AI3_API_URL, AI3_PROJECT_ID } from '../../../../scripts/backend/replay-ai3.mjs';
import { SETUP_STEPS } from '../../../../scripts/journeys/seed.mjs';

// The synthetic member for AI-3's on-device run, on the disposable AI-3 replay only.
//   node device-seed.mjs seed <replay dir> <account file>   a new onboarded member, not yet entitled; vault wake secrets
//   node device-seed.mjs grant <replay dir> <user id>       grants the member Pro for a day (pro_grant_v1, G15.api)
//   node device-seed.mjs check <replay dir> <user id>       what the server holds for the member
// The password is random, written only to <account file> (keep it outside the repository) and never printed.

const [command, dir, target] = process.argv.slice(2);
if (!command || !dir || !target)
  throw new Error('usage: seed|grant|check <replay dir> <file|user id>');
const db = localDatabase({ projectDir: resolve(dir), expectedApiUrl: AI3_API_URL });
if (db.container !== `supabase_db_${AI3_PROJECT_ID}`) throw new Error('Not the AI-3 replay');
const status = JSON.parse(
  spawnSync('pnpm', ['exec', 'supabase', 'status', '-o', 'json', '--workdir', resolve(dir)], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
  }).stdout,
);
const sql = (query) => {
  const out = db.psql(['-q', '-t', '-A', '-c', query]);
  if (out.status !== 0) throw new Error(psqlFailure(out));
  return out.stdout.trim();
};
async function call(path, { key = status.SERVICE_ROLE_KEY, token = key, body } = {}) {
  const response = await fetch(`${AI3_API_URL}${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { apikey: key, authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`${path}: ${response.status} ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}

if (command === 'seed') {
  const email = `ai3-device-${Date.now()}@example.test`;
  const password = `Aa1!${randomBytes(12).toString('hex')}`;
  const user = await call('/auth/v1/admin/users', {
    body: { email, password, email_confirm: true },
  });
  const anon = status.ANON_KEY;
  const session = await call('/auth/v1/token?grant_type=password', {
    key: anon,
    body: { email, password },
  });
  const notices = await call(
    '/rest/v1/notice_versions?select=notice,version&order=published_at.desc',
    {
      key: anon,
    },
  );
  const version = (name) => notices.find((n) => n.notice === name).version;
  await call('/rest/v1/rpc/complete_onboarding_v1', {
    key: anon,
    token: session.access_token,
    body: {
      p_name: 'AI3 Device',
      p_dob: '1990-05-01',
      p_timezone: 'Asia/Kolkata',
      p_locale: 'en',
      p_terms: version('terms'),
      p_privacy: version('privacy'),
    },
  });
  for (const [step, answers] of SETUP_STEPS)
    await call('/rest/v1/rpc/save_setup_step_v1', {
      key: anon,
      token: session.access_token,
      body: { p_step: step, p_answers: answers },
    });
  await call('/rest/v1/rpc/ai_spend_cap_set_v1', {
    body: { p_daily_micros: 1_000_000_000, p_monthly_micros: 1_000_000_000 },
  });
  sql(`delete from vault.secrets where name in ('ai_worker_url','ai_worker_key');
    select vault.create_secret('http://kong:8000/functions/v1/worker-v1','ai_worker_url');
    select vault.create_secret('${status.SERVICE_ROLE_KEY}','ai_worker_key')`);
  writeFileSync(target, JSON.stringify({ id: user.id, email, password }), { mode: 0o600 });
  process.stdout.write(`seeded ${user.id}\n`);
} else if (command === 'grant') {
  if (!/^[0-9a-f-]{36}$/.test(target)) throw new Error('not a user id');
  // G15.api replaced the test-account list: an expiring operator grant entitles the synthetic member.
  await call('/rest/v1/rpc/pro_grant_v1', {
    body: {
      p_user: target,
      p_expires_at: new Date(Date.now() + 86_400_000).toISOString(),
      p_reason: 'synthetic member of a device run',
      p_operator: 'device-seed',
    },
  });
  process.stdout.write('granted\n');
} else if (command === 'check') {
  if (!/^[0-9a-f-]{36}$/.test(target)) throw new Error('not a user id');
  process.stdout.write(
    `${sql(`select json_build_object(
     'analyses',(select json_agg(json_build_object('kind',kind,'status',status,'failure',failure_code,'deleted',deleted_at is not null) order by accepted_at) from private.ai_analyses where owner_id='${target}'),
     'confirmations',(select count(*) from private.ai_confirmations where owner_id='${target}'),
     'mealItems',(select json_agg(json_build_object('label',label,'source',source,'estimate',estimate,'kcal',kcal) order by id) from public.meal_items where owner_id='${target}' and deleted_at is null),
     'photoAssets',(select json_agg(status) from public.assets where owner_id='${target}' and purpose='food_photo'),
     'consent',(select json_agg(decision order by recorded_at) from public.consent_events where owner_id='${target}' and purpose='ai_processing'))`)}\n`,
  );
} else throw new Error(`unknown command ${command}`);
