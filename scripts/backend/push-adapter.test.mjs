import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildPushMessage,
  PUSH_COPY,
  PushPayloadError,
} from '../../supabase/functions/_shared/push/payload.ts';
import { expoTransport, pushTransportFromEnv } from '../../supabase/functions/_shared/push/expo.ts';
import { dispatchPush } from '../../supabase/functions/_shared/push/dispatch.ts';
import { handlePushDispatch, serviceRpc } from '../../supabase/functions/_shared/push/handler.ts';
import { captureTransport, leaks } from './push-test-transport.mjs';

// The server's push adapter (PL-6; PRD 19.3, 22.1), run under Node with every outside port faked: no request leaves this process.
// scripts/backend/verify-push.mjs proves the same adapter against the real database RPCs and the deployed function.

const SEND = 'https://exp.host/--/api/v2/push/send';
const RECEIPTS = 'https://exp.host/--/api/v2/push/getReceipts';
const token = (n) => `ExponentPushToken[test-device-${String(n).padStart(6, '0')}]`;
const EXPORT = 'account/export/11111111-2222-4333-8444-555555555555';
const claim = (n, extra = {}) => ({
  deliveryId: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
  claimId: `00000000-0000-4000-9000-${String(n).padStart(12, '0')}`,
  token: token(n),
  copyKey: 'push.generic',
  destination: EXPORT,
  ...extra,
});
const CANARIES = ['Zebulon Quackenbush', 'paneer-canary-bhurji', '87.35', 'private-note-canary'];

/** A fetch that records each request and answers from `reply(url, body)`. */
function fakeFetch(reply) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url, init, body });
    const out = await reply(url, body);
    if (out instanceof Error) throw out;
    return new Response(typeof out.body === 'string' ? out.body : JSON.stringify(out.body), {
      status: out.status ?? 200,
    });
  };
  return { fetchImpl, calls };
}

test('a message is the generic copy, the device token and the destination, and nothing else', () => {
  assert.deepEqual(buildPushMessage(claim(1)), {
    to: token(1),
    title: PUSH_COPY['push.generic'].title,
    body: PUSH_COPY['push.generic'].body,
    data: { destination: EXPORT },
    // The provider drops it after a day, as the queue does.
    ttl: 86400,
    // The app's own channel, which it makes before it registers; high, so a sleeping phone gets it at once.
    channelId: 'fitlog-messages',
    priority: 'high',
  });
  assert.equal(PUSH_COPY['push.generic'].title, 'FitLog');
  assert.match(PUSH_COPY['push.generic'].body, /^You have a new notification\./);
});

test('a food analysis notice (AI-3) is pushed to its analysis', () => {
  const destination = 'food/analysis/00000000-0000-4000-8000-000000000001';
  assert.deepEqual(buildPushMessage(claim(1, { destination })).data, { destination });
  assert.throws(() => buildPushMessage(claim(1, { destination: 'food/analysis/egg' })), {
    code: 'DESTINATION_REFUSED',
  });
});

test('a message from FitLog is pushed with its own title and text and opens the inbox', () => {
  const written = {
    title: 'Gym closed on Monday',
    body: 'We open again on Tuesday.\nSee you then.',
  };
  const push = claim(1, {
    copyKey: 'push.message',
    destination: 'notifications',
    message: { ...written, note: CANARIES[3] },
  });
  assert.deepEqual(buildPushMessage(push), {
    to: token(1),
    ...written,
    data: { destination: 'notifications' },
    ttl: 86400,
    channelId: 'fitlog-messages',
    priority: 'high',
  });
  // Any other notice keeps the generic words, whatever its claim carries.
  assert.equal(
    buildPushMessage(claim(1, { message: written })).title,
    PUSH_COPY['push.generic'].title,
  );
  for (const message of [
    undefined,
    null,
    {},
    { title: 'Only a title' },
    { title: '', body: 'x' },
    { title: 'x', body: 7 },
    { title: 'x'.repeat(81), body: 'x' },
    { title: 'x', body: 'x'.repeat(501) },
  ])
    assert.throws(
      () => buildPushMessage({ ...push, message }),
      { code: 'COPY_REFUSED' },
      JSON.stringify(message)?.slice(0, 60),
    );
  // Counted in characters, as the database counts them.
  assert.equal(
    buildPushMessage({ ...push, message: { title: '💪'.repeat(80), body: 'x' } }).title.length,
    160,
  );
});

