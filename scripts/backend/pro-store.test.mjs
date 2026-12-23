import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { verifiedPurchaseSchema } from '../../packages/domain/src/pro.ts';
import { storeAdapterFromEnv } from '../../supabase/functions/_shared/store/adapter.ts';
import {
  handleStore,
  MAX_BODY_BYTES,
  memberFromAuth,
} from '../../supabase/functions/_shared/store/handler.ts';
import { REPO_ROOT } from './local-stack.mjs';
import { standInStore } from './store-stand-in.mjs';

// G15.api: store-v1 with every outside port faked (the database and the member's session). verify-pro.mjs proves the same
// paths on a real database with the same stand-in store verifier.

const UID = '11111111-2222-4333-8444-555555555555';

function ports({ outcome = 'applied', member = UID, fails = false } = {}) {
  const store = standInStore();
  const calls = [];
  const reports = [];
  return {
    store,
    calls,
    reports,
    ports: {
      adapter: store.adapter,
      rpc: async (name, args) => {
        calls.push([name, args]);
        if (fails) throw new Error(`${name} failed with HTTP 500 for ${args.p_user}`);
        return { outcome, status: args.p_user ? { marker: 'status' } : null };
      },
      memberId: async (authorization) => (authorization === 'Bearer good' ? member : null),
      report: async (error) => reports.push(error.message),
    },
  };
}
const post = (path, { body = '', headers = {}, method = 'POST' } = {}) =>
  new Request(`http://local/store-v1/${path}`, {
    method,
    headers,
    ...(method === 'GET' ? {} : { body }),
  });
const verifyBody = (token, extra = {}) => JSON.stringify({ provider: 'standin', token, ...extra });
const asMember = (path, body) => post(path, { body, headers: { authorization: 'Bearer good' } });
const run = async (request, p) => {
  const response = await handleStore(request, p);
  return [response.status, await response.json()];
};

test('no store provider is chosen: every route says so and nothing is asked or recorded', async () => {
  assert.equal(
    storeAdapterFromEnv(() => undefined),
    null,
  );
  assert.equal(
    storeAdapterFromEnv(() => 'test'),
    null,
    'no setting turns a stand-in on',
  );
  const { ports: p, calls } = ports();
  for (const path of ['webhook', 'verify']) {
    const [status, body] = await run(asMember(path, verifyBody('t')), { ...p, adapter: null });
    assert.deepEqual([status, body.code], [503, 'STORE_NOT_CONFIGURED']);
  }
  assert.deepEqual(calls, []);
});

test('no deployed function can load the stand-in', () => {
  for (const file of [
    'supabase/functions/_shared/store/adapter.ts',
    'supabase/functions/_shared/store/handler.ts',
    'supabase/functions/store-v1/index.ts',
  ]) {
    const source = readFileSync(join(REPO_ROOT, file), 'utf8');
    assert.doesNotMatch(source, /stand-?in|scripts\/backend/i, file);
  }
});

test('the stand-in answers in the shape of the contract', () => {
  const store = standInStore();
  verifiedPurchaseSchema.parse(store.set('t', { accountId: UID }));
});

test('a signed notification is read from the store, not from its own text, and applied once read', async () => {
  const { ports: p, store, calls } = ports();
  store.set('t', { accountId: UID });
  const current = store.set('t', { state: 'revoked' });
  const signed = store.notification('t', 'event-1');
  const [status, body] = await run(post('webhook', signed), p);
  assert.deepEqual([status, body], [200, { outcome: 'applied' }]);
  assert.deepEqual(calls, [
    ['store_apply_v1', { p_purchase: current, p_event_id: 'event-1', p_user: null }],
  ]);
});

test('an unsigned or altered notification is refused before anything is read', async () => {
  const { ports: p, store, calls } = ports();
  store.set('t', {});
  const signed = store.notification('t');
  for (const request of [
    post('webhook', { body: signed.body }),
    post('webhook', { ...signed, body: signed.body.replace('"t"', '"u"') }),
    post('webhook', { ...signed, headers: { 'x-standin-signature': 'zz' } }),
  ]) {
    const [status, body] = await run(request, p);
    assert.deepEqual([status, body.code], [401, 'SIGNATURE']);
  }
  assert.deepEqual(calls, []);
});

