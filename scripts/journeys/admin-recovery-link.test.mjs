import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JOURNEY_API_URL } from './config.mjs';
import { linkShape, run } from './steps/admin-recovery-link.mjs';
import { JOURNEYS } from './journeys.mjs';

const keys = { apiUrl: JOURNEY_API_URL, publishableKey: 'p', secretKey: 's' };
const account = { email: 'member@example.invalid' };

test('linkShape names the parts of a link and the names of its parameters, never their values', () => {
  const shape = linkShape(
    'fitlog://auth/callback#access_token=SECRET1&type=recovery&refresh_token=SECRET2',
  );
  assert.equal(shape, 'fitlog://auth/callback query[-] fragment[access_token,refresh_token,type]');
  assert.ok(!/SECRET/.test(shape));
  assert.equal(
    linkShape('fitlog://auth/callback?code=abc'),
    'fitlog://auth/callback query[code] fragment[-]',
  );
});

const reply = (status, headers = {}, body = null) => ({
  ok: status < 400,
  status,
  headers: { get: (n) => headers[n.toLowerCase()] ?? null },
  text: async () => (body ? JSON.stringify(body) : ''),
});

test('run makes an operator link on the replay, follows it once, opens what it redirects to, and reports only its shape', async () => {
  const asked = [];
  const opened = [];
  const result = await run({
    serial: 'phone',
    account,
    keys,
    deps: {
      fetch: async (url, options) => {
        asked.push([String(url), options?.method ?? 'GET', options?.redirect]);
        return String(url).includes('generate_link')
          ? reply(
              200,
              {},
              { action_link: `${JOURNEY_API_URL}/auth/v1/verify?token=T&type=recovery` },
            )
          : reply(303, { location: 'fitlog://auth/callback#access_token=SECRET&type=recovery' });
      },
      adb: (...args) => (
        opened.push(args),
        'Starting: Intent { act=android.intent.action.VIEW dat=fitlog://auth/callback#access_token=SECRET&type=recovery pkg=x }'
      ),
    },
  });
  assert.equal(asked.length, 2);
  assert.equal(asked[1][2], 'manual');
  assert.equal(opened[0][0], 'shell');
  assert.match(
    opened[0][1],
    /^am start -a android\.intent\.action\.VIEW -d 'fitlog:\/\/auth\/callback#access_token=SECRET&type=recovery' -p /,
    'the app is given the whole real link in one quoted argument',
  );
  assert.equal(
    result.stages[0].shape,
    'fitlog://auth/callback query[-] fragment[access_token,type]',
  );
  assert.equal(
    result.stages[0].phone,
    'Starting: Intent',
    'the record shows the phone started the intent, without the link it printed',
  );
  assert.ok(!JSON.stringify(result).includes('SECRET'), 'the token is not in what is recorded');
});

test('run refuses a reset link that is not on the replay, and a link that does not redirect', async () => {
  const other = async (url) =>
    String(url).includes('generate_link')
      ? reply(200, {}, { action_link: 'https://evil.example/auth/v1/verify?token=T' })
      : reply(500);
  await assert.rejects(
    run({ serial: 's', account, keys, deps: { fetch: other, adb: () => {} } }),
    /not on the replay/,
  );
  const flat = async (url) =>
    String(url).includes('generate_link')
      ? reply(200, {}, { action_link: `${JOURNEY_API_URL}/auth/v1/verify?token=T` })
      : reply(200);
  await assert.rejects(
    run({ serial: 's', account, keys, deps: { fetch: flat, adb: () => {} } }),
    /did not redirect/,
  );
});

test('RL is a negative journey: the flows assert the new-password screen is absent', async () => {
  assert.deepEqual(
    JOURNEYS.RL.steps.map((s) => s.flow ?? s.module ?? Object.keys(s)[0]),
    ['proxy', 'rl-1-welcome.yaml', 'admin-recovery-link', 'rl-2-refused.yaml'],
  );
  const { readFileSync } = await import('node:fs');
  const flow = readFileSync(
    new URL('../../journeys/flows/rl-2-refused.yaml', import.meta.url),
    'utf8',
  );
  assert.match(flow, /assertNotVisible: 'Set a new password'/);
  assert.equal(JOURNEYS.RL.onRequest, true);
});