test('nothing else the claim carries reaches the message: no name, meal text, body value or note', () => {
  const loaded = claim(1, {
    name: CANARIES[0],
    params: { meal: CANARIES[1], weightKg: 87.35, note: CANARIES[3] },
    title: CANARIES[0],
    body: CANARIES[1],
  });
  // Positive control: the scanner does find every canary where it is.
  assert.deepEqual(leaks(loaded, CANARIES), CANARIES);
  assert.deepEqual(leaks(buildPushMessage(loaded), CANARIES), []);
});

test('a destination outside the two inbox screens, an unknown copy key or a malformed token is refused without echoing it', () => {
  const refusals = [
    [{ destination: `account/export/${CANARIES[0]}` }, 'DESTINATION_REFUSED'],
    [{ destination: 'https://evil.example/x' }, 'DESTINATION_REFUSED'],
    [{ destination: 'account/exports/87.35' }, 'DESTINATION_REFUSED'],
    [{ destination: undefined }, 'DESTINATION_REFUSED'],
    [{ copyKey: CANARIES[1] }, 'COPY_REFUSED'],
    [{ copyKey: 'constructor' }, 'COPY_REFUSED'],
    [{ token: CANARIES[3] }, 'TOKEN_REFUSED'],
  ];
  for (const [change, code] of refusals)
    assert.throws(
      () => buildPushMessage(claim(1, change)),
      (error) => {
        assert.ok(error instanceof PushPayloadError, `${code}: ${error}`);
        assert.equal(error.code, code);
        assert.deepEqual(leaks(String(error.message), CANARIES), []);
        return true;
      },
      JSON.stringify(change),
    );
  assert.equal(
    buildPushMessage(claim(1, { destination: 'account/exports' })).data.destination,
    'account/exports',
  );
});

test('send posts the messages to the Expo push API with the access token and reads each ticket', async () => {
  const codes = [
    undefined,
    'DeviceNotRegistered',
    'MessageRateExceeded',
    'MessageTooBig',
    'InvalidCredentials',
    'SomethingNewFromExpo',
  ];
  const { fetchImpl, calls } = fakeFetch(() => ({
    body: {
      data: codes.map((error, i) =>
        error
          ? { status: 'error', message: `"${token(i)}" failed`, details: { error } }
          : { status: 'ok', id: 'ticket-1' },
      ),
    },
  }));
  const messages = codes.map((_, i) => buildPushMessage(claim(i)));
  const out = await expoTransport({ accessToken: 'test-access', fetchImpl }).send(messages);
  assert.deepEqual(out, [
    { kind: 'ticket', ticketId: 'ticket-1' },
    { kind: 'device_gone' },
    { kind: 'retry', code: 'MESSAGE_RATE_EXCEEDED' },
    { kind: 'rejected', code: 'MESSAGE_TOO_BIG' },
    { kind: 'retry', code: 'INVALID_CREDENTIALS' },
    { kind: 'rejected', code: 'SOMETHING_NEW_FROM_EXPO' },
  ]);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, SEND);
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.headers.authorization, 'Bearer test-access');
  assert.ok(calls[0].init.signal, 'the request has a deadline');
  assert.deepEqual(calls[0].body, messages);
  assert.deepEqual(leaks(out, [token(1), token(2)]), [], 'no result carries a token');
});

