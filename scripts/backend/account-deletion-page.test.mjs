import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { REPO_ROOT } from './local-stack.mjs';
import { deletionApi, failureText, wire } from '../../web/account-deletion/page.mjs';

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
  assert.doesNotMatch(
    html,
    /sb_secret_|service_role|eyJ[A-Za-z0-9_-]{10,}/,
    'no key of any kind is committed',
  );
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

test('the request is the app request with source web, signed with the fresh session', async () => {
  const { calls, send } = recorder();
  const api = deletionApi(send, 'https://api.example', 'pk');
  await api.signInWithPassword('a@example.invalid', 'secret');
  await api.preview('tok');
  await api.request('tok', 'op-1');
  assert.deepEqual(
    calls.map((c) => [c.url, c.headers.Authorization ?? null, c.body]),
    [
      [
        'https://api.example/auth/v1/token?grant_type=password',
        null,
        { email: 'a@example.invalid', password: 'secret' },
      ],
      ['https://api.example/rest/v1/rpc/account_deletion_preview_v1', 'Bearer tok', {}],
      [
        'https://api.example/rest/v1/rpc/account_deletion_request_v1',
        'Bearer tok',
        { p_operation_id: 'op-1', p_confirmed: true, p_source: 'web' },
      ],
    ],
  );
  assert.ok(calls.every((c) => c.headers.apikey === 'pk' && c.method === 'POST'));
});

test('a one-time code goes to an email only, never creates an account, and nothing is sent as a phone', async () => {
  const { calls, send } = recorder();
  const api = deletionApi(send, 'https://api.example', 'pk');
  await api.sendCode('a@example.invalid');
  await api.verifyCode('a@example.invalid', '654321');
  await api.sendCode('+910000000000');
  assert.deepEqual(
    calls.map((c) => c.body),
    [
      { email: 'a@example.invalid', create_user: false },
      { type: 'email', email: 'a@example.invalid', token: '654321' },
      { email: '+910000000000', create_user: false },
    ],
  );
});

test('the page asks for an email address and offers no phone or SMS sign-in', () => {
  assert.doesNotMatch(html, /\bSMS\b|phone/i);
  assert.match(html, /<input id="address" type="email"/);
});

test('a closed account reads like wrong sign-in details, by password and by code, so the page never tells it exists', () => {
  const words = 'Those sign-in details did not work.';
  for (const [status, error_code, msg] of [
    [400, 'invalid_credentials', 'Invalid login credentials'],
    [400, 'user_banned', 'User is banned'],
    [403, 'otp_expired', 'Token has expired or is invalid'],
    [403, 'user_banned', 'User is banned'],
  ])
    assert.equal(failureText({ status, data: { code: status, error_code, msg } }), words);
});

test('failures are worded for people and never echo the server', () => {
  assert.equal(
    failureText({ status: 400, data: { error_description: 'Invalid login credentials' } }),
    'Those sign-in details did not work.',
  );
  assert.equal(
    failureText({ status: 403, data: { message: 'Reauthentication required: sign in again' } }),
    'Please sign in again, then confirm within ten minutes.',
  );
  assert.match(
    failureText({ status: 409, data: { message: 'internal detail' } }),
    /Transfer its ownership/,
  );
  assert.equal(
    failureText({ status: 429, data: null }),
    'Too many tries. Wait a minute and try again.',
  );
  const other = failureText({
    status: 500,
    data: { message: 'relation private.x does not exist' },
  });
  assert.doesNotMatch(other, /private|relation/);
});

/** A fake document: elements with values, flags and click/submit handlers. */
function fakePage() {
  const elements = {};
  const element = (id) =>
    (elements[id] ??= {
      id,
      value: '',
      checked: false,
      hidden: id === 'confirm',
      disabled: false,
      textContent: '',
      handlers: {},
      addEventListener(type, fn) {
        this.handlers[type] = fn;
      },
      replaceChildren(...children) {
        this.children = children;
      },
    });
  const doc = {
    querySelector: (selector) => ({
      getAttribute: () => (selector.includes('fitlog-api') ? 'https://api.example' : 'pk'),
    }),
    getElementById: element,
    createElement: () => ({}),
  };
  const fire = (id, type) => element(id).handlers[type]({ preventDefault() {} });
  return { doc, element, fire };
}

test('the page sends no deletion until the box is ticked, and a retry after a lost reply reuses the operation ID', async () => {
  const calls = [];
  const replies = [];
  const send = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    const reply = url.includes('/token')
      ? { status: 200, body: { access_token: 'jwt' } }
      : url.includes('preview')
        ? { status: 200, body: { consequences: ['sign_out_everywhere'], soleOwnerGyms: [] } }
        : replies.shift();
    return {
      ok: reply.status < 300,
      status: reply.status,
      text: async () => JSON.stringify(reply.body),
    };
  };
  const { doc, element, fire } = fakePage();
  wire(doc, send);
  element('email').value = 'a@example.invalid';
  element('password').value = 'secret';
  await fire('password-form', 'submit');
  assert.equal(element('confirm').hidden, false);
  await fire('delete', 'click');
  assert.equal(element('message').textContent, 'Tick the box to confirm.');
  assert.equal(
    calls.filter((c) => c.url.includes('account_deletion_request_v1')).length,
    0,
    'nothing sent unticked',
  );
  element('understood').checked = true;
  replies.push({ status: 502, body: {} }, { status: 200, body: { requestId: 'r-1' } });
  await fire('delete', 'click');
  await fire('delete', 'click');
  const requests = calls
    .filter((c) => c.url.includes('account_deletion_request_v1'))
    .map((c) => c.body);
  assert.equal(requests.length, 2);
  assert.equal(requests[0].p_operation_id, requests[1].p_operation_id, 'the same operation ID');
  assert.ok(requests.every((b) => b.p_source === 'web' && b.p_confirmed === true));
  assert.equal(element('request-id').textContent, 'r-1');
  assert.equal(element('delete').disabled, false);
});

test('sending a code says the same thing whether or not the account exists', async () => {
  for (const status of [200, 400, 422]) {
    const { doc, element, fire } = fakePage();
    wire(doc, async () => ({ ok: status < 300, status, text: async () => '{}' }));
    element('address').value = 'a@example.invalid';
    await fire('send-code', 'click');
    assert.equal(
      element('message').textContent,
      'If that account exists, a code is on its way.',
      String(status),
    );
  }
});

test('the code box takes a whole code of the length Auth sends', () => {
  const config = readFileSync(`${REPO_ROOT}supabase/config.toml`, 'utf8');
  const length = /\[auth\.email\][\s\S]*?^otp_length = (\d+)$/m.exec(config)?.[1];
  assert.ok(length, 'config.toml sets no email otp_length');
  const box = /<input id="code"[^>]*>/.exec(html)?.[0] ?? '';
  assert.match(box, new RegExp(`maxlength="${length}"`));
});
