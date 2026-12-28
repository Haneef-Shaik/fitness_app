import assert from 'node:assert/strict';
import { test } from 'node:test';
import { askMessage, outcomeLine, sendMessage } from './notify.mjs';

// The owner's way to message one person: `pnpm notify`. It reaches the staging project only, keeps the service key in memory,
// shows the message before it is sent, and says what really happened to it.
const STAGING = 'stagingrefabcdefghij';
const KEY = 'legacy.service.token.value-0123456789';
const ENV = {
  SUPABASE_ACCESS_TOKEN: 'sbp_fake_access_token_value_123456',
  SUPABASE_STAGING_PROJECT_REF: STAGING,
  SUPABASE_STAGING_DB_PASSWORD: 'fake-db-password-value-123456',
};
const MESSAGE = { email: 'asha@example.test', title: 'Gym closed', body: 'Open again on Tuesday.' };
const phone = (status, reason = null) => ({ platform: 'android', status, reason });
const answer = (status, body) => ({ ok: status < 400, status, json: async () => body });

const SENDING = { on: true, automatic: true };
function harness({
  name = 'fitness_log_staging',
  sent,
  dispatch,
  statuses = [],
  sending = SENDING,
} = {}) {
  const calls = [];
  const queue = [...statuses];
  return {
    calls,
    api: async (path) =>
      path.endsWith('reveal=true')
        ? answer(200, [{ name: 'service_role', api_key: KEY }])
        : answer(200, { name }),
    send: async (url, init) => {
      calls.push({ url, headers: init.headers, body: JSON.parse(init.body) });
      if (url.endsWith('/rpc/member_message_send_v1'))
        return sent ?? answer(200, { noticeId: 'n1', read: false, phones: [phone('queued')] });
      if (url.endsWith('/push-dispatch-v1')) return dispatch ?? answer(200, { claimed: 1 });
      return answer(200, { noticeId: 'n1', read: false, phones: queue.shift() ?? [], sending });
    },
    wait: async () => {},
  };
}

test('sends one message to one person on staging, then the pushes, and reports the phone', async () => {
  const h = harness({ statuses: [[phone('sending')], [phone('ticketed')]] });
  const out = await sendMessage({ env: ENV, message: MESSAGE, operationId: 'op-1', ...h });
  assert.deepEqual(out, {
    configured: true,
    queued: 1,
    phones: [phone('ticketed')],
    sending: SENDING,
  });
  const [first, second, ...rest] = h.calls;
  assert.equal(first.url, `https://${STAGING}.supabase.co/rest/v1/rpc/member_message_send_v1`);
  assert.deepEqual(first.body, {
    p_operation_id: 'op-1',
    p_email: MESSAGE.email,
    p_title: MESSAGE.title,
    p_body: MESSAGE.body,
  });
  assert.equal(first.headers.authorization, `Bearer ${KEY}`);
  assert.equal(second.url, `https://${STAGING}.supabase.co/functions/v1/push-dispatch-v1`);
  assert.deepEqual(
    rest.map((call) => call.body),
    [{ p_notice: 'n1' }, { p_notice: 'n1' }],
  );
  // The address and the words are never in a URL, where logs would keep them.
  for (const { url } of h.calls) assert.doesNotMatch(url, /asha|Gym/);
});

test('a person with no phone registered gets it in the app only, and nothing is dispatched', async () => {
  const h = harness({ sent: answer(200, { noticeId: 'n1', read: false, phones: [] }) });
  const out = await sendMessage({ env: ENV, message: MESSAGE, operationId: 'op-1', ...h });
  assert.deepEqual(out, { configured: true, queued: 0, phones: [] });
  assert.equal(h.calls.length, 1);
});

test('without push credentials on the server it says so, and stops asking', async () => {
  const h = harness({ dispatch: answer(503, { code: 'PUSH_NOT_CONFIGURED' }) });
  const out = await sendMessage({ env: ENV, message: MESSAGE, operationId: 'op-1', ...h });
  assert.equal(out.configured, false);
  assert.equal(h.calls.length, 2);
});

test('a send that got no clear answer is tried once more as the same message, so it cannot arrive twice', async () => {
  const h = harness({ statuses: [[phone('ticketed')]] });
  let first = true;
  const send = async (url, init) => {
    if (url.endsWith('/rpc/member_message_send_v1') && first) {
      first = false;
      h.calls.push({ url, body: JSON.parse(init.body) });
      throw new TypeError('fetch failed');
    }
    return h.send(url, init);
  };
  const out = await sendMessage({ env: ENV, message: MESSAGE, operationId: 'op-1', ...h, send });
  assert.deepEqual(out.phones, [phone('ticketed')]);
  const sends = h.calls.filter(({ url }) => url.endsWith('member_message_send_v1'));
  assert.deepEqual(
    sends.map(({ body }) => body.p_operation_id),
    ['op-1', 'op-1'],
  );
  await assert.rejects(
    sendMessage({
      env: ENV,
      message: MESSAGE,
      operationId: 'op-1',
      ...harness({ sent: answer(502, null) }),
    }),
    /status 502.*may have been saved/i,
  );
});