test('a failed request is retried for every message and never removes a device', async () => {
  const messages = [1, 2].map((n) => buildPushMessage(claim(n)));
  const failures = [
    [{ status: 429, body: { errors: [{ code: 'TOO_MANY_REQUESTS' }] } }, 'HTTP_429'],
    [{ status: 503, body: 'upstream' }, 'HTTP_503'],
    [{ status: 401, body: { errors: [{ code: 'UNAUTHORIZED' }] } }, 'HTTP_401'],
    [new Error(`connect failed for ${token(1)}`), 'NETWORK'],
    [{ body: 'not json' }, 'BAD_RESPONSE'],
    [{ body: { errors: [{ code: 'PUSH_TOO_MANY_EXPERIENCE_IDS' }] } }, 'BAD_RESPONSE'],
    [{ body: { data: [{ status: 'ok', id: 'only-one' }] } }, 'BAD_RESPONSE'],
    [{ body: { data: null } }, 'BAD_RESPONSE'],
  ];
  for (const [reply, code] of failures) {
    const { fetchImpl } = fakeFetch(() => reply);
    const out = await expoTransport({ accessToken: 't', fetchImpl }).send(messages);
    assert.deepEqual(
      out,
      [
        { kind: 'retry', code },
        { kind: 'retry', code },
      ],
      code,
    );
  }
});

test('one bad token cannot fail the others: a batch refused as a whole is sent again one by one', async () => {
  const messages = [1, 2, 3].map((n) => buildPushMessage(claim(n)));
  const { fetchImpl, calls } = fakeFetch((_url, body) =>
    body.some((m) => m.to === token(2))
      ? { status: 400, body: { errors: [{ code: 'PUSH_TOO_MANY_EXPERIENCE_IDS' }] } }
      : { body: { data: body.map(() => ({ status: 'ok', id: 'T' })) } },
  );
  const out = await expoTransport({ accessToken: 't', fetchImpl }).send(messages);
  assert.deepEqual(out, [
    { kind: 'ticket', ticketId: 'T' },
    { kind: 'retry', code: 'HTTP_400' },
    { kind: 'ticket', ticketId: 'T' },
  ]);
  assert.deepEqual(
    calls.map((c) => c.body.length),
    [3, 1, 1, 1],
  );
});

test('send splits more than 100 messages into requests of 100 and keeps their order', async () => {
  const { fetchImpl, calls } = fakeFetch((_url, body) => ({
    body: { data: body.map((m) => ({ status: 'ok', id: `t:${m.to}` })) },
  }));
  const messages = Array.from({ length: 205 }, (_, i) => buildPushMessage(claim(i)));
  const out = await expoTransport({ accessToken: 't', fetchImpl }).send(messages);
  assert.deepEqual(
    calls.map((c) => c.body.length),
    [100, 100, 5],
  );
  assert.deepEqual(
    out.map((r) => r.ticketId),
    messages.map((m) => `t:${m.to}`),
  );
});

test('receipts report delivery and dead devices; a missing receipt or a failed request leaves the ticket waiting', async () => {
  const { fetchImpl, calls } = fakeFetch(() => ({
    body: {
      data: {
        a: { status: 'ok' },
        b: { status: 'error', details: { error: 'DeviceNotRegistered' } },
        c: { status: 'error', details: { error: 'MessageRateExceeded' } },
        d: { status: 'error', details: { error: 'MismatchSenderId' } },
        stranger: { status: 'ok' },
      },
    },
  }));
  const transport = expoTransport({ accessToken: 't', fetchImpl });
  const out = await transport.receipts(['a', 'b', 'c', 'd', 'e']);
  assert.deepEqual(Object.fromEntries(out), {
    a: { kind: 'delivered' },
    b: { kind: 'device_gone' },
    c: { kind: 'retry', code: 'MESSAGE_RATE_EXCEEDED' },
    d: { kind: 'rejected', code: 'MISMATCH_SENDER_ID' },
  });
  assert.equal(calls[0].url, RECEIPTS);
  assert.deepEqual(calls[0].body, { ids: ['a', 'b', 'c', 'd', 'e'] });
  for (const reply of [{ status: 500, body: 'x' }, new Error('down'), { body: 'not json' }]) {
    const failing = expoTransport({
      accessToken: 't',
      fetchImpl: fakeFetch(() => reply).fetchImpl,
    });
    assert.equal((await failing.receipts(['a'])).size, 0);
  }
});

