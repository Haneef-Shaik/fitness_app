import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { REPO_ROOT } from './local-stack.mjs';
import { deletionApi, failureText } from '../../web/account-deletion/page.mjs';

// MB-7 box 4, the public account-deletion page, without a stack: what it sends and how it words failures. verify-erasure
// runs the same module against the replay.

const html = readFileSync(`${REPO_ROOT}web/account-deletion/index.html`, 'utf8');

function recorder() {
  const calls = [];
  const send = async (url, init) => {
    calls.push({ url, ...init, body: JSON.parse(init.body) });
    return { ok: true, status: 200, text: async () => '{}' };
  };
  return { calls, send };
}

test('the page loads only its own module and stylesheet, under a strict content policy, with deploy placeholders', () => {
  assert.match(html, /<script type="module" src="page\.mjs"><\/script>/);
  assert.match(html, /default-src 'none'; script-src 'self'/);
  assert.match(html, /frame-ancestors 'none'/);
  assert.match(html, /content="__FITLOG_API_URL__"/);
  assert.match(html, /content="__FITLOG_PUBLISHABLE_KEY__"/);
  assert.doesNotMatch(html, /sb_secret_|service_role|eyJ[A-Za-z0-9_-]{10,}/, 'no key of any kind is committed');
  assert.doesNotMatch(html, /<script(?![^>]*src=)/, 'no inline script');
});

test('the host sends the framing and content policy as headers, since a meta policy cannot forbid framing', () => {
  const headers = readFileSync(`${REPO_ROOT}web/account-deletion/_headers`, 'utf8');
  assert.match(headers, /^\/\*$/m);
  assert.match(headers, /^\s+X-Frame-Options: DENY$/m);
  assert.match(headers, /^\s+Content-Security-Policy: .*frame-ancestors 'none'/m);
  assert.match(headers, /^\s+Content-Security-Policy: default-src 'none'; script-src 'self'/m);
  assert.match(headers, /^\s+Referrer-Policy: no-referrer$/m);
  assert.match(headers, /^\s+X-Content-Type-Options: nosniff$/m);
});

test('the request is the app request with source web, signed with the fresh session, and status needs no session', async () => {
  const { calls, send } = recorder();
  const api = deletionApi(send, 'https://api.example', 'pk');
  await api.signInWithPassword('a@example.invalid', 'secret');
  await api.preview('tok');
  await api.request('tok', 'op-1');
  await api.status('req-1');
  assert.deepEqual(
    calls.map((c) => [c.url, c.headers.Authorization ?? null, c.body]),
    [
      ['https://api.example/auth/v1/token?grant_type=password', null, { email: 'a@example.invalid', password: 'secret' }],
      ['https://api.example/rest/v1/rpc/account_deletion_preview_v1', 'Bearer tok', {}],
      [
        'https://api.example/rest/v1/rpc/account_deletion_request_v1',
        'Bearer tok',
        { p_operation_id: 'op-1', p_confirmed: true, p_source: 'web' },
      ],
      ['https://api.example/rest/v1/rpc/account_deletion_status_v1', null, { p_request: 'req-1' }],
    ],
  );
  assert.ok(calls.every((c) => c.headers.apikey === 'pk' && c.method === 'POST'));
});

test('a one-time code goes to a phone in E.164 or to an email, and never creates an account', async () => {
  const { calls, send } = recorder();
  const api = deletionApi(send, 'https://api.example', 'pk');
  await api.sendCode('+919876543210');
  await api.sendCode('a@example.invalid');
  await api.verifyCode('+919876543210', '123456');
  await api.verifyCode('a@example.invalid', '654321');
  assert.deepEqual(
    calls.map((c) => c.body),
    [
      { phone: '+919876543210', create_user: false },
      { email: 'a@example.invalid', create_user: false },
      { type: 'sms', phone: '+919876543210', token: '123456' },
      { type: 'email', email: 'a@example.invalid', token: '654321' },
    ],
  );
});

test('failures are worded for people and never echo the server', () => {
  assert.equal(failureText({ status: 400, data: { error_description: 'Invalid login credentials' } }), 'Those sign-in details did not work.');
  assert.equal(failureText({ status: 403, data: { message: 'Reauthentication required: sign in again' } }), 'Please sign in again, then confirm within ten minutes.');
  assert.match(failureText({ status: 409, data: { message: 'internal detail' } }), /Transfer its ownership/);
  assert.equal(failureText({ status: 404, data: null }), 'No request has that ID.');
  assert.equal(failureText({ status: 429, data: null }), 'Too many tries. Wait a minute and try again.');
  const other = failureText({ status: 500, data: { message: 'relation private.x does not exist' } });
  assert.doesNotMatch(other, /private|relation/);
});