test('a purchase the store does not know is acknowledged and writes nothing', async () => {
  const { ports: p, store, calls } = ports();
  const [status, body] = await run(post('webhook', store.notification('nothing')), p);
  assert.deepEqual([status, body], [200, { outcome: 'unknown_purchase' }]);
  const [missing, why] = await run(asMember('verify', verifyBody('nothing')), p);
  assert.deepEqual([missing, why.code], [404, 'PURCHASE_NOT_FOUND']);
  assert.deepEqual(calls, []);
});

test('an unreachable store or a failed write answers so that it is tried again, without detail', async () => {
  const down = ports();
  down.store.set('t', {});
  down.store.outage(true);
  for (const request of [
    post('webhook', down.store.notification('t')),
    asMember('verify', verifyBody('t')),
  ]) {
    const [status, body] = await run(request, down.ports);
    assert.deepEqual([status, body.code], [503, 'STORE_UNAVAILABLE']);
  }
  assert.deepEqual(down.calls, []);

  const broken = ports({ fails: true });
  broken.store.set('t', {});
  const [status, body] = await run(asMember('verify', verifyBody('t')), broken.ports);
  assert.deepEqual([status, body.code], [500, 'NOT_RECORDED']);
  assert.ok(!JSON.stringify(body).includes(UID) && !broken.reports.join().includes(UID));
  assert.equal(broken.reports.length, 1);
});

test('verify takes the account from the session alone', async () => {
  const { ports: p, store, calls } = ports();
  const purchase = store.set('t', {});
  const [status, body] = await run(asMember('verify', verifyBody('t')), p);
  assert.deepEqual([status, body], [200, { outcome: 'applied', status: { marker: 'status' } }]);
  assert.deepEqual(calls, [['store_apply_v1', { p_purchase: purchase, p_user: UID }]]);

  for (const request of [
    post('verify', { body: verifyBody('t') }),
    post('verify', { body: verifyBody('t'), headers: { authorization: 'Bearer forged' } }),
  ])
    assert.equal((await run(request, p))[0], 401);
  for (const bad of [
    verifyBody('t', { userId: UID }),
    verifyBody(''),
    verifyBody('x'.repeat(8193)),
    JSON.stringify({ provider: 'other', token: 't' }),
    JSON.stringify(['t']),
    'not json',
  ])
    assert.equal((await run(asMember('verify', bad), p))[0], 400, bad.slice(0, 40));
  assert.equal(calls.length, 1);
});

test('the database answer decides: already recorded, taken by another account, or no account', async () => {
  for (const [outcome, expected] of [
    ['unchanged', [200, 'unchanged']],
    ['conflict', [409, 'PURCHASE_IN_USE']],
    ['account_unavailable', [403, 'ACCOUNT_UNAVAILABLE']],
  ]) {
    const { ports: p, store } = ports({ outcome });
    store.set('t', {});
    const [status, body] = await run(asMember('verify', verifyBody('t')), p);
    assert.deepEqual([status, body.outcome ?? body.code], expected);
  }
});

test('other methods, other paths and oversized bodies are refused', async () => {
  const { ports: p, calls } = ports();
  assert.equal((await run(post('verify', { method: 'GET' }), p))[0], 405);
  assert.equal((await run(asMember('grant', verifyBody('t')), p))[0], 404);
  const huge = 'x'.repeat(MAX_BODY_BYTES + 1);
  assert.equal((await run(post('webhook', { body: huge }), p))[0], 413);
  assert.equal((await run(asMember('verify', huge), p))[0], 413);
  assert.deepEqual(calls, []);
});

test('the session is checked with Auth; anything but a signed-in user is nobody', async () => {
  const env = (name) => ({ SUPABASE_URL: 'http://kong:8000', SUPABASE_ANON_KEY: 'anon' })[name];
  const seen = [];
  const answering = (status, body) =>
    memberFromAuth(env, async (url, init) => {
      seen.push([url, init.headers]);
      return new Response(JSON.stringify(body), { status });
    });
  assert.equal(await answering(200, { id: UID })('Bearer token'), UID);
  assert.deepEqual(seen, [
    ['http://kong:8000/auth/v1/user', { apikey: 'anon', authorization: 'Bearer token' }],
  ]);
  assert.equal(await answering(401, { id: UID })('Bearer token'), null);
  assert.equal(await answering(200, {})('Bearer token'), null);
  assert.equal(await answering(200, { id: 'not-an-id' })('Bearer token'), null);
  assert.equal(await answering(200, { id: UID })(null), null);
});