test('without its environment variables there is no real transport: it fails closed and names what is missing', () => {
  const { fetchImpl, calls } = fakeFetch(() => ({ body: {} }));
  const from = (vars) => pushTransportFromEnv((name) => vars[name], fetchImpl);
  const none = from({});
  assert.deepEqual(
    [none.ok, none.missing],
    [false, ['PUSH_TRANSPORT=expo', 'EXPO_PUSH_ACCESS_TOKEN']],
  );
  assert.deepEqual(from({ PUSH_TRANSPORT: 'expo' }).missing, ['EXPO_PUSH_ACCESS_TOKEN']);
  assert.deepEqual(from({ EXPO_PUSH_ACCESS_TOKEN: 'x' }).missing, ['PUSH_TRANSPORT=expo']);
  // The test transport can be injected by a test and never chosen by a deployment's environment.
  assert.equal(from({ PUSH_TRANSPORT: 'test', EXPO_PUSH_ACCESS_TOKEN: 'x' }).ok, false);
  assert.equal(from({ PUSH_TRANSPORT: 'capture', EXPO_PUSH_ACCESS_TOKEN: 'x' }).ok, false);
  const real = from({ PUSH_TRANSPORT: 'expo', EXPO_PUSH_ACCESS_TOKEN: 'x' });
  assert.equal(real.ok, true);
  assert.equal(typeof real.transport.send, 'function');
  assert.equal(calls.length, 0, 'choosing a transport sends nothing');
});

/** The database RPCs, faked: what was called, and what each claim hands out. */
function fakeRpc({ messages = [], receipts = [], fail = () => false } = {}) {
  const calls = [];
  const rpc = async (name, args) => {
    calls.push({ name, args });
    if (fail(name, args)) throw new Error(`rpc failed for ${token(1)}`);
    if (name === 'push_claim_v1') return { messages };
    if (name === 'push_receipts_claim_v1') return { receipts };
    return { applied: true };
  };
  const reports = () =>
    calls
      .filter((c) => c.name === 'push_report_v1')
      .map((c) => [c.args.p_delivery, c.args.p_claim, c.args.p_outcome]);
  return { rpc, calls, reports };
}
const reported = (c, outcome) => [c.deliveryId, c.claimId, outcome];

test('a dispatch claims, sends to the test transport and reports every answer with its claim', async () => {
  const [a, b, c] = [claim(1), claim(2), claim(3)];
  const db = fakeRpc({ messages: [a, b, c] });
  const transport = captureTransport({
    [a.token]: { kind: 'ticket', ticketId: 'T1' },
    [b.token]: { kind: 'device_gone' },
    [c.token]: { kind: 'retry', code: 'HTTP_503' },
  });
  const summary = await dispatchPush({ rpc: db.rpc, transport });
  assert.deepEqual(
    transport.sent.map((m) => m.to),
    [a.token, b.token, c.token],
  );
  assert.deepEqual(transport.sent[0], buildPushMessage(a));
  assert.deepEqual(db.reports(), [
    reported(a, { outcome: 'ticket', ticketId: 'T1' }),
    reported(b, { outcome: 'device_gone' }),
    reported(c, { outcome: 'retry', code: 'HTTP_503' }),
  ]);
  assert.deepEqual(summary, {
    claimed: 3,
    ticketed: 1,
    delivered: 0,
    removed: 1,
    retried: 1,
    rejected: 0,
    unreported: 0,
    codes: ['HTTP_503'],
  });
});

