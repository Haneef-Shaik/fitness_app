import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  createServerMonitoring,
  isServiceRoleBearer,
  scrubServerEvent,
} from '../../supabase/functions/_shared/monitoring.ts';
import { gatewayChecksOff } from './function-gateway.mjs';

// PL-2: error monitoring on the server (Edge Functions), run under Node with a fake SDK. What these hold: a function without a
// DSN sends nothing and loads nothing; an event never carries the request, the member, headers or extras; and the monitoring
// check can be asked for only with a service-role token.
const DSN = 'https://publickey@o123.ingest.us.sentry.io/456';
const b64 = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
const bearer = (role) => `Bearer ${b64({ alg: 'HS256' })}.${b64({ role })}.${'s'.repeat(40)}`;

function fakeSdk({ flushes = true } = {}) {
  const calls = { init: [], exceptions: [], messages: [], flush: [] };
  return {
    calls,
    sdk: {
      init: (options) => calls.init.push(options),
      captureException: (error) => (calls.exceptions.push(error), 'exc-id'),
      captureMessage: (message, level) => (calls.messages.push([message, level]), 'msg-id'),
      flush: async (ms) => (calls.flush.push(ms), flushes),
    },
  };
}
const make = (overrides = {}) => {
  const f = fakeSdk(overrides.sdk);
  const monitoring = createServerMonitoring({
    dsn: DSN,
    environment: 'staging',
    load: async () => f.sdk,
    ...overrides.options,
  });
  return { ...f, monitoring };
};

test('scrubServerEvent drops the request, the user, headers, extras and the server name, and cuts long messages', () => {
  const out = scrubServerEvent({
    request: {
      url: 'https://x/functions/v1/personal-image-url-v1',
      headers: { authorization: 'Bearer abc' },
      data: '{"image":"k"}',
    },
    user: { id: 'u' },
    extra: { key: 'v' },
    server_name: 'host',
    contexts: { trace: { trace_id: 't' } },
    message: 'm'.repeat(500),
    exception: { values: [{ type: 'Error', value: 'v'.repeat(500) }] },
    breadcrumbs: [
      { category: 'fetch', data: { url: 'https://x' } },
      { category: 'custom', timestamp: 1, data: { a: 1 } },
    ],
  });
  for (const key of ['request', 'user', 'extra', 'server_name']) assert.ok(!(key in out), key);
  assert.equal(out.message.length, 200);
  assert.equal(out.exception.values[0].value.length, 200);
  assert.equal(out.exception.values[0].type, 'Error');
  assert.deepEqual(out.breadcrumbs, [{ category: 'custom', timestamp: 1 }]);
  assert.deepEqual(out.contexts, { trace: { trace_id: 't' } });
});

test('without a DSN, or with one that is not an https Sentry address, nothing is loaded or sent', async () => {
  for (const dsn of ['', undefined, 'http://k@o1.ingest.sentry.io/1', 'https://k@example.com/1']) {
    let loaded = false;
    const monitoring = createServerMonitoring({
      dsn,
      environment: 'staging',
      load: async () => ((loaded = true), fakeSdk().sdk),
    });
    assert.equal(await monitoring.report(new Error('boom')), undefined);
    assert.equal(await monitoring.check(), undefined);
    assert.equal(loaded, false);
  }
});

test('the SDK starts once with no default PII and no tracing, and the scrubber', async () => {
  const { calls, monitoring } = make();
  await monitoring.report(new Error('a'));
  await monitoring.report(new Error('b'));
  assert.equal(calls.init.length, 1);
  assert.deepEqual(
    {
      dsn: calls.init[0].dsn,
      environment: calls.init[0].environment,
      sendDefaultPii: calls.init[0].sendDefaultPii,
      tracesSampleRate: calls.init[0].tracesSampleRate,
    },
    { dsn: DSN, environment: 'staging', sendDefaultPii: false, tracesSampleRate: 0 },
  );
  assert.equal(calls.init[0].beforeSend, scrubServerEvent);
  assert.equal(calls.exceptions.length, 2);
  assert.deepEqual(calls.flush, [2000, 2000]);
});

