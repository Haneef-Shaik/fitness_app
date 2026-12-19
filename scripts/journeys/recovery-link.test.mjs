import assert from 'node:assert/strict';
import { test } from 'node:test';
import { adbArgs } from './device.mjs';
import { APP_ID } from './config.mjs';
import { callbackLinkOf, fetchRecoveryDeepLink, verifyUrlIn } from './recovery-link.mjs';

const API = 'http://127.0.0.1:63221';
const MAIL = 'http://127.0.0.1:63224';
const VERIFY = `${API}/auth/v1/verify?token=pkce_abc123&type=recovery&redirect_to=fitlog://auth/callback`;
const CODE = 'a1b2c3d4-e5f6-4789-8abc-def012345678';

test('the verify link is found in the mail text, with HTML entities undone', () => {
  assert.equal(
    verifyUrlIn(`<p>Reset: <a href="${VERIFY.replaceAll('&', '&amp;')}">link</a></p>`),
    VERIFY,
  );
  assert.equal(verifyUrlIn(`Open ${VERIFY}\nThanks`), VERIFY);
  assert.equal(verifyUrlIn('no link here'), null);
});

test('the callback link is the redirect the server answers, and only a code for the app counts', () => {
  // the app's redirect_to is fitlog:///auth/callback (an empty host), which is what the server hands back
  assert.equal(
    callbackLinkOf({
      status: 303,
      headers: new Headers({ location: `fitlog:///auth/callback?code=${CODE}` }),
    }),
    `fitlog:///auth/callback?code=${CODE}`,
  );
  assert.equal(
    callbackLinkOf({
      status: 302,
      headers: new Headers({ location: `fitlog://auth/callback?code=${CODE}` }),
    }),
    `fitlog://auth/callback?code=${CODE}`,
  );
  for (const location of [
    `https://evil.example/cb?code=${CODE}`,
    `fitlog://auth/callback#access_token=abc`,
    `fitlog://auth/callback?code=${CODE}&extra=1`,
    'fitlog://other/callback?code=abcdefgh',
    null,
  ])
    assert.equal(
      callbackLinkOf({ status: 302, headers: new Headers(location ? { location } : {}) }),
      null,
    );
  assert.equal(
    callbackLinkOf({
      status: 200,
      headers: new Headers({ location: `fitlog://auth/callback?code=${CODE}` }),
    }),
    null,
  );
});

function fakes({
  messages = [{ ID: 'm1', Created: '2026-12-20T10:00:00Z' }],
  body = `Open ${VERIFY}`,
  answer,
} = {}) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    calls.push({ url: String(url), redirect: init.redirect });
    if (String(url).startsWith(`${MAIL}/api/v1/search`)) return Response.json({ messages });
    if (String(url).startsWith(`${MAIL}/api/v1/message/`))
      return Response.json({ Text: body, HTML: '' });
    if (String(url).startsWith(`${API}/auth/v1/verify`))
      return (
        answer ??
        new Response(null, {
          status: 302,
          headers: { location: `fitlog://auth/callback?code=${CODE}` },
        })
      );
    throw new Error(`unexpected ${url}`);
  };
  return { fetch, calls };
}

test('the newest mail to the member gives the deep link, fetched without following the redirect', async () => {
  const { fetch, calls } = fakes({
    messages: [
      { ID: 'old', Created: '2026-12-20T09:00:00Z' },
      { ID: 'new', Created: '2026-12-20T10:00:00Z' },
    ],
  });
  const link = await fetchRecoveryDeepLink({
    email: 'a@example.test',
    apiUrl: API,
    mailUrl: MAIL,
    fetch,
    waitMs: 0,
  });
  assert.equal(link, `fitlog://auth/callback?code=${CODE}`);
  assert.ok(calls.some((c) => c.url === `${MAIL}/api/v1/message/new`));
  assert.equal(calls.find((c) => c.url.startsWith(`${API}/auth/v1/verify`)).redirect, 'manual');
});

test('a verify link that points anywhere but the replay is refused, and no request is made to it', async () => {
  const { fetch, calls } = fakes({
    body: 'Open https://evil.example/auth/v1/verify?token=x&type=recovery&redirect_to=fitlog://auth/callback',
  });
  await assert.rejects(
    fetchRecoveryDeepLink({
      email: 'a@example.test',
      apiUrl: API,
      mailUrl: MAIL,
      fetch,
      waitMs: 0,
    }),
    /not the replay/,
  );
  assert.ok(!calls.some((c) => c.url.includes('evil.example')));
});

test('mail made before the step began is not used, and a mail with no link yet is waited past', async () => {
  const old = fakes({ messages: [{ ID: 'old', Created: '2026-12-20T09:00:00Z' }] });
  await assert.rejects(
    fetchRecoveryDeepLink({
      email: 'a@example.test',
      apiUrl: API,
      mailUrl: MAIL,
      fetch: old.fetch,
      waitMs: 0,
      since: Date.parse('2026-12-20T09:30:00Z'),
    }),
    /no recovery mail/,
  );
  const link = await fetchRecoveryDeepLink({
    email: 'a@example.test',
    apiUrl: API,
    mailUrl: MAIL,
    fetch: fakes().fetch,
    waitMs: 0,
    since: Date.parse('2026-12-20T09:30:00Z'),
  });
  assert.equal(link, `fitlog://auth/callback?code=${CODE}`);
});

test('no mail in time, no link in the mail, and a refused verify are each a clear error', async () => {
  const none = fakes({ messages: [] });
  await assert.rejects(
    fetchRecoveryDeepLink({
      email: 'a@example.test',
      apiUrl: API,
      mailUrl: MAIL,
      fetch: none.fetch,
      waitMs: 0,
    }),
    /no recovery mail/,
  );
  const empty = fakes({ body: 'hello' });
  await assert.rejects(
    fetchRecoveryDeepLink({
      email: 'a@example.test',
      apiUrl: API,
      mailUrl: MAIL,
      fetch: empty.fetch,
      waitMs: 0,
    }),
    /no verify link/,
  );
  const refused = fakes({ answer: new Response('gone', { status: 400 }) });
  await assert.rejects(
    fetchRecoveryDeepLink({
      email: 'a@example.test',
      apiUrl: API,
      mailUrl: MAIL,
      fetch: refused.fetch,
      waitMs: 0,
    }),
    /did not answer with the app link/,
  );
});

test('the adb allowlist lets the app link open in the suite app only', () => {
  const link = `fitlog://auth/callback?code=${CODE}`;
  const open = [
    'shell',
    'am',
    'start',
    '-a',
    'android.intent.action.VIEW',
    '-d',
    link,
    '-p',
    APP_ID,
  ];
  assert.deepEqual(adbArgs('f24d6dbc', open).slice(0, 2), ['-s', 'f24d6dbc']);
  for (const bad of [
    [...open.slice(0, 8), 'com.fitlog.app'],
    [...open.slice(0, 6), 'https://example.com', '-p', APP_ID],
    [...open.slice(0, 6), `${link}; rm -rf /sdcard`, '-p', APP_ID],
    [...open.slice(0, 6), `fitlog://auth/callback?code=${CODE}&x=1`, '-p', APP_ID],
    [...open, '--es', 'a', 'b'],
  ])
    assert.throws(() => adbArgs('f24d6dbc', bad), /refusing adb/);
});