test('a report the database did not apply is not counted', async () => {
  const rpc = async (name) =>
    name === 'push_claim_v1'
      ? { messages: [claim(1)] }
      : name === 'push_receipts_claim_v1'
        ? { receipts: [] }
        : { applied: false };
  const summary = await dispatchPush({ rpc, transport: captureTransport() });
  assert.deepEqual([summary.claimed, summary.ticketed], [1, 0]);
});

test('a transport that throws retries the batch, a refused payload is never sent, and one failed report does not stop the rest', async () => {
  const [a, b] = [claim(1), claim(2, { destination: CANARIES[0] })];
  const broken = {
    async send() {
      throw new Error('boom');
    },
    async receipts() {
      return new Map();
    },
  };
  const db = fakeRpc({ messages: [a, b] });
  await dispatchPush({ rpc: db.rpc, transport: broken });
  assert.deepEqual(db.reports(), [
    reported(b, { outcome: 'rejected', code: 'PAYLOAD_REFUSED' }),
    reported(a, { outcome: 'retry', code: 'TRANSPORT' }),
  ]);
  const flaky = fakeRpc({
    messages: [claim(1), claim(3)],
    fail: (name, args) => name === 'push_report_v1' && args.p_delivery === claim(1).deliveryId,
  });
  const summary = await dispatchPush({ rpc: flaky.rpc, transport: captureTransport() });
  assert.equal(flaky.reports().length, 2);
  assert.deepEqual([summary.ticketed, summary.unreported], [1, 1]);
});

test('a dispatch then checks the receipts that are due and removes a dead device found there', async () => {
  const due = [1, 2, 3].map((n) => ({
    deliveryId: claim(n).deliveryId,
    claimId: claim(n).claimId,
    ticketId: `T${n}`,
  }));
  const db = fakeRpc({ receipts: due });
  const transport = captureTransport(
    {},
    { T1: { kind: 'delivered' }, T2: { kind: 'device_gone' } },
  );
  const summary = await dispatchPush({ rpc: db.rpc, transport });
  assert.deepEqual(transport.asked, ['T1', 'T2', 'T3']);
  assert.equal(transport.sent.length, 0);
  assert.deepEqual(db.reports(), [
    reported(claim(1), { outcome: 'delivered' }),
    reported(claim(2), { outcome: 'device_gone' }),
  ]);
  assert.deepEqual([summary.delivered, summary.removed], [1, 1]);
});

const jwt = (role) => `Bearer x.${Buffer.from(JSON.stringify({ role })).toString('base64url')}.y`;
const post = (role = 'service_role', method = 'POST') =>
  new Request('http://local/functions/v1/push-dispatch-v1', {
    method,
    headers: role ? { authorization: jwt(role) } : {},
  });
const env = (vars) => (name) => vars[name];
const CONFIGURED = { PUSH_TRANSPORT: 'expo', EXPO_PUSH_ACCESS_TOKEN: 'test-access' };

test('the function claims nothing while push is not configured, and says so', async () => {
  const db = fakeRpc({ messages: [claim(1)] });
  const { fetchImpl, calls } = fakeFetch(() => ({ body: {} }));
  const out = await handlePushDispatch(post(), { env: env({}), fetchImpl, rpc: db.rpc });
  assert.equal(out.status, 503);
  const body = await out.json();
  assert.equal(body.code, 'PUSH_NOT_CONFIGURED');
  assert.match(body.message, /PUSH_TRANSPORT=expo.*EXPO_PUSH_ACCESS_TOKEN/);
  assert.match(body.message, /nothing was claimed/i);
  assert.deepEqual([db.calls.length, calls.length], [0, 0]);
});