test('run keeps the token out of the error when the phone refuses the link, and refuses a redirect that is not the app', async () => {
  const to = (location) => async (url) =>
    String(url).includes('generate_link')
      ? reply(200, {}, { action_link: `${JOURNEY_API_URL}/auth/v1/verify?token=T` })
      : reply(303, { location });
  const failing = () => {
    throw new Error('Command failed: ... access_token=SECRET');
  };
  await assert.rejects(
    run({
      serial: 's',
      account,
      keys,
      deps: { fetch: to('fitlog://auth/callback#access_token=SECRET'), adb: failing },
    }),
    (error) => /failed/.test(error.message) && !/SECRET/.test(error.message),
  );
  await assert.rejects(
    run({
      serial: 's',
      account,
      keys,
      deps: { fetch: to("https://evil.example/x'; rm -rf /"), adb: () => {} },
    }),
    /somewhere other than the app/,
  );
});

test('run asks the admin API for a recovery link for this member with the secret key, and fails if the app did not receive the link', async () => {
  const calls = [];
  const fetch = async (url, options) => {
    calls.push([String(url), options]);
    return String(url).includes('generate_link')
      ? reply(200, {}, { action_link: `${JOURNEY_API_URL}/auth/v1/verify?token=T` })
      : reply(307, { location: 'fitlog://auth/callback#access_token=SECRET&type=recovery' });
  };
  await run({ serial: 's', account, keys, deps: { fetch, adb: () => 'Starting: Intent' } });
  const [url, options] = calls[0];
  assert.match(url, /\/auth\/v1\/admin\/generate_link$/);
  assert.deepEqual(JSON.parse(options.body), {
    type: 'recovery',
    email: account.email,
    redirect_to: 'fitlog://auth/callback',
  });
  assert.equal(options.headers.apikey, keys.secretKey);
  assert.equal(options.headers.Authorization, `Bearer ${keys.secretKey}`);
  await assert.rejects(
    run({
      serial: 's',
      account,
      keys,
      deps: { fetch, adb: () => 'Error: Activity not started, unable to resolve Intent' },
    }),
    (error) => /did not receive/.test(error.message) && !/SECRET/.test(error.message),
  );
  await assert.rejects(
    run({
      serial: 's',
      account,
      keys,
      deps: {
        fetch,
        adb: () =>
          'Starting: Intent { dat=fitlog://x pkg=p }\nError: Activity not started, unable to resolve Intent { dat=fitlog://x }',
      },
    }),
    (error) => /did not receive/.test(error.message) && !/fitlog:/.test(error.message),
    'a start line followed by an Error line is not a delivered link',
  );
  for (const silent of ['', undefined, 'Warning: something else']) {
    await assert.rejects(
      run({ serial: 's', account, keys, deps: { fetch, adb: () => silent } }),
      (error) => /did not receive/.test(error.message),
      'a reply that never says the intent started is not a delivered link',
    );
  }
});

test('run refuses a redirect with shell characters in it before adb is called, and a missing link or location', async () => {
  for (const location of [
    "fitlog://auth/callback#a=1'; rm -rf /",
    'fitlog://x$(id)',
    'fitlog://x y',
    'fitlog://x`id`',
  ]) {
    let called = false;
    const fetch = async (url) =>
      String(url).includes('generate_link')
        ? reply(200, {}, { action_link: `${JOURNEY_API_URL}/auth/v1/verify?token=T` })
        : reply(303, { location });
    await assert.rejects(
      run({ serial: 's', account, keys, deps: { fetch, adb: () => ((called = true), '') } }),
      /somewhere other than the app/,
    );
    assert.equal(called, false, location);
  }
  const none = async () => reply(200, {}, {});
  await assert.rejects(
    run({ serial: 's', account, keys, deps: { fetch: none, adb: () => '' } }),
    /made no reset link/,
  );
  const noLocation = async (url) =>
    String(url).includes('generate_link')
      ? reply(200, {}, { action_link: `${JOURNEY_API_URL}/auth/v1/verify?token=T` })
      : reply(303);
  await assert.rejects(
    run({ serial: 's', account, keys, deps: { fetch: noLocation, adb: () => '' } }),
    /did not redirect/,
  );
});

test('RL is judged by the member data staying untouched', () => {
  assert.deepEqual(JOURNEYS.RL.check({ server: { sessions: [] } }), []);
  assert.notDeepEqual(JOURNEYS.RL.check({ server: { sessions: [{ id: 'a' }] } }), []);
  assert.equal(JOURNEYS.CL.steps.at(-1).args.density, 3);
});