test('check sends one test message and waits for it to leave before answering', async () => {
  const { calls, monitoring } = make();
  assert.deepEqual(await monitoring.check(), { eventId: 'msg-id', delivered: true });
  assert.deepEqual(calls.messages, [['FitLog staging monitoring check (server)', 'info']]);
  assert.equal(calls.flush.length, 1);
});

test('a monitoring failure never reaches the function that reported', async () => {
  const broken = createServerMonitoring({
    dsn: DSN,
    environment: 'staging',
    load: async () => {
      throw new Error('no network');
    },
  });
  assert.equal(await broken.report(new Error('x')), undefined);
  assert.equal(await broken.check(), undefined);
  const f = fakeSdk();
  f.sdk.flush = async () => {
    throw new Error('socket closed');
  };
  const flaky = createServerMonitoring({
    dsn: DSN,
    environment: 'staging',
    load: async () => f.sdk,
  });
  assert.equal(await flaky.report(new Error('x')), undefined);
  const { monitoring } = make({ sdk: { flushes: false } });
  assert.deepEqual(
    await monitoring.check(),
    { eventId: 'msg-id', delivered: false },
    'a flush that times out still returns the id, marked not delivered',
  );
});

test('isServiceRoleBearer accepts only a token whose payload names the service role', () => {
  assert.equal(isServiceRoleBearer(bearer('service_role')), true);
  for (const header of [
    bearer('anon'),
    bearer('authenticated'),
    null,
    '',
    'Bearer',
    'Bearer a.b.c',
    'Basic x',
    `Bearer ${b64({})}.${b64({ role: ['service_role'] })}.sig`,
  ]) {
    assert.equal(isServiceRoleBearer(header), false, String(header));
  }
});

test('a message loses addresses, emails, ids and tokens before it is cut', () => {
  const secrets = [
    'https://abc.supabase.co/storage/v1/object/personal-images/0b3b5c1e-6a4d-4b53-9d4f-2f5a3c9e7a10/9a8b7c6d-1111-4222-8333-444455556666',
    'member@example.com',
    '0b3b5c1e-6a4d-4b53-9d4f-2f5a3c9e7a10',
    'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4In0.c2lnbmF0dXJlLXNpZ25hdHVyZQ',
  ];
  const text = `error sending request for url (${secrets.join(') and (')})`;
  const out = scrubServerEvent({
    message: text,
    exception: { values: [{ type: 'TypeError', value: text }] },
  });
  for (const secret of secrets)
    assert.ok(!JSON.stringify(out).includes(secret), secret.slice(0, 20));
  assert.match(out.exception.values[0].value, /error sending request/);
});

test('every request-like breadcrumb kind is dropped on the server', () => {
  const out = scrubServerEvent({
    breadcrumbs: ['xhr', 'fetch', 'console'].map((category) => ({ category, data: { a: 1 } })),
  });
  assert.deepEqual(out.breadcrumbs, []);
});

test('an address that holds no id and no token is replaced, in the message and in the exception text', () => {
  const text =
    'GET https://abc.supabase.co/rest/v1/body_entries?weight=81 and http://10.0.0.5:54321/rest/v1/meals?kcal=400 failed';
  const out = scrubServerEvent({
    message: text,
    exception: { values: [{ type: 'Error', value: text }] },
  });
  assert.equal(out.message, 'GET [url] and [url] failed');
  assert.equal(out.exception.values[0].value, 'GET [url] and [url] failed');
  const sent = JSON.stringify(out);
  for (const leak of ['abc.supabase.co', 'weight=81', '10.0.0.5', 'kcal=400'])
    assert.ok(!sent.includes(leak), leak);
});

test('the gateway verifies the token for monitoring-check-v1, and only a signed webhook turns that off', () => {
  const config = readFileSync(new URL('../../supabase/config.toml', import.meta.url), 'utf8');
  // The function trusts the role in a bearer token, which is safe only because the gateway has checked its signature.
  assert.match(config, /^\[functions\.monitoring-check-v1\]\s*\nverify_jwt = true\s*$/m);
  // 003 4.11 names the only functions without the check: the webhooks, which verify the sender's signature themselves, and
  // health-v1. Each is listed here when it exists; any other function, or a setting outside a function's block, fails.
  // gatewayChecksOff reads every form TOML allows (function-gateway.test.mjs).
  const off = gatewayChecksOff(config);
  assert.deepEqual(off, ['functions.billing-webhook-v1']);
});