test('only a service-role POST dispatches', async () => {
  const db = fakeRpc();
  const deps = { env: env(CONFIGURED), fetchImpl: fakeFetch(() => ({ body: {} })).fetchImpl };
  for (const role of ['authenticated', 'anon', null])
    assert.equal(
      (await handlePushDispatch(post(role), { ...deps, rpc: db.rpc })).status,
      401,
      String(role),
    );
  assert.equal(
    (await handlePushDispatch(post('service_role', 'GET'), { ...deps, rpc: db.rpc })).status,
    405,
  );
  assert.equal(db.calls.length, 0);
});

test('a configured function runs one dispatch through the real transport, and a database failure answers without details', async () => {
  const message = claim(1);
  const db = fakeRpc({ messages: [message] });
  const { fetchImpl, calls } = fakeFetch(() => ({ body: { data: [{ status: 'ok', id: 'T1' }] } }));
  const ok = await handlePushDispatch(post(), { env: env(CONFIGURED), fetchImpl, rpc: db.rpc });
  assert.equal(ok.status, 200);
  assert.equal((await ok.json()).ticketed, 1);
  assert.equal(calls.length, 1);
  const reports = [];
  const down = fakeRpc({ fail: () => true });
  const out = await handlePushDispatch(post(), {
    env: env(CONFIGURED),
    fetchImpl,
    rpc: down.rpc,
    report: async (error) => reports.push(error),
  });
  assert.equal(out.status, 500);
  assert.deepEqual(await out.json(), {
    code: 'DISPATCH_FAILED',
    message: 'The push dispatch could not run; queued pushes stay queued',
  });
  assert.equal(reports.length, 1);
  assert.doesNotMatch(String(reports[0].message), /ExponentPushToken/);
});

test('the function reports a dispatch the provider accepted nothing from, and a result it could not record', async () => {
  const reports = [];
  const report = async (error) => reports.push(error.message);
  const deps = (db, reply) => ({
    env: env(CONFIGURED),
    fetchImpl: fakeFetch(() => reply).fetchImpl,
    rpc: db.rpc,
    report,
  });
  const refused = { status: 401, body: {} };
  await handlePushDispatch(post(), deps(fakeRpc({ messages: [claim(1)] }), refused));
  assert.deepEqual(reports, ['push dispatch: the provider accepted nothing (HTTP_401)']);
  const unrecorded = fakeRpc({
    messages: [claim(1)],
    fail: (name) => name === 'push_report_v1',
  });
  await handlePushDispatch(
    post(),
    deps(unrecorded, { body: { data: [{ status: 'ok', id: 'T' }] } }),
  );
  assert.equal(reports.at(-1), 'push dispatch: 1 results were not recorded');
  // Nothing to send is not a failure.
  await handlePushDispatch(post(), deps(fakeRpc(), refused));
  assert.equal(reports.length, 2);
});

test('the service-role RPC port posts to this project with the service key and fails without the body', async () => {
  const vars = { SUPABASE_URL: 'http://kong:8000', SUPABASE_SERVICE_ROLE_KEY: 'service-key' };
  const { fetchImpl, calls } = fakeFetch((url) =>
    url.endsWith('push_claim_v1')
      ? { body: { messages: [] } }
      : { status: 403, body: { message: token(1) } },
  );
  const rpc = serviceRpc(env(vars), fetchImpl);
  assert.deepEqual(await rpc('push_claim_v1', { p_limit: 100 }), { messages: [] });
  assert.equal(calls[0].url, 'http://kong:8000/rest/v1/rpc/push_claim_v1');
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.headers.apikey, 'service-key');
  assert.equal(calls[0].init.headers.authorization, 'Bearer service-key');
  assert.deepEqual(calls[0].body, { p_limit: 100 });
  await assert.rejects(rpc('push_report_v1', {}), {
    message: 'push_report_v1 failed with HTTP 403',
  });
  await assert.rejects(serviceRpc(env({}), fetchImpl)('push_claim_v1', {}), /is not set/);
});