test('once saved, a failed push or check never reads as a message that was not sent', async () => {
  const dropped = harness({});
  const cases = [
    harness({ dispatch: answer(500, null) }),
    {
      ...dropped,
      send: async (url, init) => {
        if (!url.endsWith('member_message_send_v1')) throw new TypeError('fetch failed');
        return dropped.send(url, init);
      },
    },
  ];
  for (const h of cases) {
    const out = await sendMessage({ env: ENV, message: MESSAGE, operationId: 'op-1', ...h });
    assert.equal(out.unknown, true);
    assert.match(outcomeLine(out), /^Saved.*do not send it again/i);
  }
});

test('an unavailable server is not mistaken for push that was never set up', async () => {
  const h = harness({ dispatch: answer(503, { code: 'BOOT_ERROR' }) });
  const out = await sendMessage({ env: ENV, message: MESSAGE, operationId: 'op-1', ...h });
  assert.deepEqual([out.configured, out.unknown], [true, true]);
});

test('says when pushes are switched off, and when none is retried by itself', async () => {
  const h = harness({
    statuses: [[phone('queued')]],
    sending: { on: false, automatic: true },
  });
  const out = await sendMessage({ env: ENV, message: MESSAGE, operationId: 'op-1', ...h });
  assert.match(outcomeLine(out), /switched off.*messaging/i);
  assert.equal(h.calls.length, 3, 'it does not keep asking');
  const manual = { on: true, automatic: false };
  const line = outcomeLine({
    configured: true,
    queued: 1,
    phones: [phone('queued', 'HTTP_503')],
    sending: manual,
  });
  assert.doesNotMatch(line, /server will try again/);
  assert.match(line, /ai_worker_url/);
});

test('refuses any project that is not staging before anything is sent', async () => {
  const h = harness({ name: 'fitness_log_production' });
  await assert.rejects(
    sendMessage({ env: ENV, message: MESSAGE, operationId: 'op-1', ...h }),
    /not the staging project/,
  );
  assert.equal(h.calls.length, 0);
});

test('a refusal is told in plain words, without the key', async () => {
  for (const [refusal, words] of [
    [
      answer(404, { code: 'PT404', message: 'No active account has this email' }),
      /No active account/,
    ],
    [
      answer(404, { code: 'PGRST202', message: 'Could not find the function' }),
      /not been deployed/,
    ],
    [answer(500, { message: `boom ${KEY}` }), /status 500/],
  ])
    await assert.rejects(
      sendMessage({
        env: ENV,
        message: MESSAGE,
        operationId: 'op-1',
        ...harness({ sent: refusal }),
      }),
      (error) => {
        assert.match(error.message, words);
        assert.ok(!error.message.includes(KEY));
        return true;
      },
    );
});

const typed = (...answers) => {
  const asked = [];
  return { asked, ask: async (question) => (asked.push(question), answers.shift() ?? '') };
};

test('asks for what is missing, shows it all, and sends only on a yes', async () => {
  const shown = [];
  const yes = typed('asha@example.test', 'Gym closed', 'Open again on Tuesday.', 'yes');
  assert.deepEqual(await askMessage({ ask: yes.ask, write: (t) => shown.push(t) }), MESSAGE);
  assert.match(shown.join(''), /asha@example\.test[\s\S]*Gym closed[\s\S]*Open again on Tuesday/);
  assert.match(shown.join(''), /lock screen/);
  for (const reply of ['', 'n', 'no', 'yep'])
    assert.equal(
      await askMessage({ given: MESSAGE, ask: typed(reply).ask, write: () => {} }),
      null,
      reply,
    );
  const given = typed('y');
  assert.deepEqual(await askMessage({ given: MESSAGE, ask: given.ask, write: () => {} }), MESSAGE);
  assert.equal(given.asked.length, 1, 'only the yes is asked');
});

test('refuses what the server would refuse before asking for a yes', async () => {
  for (const [change, words] of [
    [{ email: 'asha' }, /email/],
    [{ title: 'x'.repeat(81) }, /80/],
    [{ body: 'x'.repeat(501) }, /500/],
    [{ title: ' ' }, /title/i],
  ]) {
    const asked = typed('');
    await assert.rejects(
      askMessage({ given: { ...MESSAGE, ...change }, ask: asked.ask, write: () => {} }),
      words,
    );
  }
});

test('says what happened and never claims a push arrived that did not', () => {
  const line = (phones, over = {}) =>
    outcomeLine({ configured: true, queued: phones.length, phones, ...over });
  assert.match(line([phone('ticketed'), phone('delivered')]), /^Sent to 2 phones/);
  assert.match(line([phone('ticketed')]), /^Sent to 1 phone[^s]/);
  assert.match(line([]), /only in the app/);
  assert.match(line([phone('queued')], { configured: false }), /not set up/);
  assert.match(line([phone('failed', 'MISMATCH_SENDER_ID')]), /not sent.*MISMATCH_SENDER_ID/i);
  assert.match(line([phone('queued', 'HTTP_503')]), /try again.*HTTP_503/i);
  assert.match(line([phone('queued')]), /waiting/i);
  // The provider said the phone is gone, so its row is gone too.
  assert.match(line([], { queued: 1 }), /no longer/);
  assert.match(line([phone('ticketed'), phone('failed', 'X')]), /^Sent to 1 phone[\s\S]*not sent/i);
});
