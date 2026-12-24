import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import {
  hostedAccountPass,
  unavailableRegister,
} from '../../supabase/functions/_shared/account/jobs.ts';
import { accountRegister, s3Register } from '../../supabase/functions/_shared/account/register.ts';
import { registerStandIn } from './register-standin.mjs';

// QA-12: the hosted worker's tombstone register over the S3 API, against a local stand-in. The stack half is
// verify-erasure-register.mjs.

const ACTOR = '11111111-1111-4111-8111-111111111111';
const entry = (actorId = ACTOR) => ({
  actorId,
  erasedAt: '2026-12-24T00:00:00.000Z',
  jobId: '22222222-2222-4222-8222-222222222222',
});
const send = (url, init) => fetch(url, init);
const DAY = 86_400_000;
let store;
before(async () => (store = await registerStandIn()));
after(() => store.close());

const register = (now, days = 120) =>
  s3Register({ url: store.url, send, retentionDays: days, now: () => new Date(now) });
const refused = (promise, code) => assert.rejects(promise, (error) => error.code === code);

test('an entry is one locked object named by the actor, holding no personal field', async () => {
  const receipt = await register('2026-12-24T00:00:00Z').append(entry());
  assert.ok(receipt.length >= 1 && receipt.length <= 200);
  assert.deepEqual(store.entries(), [entry()]);
  assert.equal(store.object(`${ACTOR}.json`).until, Date.parse('2026-12-24T00:00:00Z') + 120 * DAY);
  const [asked] = store.requests;
  assert.equal(asked.path, `/register/${ACTOR}.json`);
  assert.equal(asked.headers['if-none-match'], '*');
  assert.equal(asked.headers['x-amz-object-lock-mode'], 'COMPLIANCE');
});

test('a repeat adds no second entry, keeps the first and lengthens its retention', async () => {
  const first = await register('2026-12-24T00:00:00Z').append(entry());
  const again = await register('2027-02-01T00:00:00Z').append({
    ...entry(),
    erasedAt: '2027-02-01T00:00:00.000Z',
  });
  assert.equal(again, first);
  assert.deepEqual(store.entries(), [entry()]);
  assert.equal(store.object(`${ACTOR}.json`).until, Date.parse('2027-02-01T00:00:00Z') + 120 * DAY);
});

test('an append the store does not confirm fails, whatever way it fails', async () => {
  const other = entry('33333333-3333-4333-8333-333333333333');
  for (const status of [400, 403, 409, 500, 503]) {
    store.failNext(status);
    await refused(register('2026-12-24T00:00:00Z').append(other), 'REGISTER_APPEND_FAILED');
  }
  // An entry that exists but whose retention cannot be lengthened is not confirmed either.
  store.failNext(412, 403);
  await refused(register('2026-12-24T00:00:00Z').append(other), 'REGISTER_APPEND_FAILED');
  const down = s3Register({
    url: store.url,
    send: async () => Promise.reject(new Error('socket')),
    retentionDays: 120,
  });
  await refused(down.append(other), 'REGISTER_APPEND_FAILED');
});

test('only an actor id names an object', async () => {
  const before = store.requests.length;
  for (const actorId of ['../other', 'a b', '', `${ACTOR}?retention`])
    await refused(
      register('2026-12-24T00:00:00Z').append(entry(actorId)),
      'REGISTER_ENTRY_INVALID',
    );
  assert.equal(store.requests.length, before);
});

const settings = {
  TOMBSTONE_S3_URL: 'https://store.invalid/register',
  TOMBSTONE_S3_REGION: 'ap-south-1',
  TOMBSTONE_S3_ACCESS_KEY_ID: 'writer',
  TOMBSTONE_S3_SECRET_ACCESS_KEY: 'writer-secret',
};
const from = (over) => (name) => ({ ...settings, ...over })[name];
const never = async () => assert.fail('nothing may be signed');

test('with no setting there is no register; with part of one, or an unsafe one, it says so', async () => {
  const none = accountRegister(() => undefined, never);
  assert.equal(none, unavailableRegister);
  for (const over of [
    { TOMBSTONE_S3_SECRET_ACCESS_KEY: undefined },
    { TOMBSTONE_S3_URL: 'http://store.invalid/register' },
    { TOMBSTONE_S3_URL: 'https://user:pw@store.invalid/register' },
    { TOMBSTONE_S3_URL: 'https://store.invalid/register?x=1' },
    { TOMBSTONE_S3_URL: 'not a url' },
    { TOMBSTONE_RETENTION_DAYS: '119' },
    { TOMBSTONE_RETENTION_DAYS: 'long' },
  ])
    await refused(accountRegister(from(over), never).append(entry()), 'REGISTER_MISCONFIGURED');
});

test('a full setting signs with that credential and writes to that bucket', async () => {
  const actor = '44444444-4444-4444-8444-444444444444';
  let credential;
  const configured = accountRegister(
    from({ TOMBSTONE_S3_URL: `${store.url}/`, TOMBSTONE_RETENTION_DAYS: '200' }),
    async (given) => {
      credential = given;
      return send;
    },
  );
  await configured.append(entry(actor));
  assert.deepEqual(credential, {
    accessKeyId: 'writer',
    secretAccessKey: 'writer-secret',
    region: 'ap-south-1',
  });
  assert.ok(store.object(`${actor}.json`).until > Date.now() + 199 * DAY);
});

const pass = async (given) => {
  const calls = [];
  const reported = [];
  const steps = [{ next: 'tombstone', actorId: ACTOR }];
  const call = async (path, { body }) => {
    const name = path.split('/').pop();
    calls.push({ name, body });
    const data =
      name === 'account_job_claim_v1'
        ? [{ id: 'j1', kind: 'account.erase', attempt: 1 }]
        : name === 'account_erasure_next_v1'
          ? steps[0]
          : { next: 'done' };
    return { ok: true, status: 200, data };
  };
  await hostedAccountPass(call, async (error) => reported.push(error.message), given);
  return { calls, reported };
};

test('the deployed pass confirms the append to the database, or records the failure and stops', async () => {
  const good = await pass(register('2027-03-01T00:00:00Z'));
  assert.deepEqual(
    good.calls.map((c) => c.name),
    ['account_job_claim_v1', 'account_erasure_next_v1', 'account_erasure_tombstoned_v1'],
  );
  assert.ok(good.calls[2].body.p_receipt);
  assert.deepEqual(good.reported, []);

  store.failNext(500);
  const bad = await pass(register('2027-03-01T00:00:00Z'));
  assert.deepEqual(
    bad.calls.map((c) => c.name),
    ['account_job_claim_v1', 'account_erasure_next_v1', 'account_erasure_failed_v1'],
  );
  assert.deepEqual(bad.reported, ['account job failed: REGISTER_APPEND_FAILED']);
});

test('a store that never answers fails the append rather than holding the worker', async () => {
  const keepAlive = setTimeout(() => {}, 2000);
  const hanging = s3Register({
    url: store.url,
    send: (_url, init) =>
      new Promise((_resolve, reject) =>
        init.signal?.addEventListener('abort', () => reject(init.signal.reason)),
      ),
    retentionDays: 120,
    timeoutMs: 20,
  });
  const outcome = await Promise.race([
    refused(hanging.append(entry()), 'REGISTER_APPEND_FAILED').then(() => 'refused'),
    new Promise((resolve) => setTimeout(() => resolve('still waiting'), 500)),
  ]);
  clearTimeout(keepAlive);
  assert.equal(outcome, 'refused');
});
