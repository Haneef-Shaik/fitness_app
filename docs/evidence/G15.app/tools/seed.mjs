import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { localDatabase, psqlFailure, REPO_ROOT } from '../../../../scripts/backend/local-stack.mjs';
import { SETUP_STEPS } from '../../../../scripts/journeys/seed.mjs';
import { APP_API_URL, APP_PROJECT_ID } from './replay.mjs';

// Synthetic members and their Pro states for G15.app's phone captures, on G15.app's disposable replay only.
//   node seed.mjs member <replay dir> <account file>           a new onboarded member (password only in the file)
//   node seed.mjs store <replay dir> <account file> <state>    what "the store" last said: pending|trial|active|grace|expired|revoked
//   node seed.mjs grant <replay dir> <account file>            an operator's one-day grant
//   node seed.mjs claim <replay dir> <account file> <token>    verifies a stand-in token for this member (store-v1)
//   node seed.mjs locale <replay dir> <account file> <en|hi>
//   node seed.mjs check <replay dir> <account file>            what the server holds

const [command, dir, file, value] = process.argv.slice(2);
if (!command || !dir || !file) throw new Error('usage: see the top of seed.mjs');
const db = localDatabase({ projectDir: resolve(dir), expectedApiUrl: APP_API_URL });
if (db.container !== `supabase_db_${APP_PROJECT_ID}`) throw new Error('Not the G15.app replay');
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
  const response = await fetch(`${APP_API_URL}${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { apikey: key, authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`${path}: ${response.status} ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}
const account = () => JSON.parse(readFileSync(file, 'utf8'));
const session = ({ email, password }) =>
  call('/auth/v1/token?grant_type=password', {
    key: status.ANON_KEY,
    body: { email, password },
  });

const DAY = 86_400_000;
const at = (days) => new Date(Date.now() + days * DAY).toISOString();
const STORE = {
  pending: { state: 'pending', trial: false, expiresAt: null, graceUntil: null, willRenew: false },
  trial: { state: 'active', trial: true, expiresAt: at(7), graceUntil: null, willRenew: true },
  active: { state: 'active', trial: false, expiresAt: at(30), graceUntil: null, willRenew: true },
  grace: { state: 'grace', trial: false, expiresAt: at(-1), graceUntil: at(3), willRenew: true },
  expired: {
    state: 'expired',
    trial: false,
    expiresAt: at(-1),
    graceUntil: null,
    willRenew: false,
  },
  revoked: {
    state: 'revoked',
    trial: false,
    expiresAt: at(20),
    graceUntil: null,
    willRenew: false,
  },
};

if (command === 'member') {
  const email = `g15-device-${Date.now()}@example.test`;
  const password = `Aa1!${randomBytes(12).toString('hex')}`;
  const user = await call('/auth/v1/admin/users', {
    body: { email, password, email_confirm: true },
  });
  const token = (await session({ email, password })).access_token;
  const key = status.ANON_KEY;
  const notices = await call(
    '/rest/v1/notice_versions?select=notice,version&order=published_at.desc',
    { key },
  );
  const version = (name) => notices.find((n) => n.notice === name).version;
  await call('/rest/v1/rpc/complete_onboarding_v1', {
    key,
    token,
    body: {
      p_name: 'Pro Tester',
      p_dob: '1990-05-01',
      p_timezone: 'Asia/Kolkata',
      p_locale: 'en',
      p_terms: version('terms'),
      p_privacy: version('privacy'),
    },
  });
  for (const [step, answers] of SETUP_STEPS)
    await call('/rest/v1/rpc/save_setup_step_v1', {
      key,
      token,
      body: { p_step: step, p_answers: answers },
    });
  writeFileSync(file, JSON.stringify({ id: user.id, email, password }), { mode: 0o600 });
  process.stdout.write(`seeded ${user.id}\n`);
} else if (command === 'store') {
  const fields = STORE[value];
  if (!fields) throw new Error(`unknown state ${value}`);
  const { id } = account();
  await call('/rest/v1/rpc/store_apply_v1', {
    body: {
      p_purchase: {
        provider: 'standin',
        purchaseId: `seeded-${id}`,
        accountId: id,
        asOf: new Date().toISOString(),
        ...fields,
      },
    },
  });
  process.stdout.write(`${value}\n`);
} else if (command === 'grant') {
  await call('/rest/v1/rpc/pro_grant_v1', {
    body: {
      p_user: account().id,
      p_expires_at: at(1),
      p_reason: 'synthetic member of a device run',
      p_operator: 'g15-device-seed',
    },
  });
  process.stdout.write('granted\n');
} else if (command === 'claim') {
  const token = (await session(account())).access_token;
  const out = await call('/functions/v1/store-v1/verify', {
    key: status.ANON_KEY,
    token,
    body: { provider: 'standin', token: value },
  });
  process.stdout.write(`${out.outcome}\n`);
} else if (command === 'locale') {
  if (!['en', 'hi'].includes(value)) throw new Error('en or hi');
  sql(`update public.profiles set locale='${value}' where id='${account().id}'`);
  process.stdout.write(`${value}\n`);
} else if (command === 'check') {
  const { id } = account();
  process.stdout.write(
    `${sql(`select json_build_object(
     'entitlement',private.pro_entitlement('${id}'),
     'paywallOpened',(select count(*) from private.analytics_events e join private.analytics_subjects s on s.subject_id=e.subject_id where s.user_id='${id}' and e.event='paywall_opened'),
     'purchases',(select json_agg(json_build_object('state',state,'purchase',left(purchase_id,18))) from private.store_purchases where owner_id='${id}'))`)}\n`,
  );
} else throw new Error(`unknown command ${command}`);
