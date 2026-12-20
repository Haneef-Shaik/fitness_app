import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findEvents, invokeServerCheck } from './monitoring-check.mjs';

// PL-2 box 3: error monitoring received one app event and one server event. The server check calls the deployed function with
// the staging project's service-role token (fetched into memory, never printed); the confirmation asks Sentry's API for the
// recent events of one project and matches the title. Only event ids are reported.
const STAGING = 'stagingrefabcdefghij';
const ENV = {
  SUPABASE_ACCESS_TOKEN: 'sbp_fake_access_token_value_123456',
  SUPABASE_STAGING_PROJECT_REF: STAGING,
  SUPABASE_STAGING_DB_PASSWORD: 'fake-db-password-value-123456',
};
const SERVICE = 'legacy.service.role.token.value';

test('invokeServerCheck calls the staging function once with the service-role token and returns the event id', async () => {
  const calls = [];
  const api = async (path) => {
    calls.push(['api', path]);
    if (path.endsWith('/api-keys?reveal=true')) {
      return {
        ok: true,
        status: 200,
        json: async () => [
          { name: 'anon', type: 'legacy', api_key: 'anon.x.y' },
          { name: 'service_role', type: 'legacy', api_key: SERVICE },
        ],
      };
    }
    return { ok: true, status: 200, json: async () => ({ name: 'fitness_log_staging' }) };
  };
  const fetchImpl = async (url, init) => {
    calls.push(['fn', url, init.method, init.headers.Authorization]);
    return {
      ok: true,
      status: 200,
      json: async () => ({ sent: true, eventId: 'abc123', delivered: true }),
    };
  };
  const result = await invokeServerCheck({ env: ENV, api, fetchImpl });
  assert.deepEqual(result, { eventId: 'abc123', delivered: true });
  const fn = calls.find((call) => call[0] === 'fn');
  assert.equal(fn[1], `https://${STAGING}.supabase.co/functions/v1/monitoring-check-v1`);
  assert.equal(fn[2], 'POST');
  assert.equal(fn[3], `Bearer ${SERVICE}`);
  assert.equal(calls.filter((call) => call[0] === 'fn').length, 1);
  assert.ok(!JSON.stringify(result).includes(SERVICE));
});

test('invokeServerCheck reports a function that sent nothing as a failure, without the body', async () => {
  const api = async (path) =>
    path.endsWith('reveal=true')
      ? {
          ok: true,
          status: 200,
          json: async () => [{ name: 'service_role', type: 'legacy', api_key: SERVICE }],
        }
      : { ok: true, status: 200, json: async () => ({ name: 'fitness_log_staging' }) };
  const fetchImpl = async () => ({ ok: false, status: 503, json: async () => ({ sent: false }) });
  await assert.rejects(() => invokeServerCheck({ env: ENV, api, fetchImpl }), /status 503/);
});

test('findEvents returns the ids of recent events whose title matches, and polls until one arrives', async () => {
  let polls = 0;
  const fetchImpl = async (url, init) => {
    polls += 1;
    assert.match(
      url,
      /^https:\/\/sentry\.io\/api\/0\/projects\/fitlog-m6\/fitlog-server\/events\/\?/,
    );
    assert.equal(init.headers.Authorization, 'Bearer sntrys_fake_token_value');
    return {
      ok: true,
      status: 200,
      json: async () =>
        polls < 3
          ? []
          : [
              {
                eventID: 'e1',
                title: 'FitLog staging monitoring check (server)',
                dateCreated: '2026-12-20T17:00:00Z',
              },
              { eventID: 'e2', title: 'Other' },
            ],
    };
  };
  const found = await findEvents({
    org: 'fitlog-m6',
    project: 'fitlog-server',
    title: 'monitoring check (server)',
    token: 'sntrys_fake_token_value',
    fetchImpl,
    attempts: 5,
    waitMs: 0,
  });
  assert.deepEqual(found, [{ eventId: 'e1', createdAt: '2026-12-20T17:00:00Z' }]);
  assert.equal(polls, 3);
});

test('findEvents gives up with an empty list, and names a refused token without printing it', async () => {
  const none = await findEvents({
    org: 'o',
    project: 'p',
    title: 'x',
    token: 'sntrys_fake_token_value',
    fetchImpl: async () => ({ ok: true, status: 200, json: async () => [] }),
    attempts: 2,
    waitMs: 0,
  });
  assert.deepEqual(none, []);
  await assert.rejects(
    () =>
      findEvents({
        org: 'o',
        project: 'p',
        title: 'x',
        token: 'sntrys_fake_token_value',
        fetchImpl: async () => ({ ok: false, status: 401, json: async () => ({}) }),
        attempts: 1,
        waitMs: 0,
      }),
    (error) => /status 401/.test(error.message) && !error.message.includes('sntrys_fake'),
  );
});
