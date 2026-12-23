import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { handleAiCheck } from '../../supabase/functions/_shared/ai/check.ts';
import { handleAiWorker } from '../../supabase/functions/_shared/ai/worker.ts';
import { createLogger, withRequestLog } from '../../supabase/functions/_shared/log.ts';
import { scrubServerEvent } from '../../supabase/functions/_shared/monitoring.ts';
import { handlePushDispatch } from '../../supabase/functions/_shared/push/handler.ts';
import { REPO_ROOT } from './local-stack.mjs';

// PL-9 box 4 (PRD 22.1, 23.2; 003 3.11): every Edge Function log line is built from named, checked fields, so no phone
// number, meal text or token can reach a log, and each line carries the request ID and, where there is one, the operation ID.

const PHONE = '+919876543210';
const BARE_PHONE = '9876543210';
const MEAL = 'two rotis with ghee and dal makhani';
const TOKEN = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJtZW1iZXIifQ.c2lnbmF0dXJlLXZhbHVl';
const PUSH_TOKEN = 'ExponentPushToken[abcdefghijklmnop]';
const SECRETS = [PHONE, BARE_PHONE, MEAL, 'rotis', TOKEN, 'eyJ', PUSH_TOKEN, 'ExponentPushToken'];
const POISON = `${PHONE} ${MEAL} ${TOKEN} ${PUSH_TOKEN}`;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const REQUEST_ID = '11111111-1111-4111-8111-111111111111';
const OPERATION_ID = '22222222-2222-4222-8222-222222222222';
const ANALYSIS_ID = '33333333-3333-4333-8333-333333333333';
const DISPATCH_ID = '44444444-4444-4444-8444-444444444444';

const bearer = (role) =>
  `Bearer h.${Buffer.from(JSON.stringify({ role })).toString('base64url')}.s`;
const post = (headers = {}, body = {}) =>
  new Request('http://local/fn', {
    method: 'POST',
    headers: { authorization: bearer('service_role'), ...headers },
    body: JSON.stringify(body),
  });

/** Everything written to any console stream while `run` runs. */
async function captured(run) {
  const lines = [];
  const restore = ['log', 'info', 'warn', 'error', 'debug'].map((name) => {
    const original = console[name];
    console[name] = (...args) => lines.push(args.map(String).join(' '));
    return () => (console[name] = original);
  });
  try {
    await run();
  } finally {
    restore.forEach((put) => put());
  }
  return lines;
}
const clean = (lines) => {
  for (const line of lines)
    for (const secret of SECRETS) assert.ok(!line.includes(secret), `"${secret}" in: ${line}`);
};
const parsed = (lines) => lines.map((line) => JSON.parse(line));

test('a log line holds only the named fields, and a value of the wrong shape is left out', () => {
  const lines = [];
  const log = createLogger('worker-v1', { write: (line) => lines.push(line) });
  log({
    event: 'ai.job',
    requestId: REQUEST_ID,
    operationId: POISON,
    jobId: PHONE,
    code: MEAL,
    outcome: TOKEN,
    status: BARE_PHONE,
    durationMs: 12.6,
    message: POISON,
    text: MEAL,
    authorization: TOKEN,
  });
  log({ event: MEAL, requestId: PUSH_TOKEN, code: 'PROVIDER_UNAVAILABLE', status: 503 });
  clean(lines);
  const [first, second] = parsed(lines);
  assert.deepEqual(Object.keys(first).sort(), ['durationMs', 'event', 'fn', 'requestId', 'time']);
  assert.equal(first.durationMs, 13);
  assert.equal(first.requestId, REQUEST_ID);
  assert.deepEqual(
    [second.event, second.code, second.status],
    ['unknown', 'PROVIDER_UNAVAILABLE', 503],
  );
  assert.equal(second.requestId, undefined);
});

test('a request is logged once with its IDs, and the response names the request ID', async () => {
  const lines = [];
  const serve = withRequestLog('worker-v1', async () => new Response('{}', { status: 201 }), {
    write: (line) => lines.push(line),
  });
  const response = await serve(
    post({ 'x-request-id': REQUEST_ID, 'x-operation-id': OPERATION_ID }, { note: POISON }),
  );
  assert.equal(response.headers.get('x-request-id'), REQUEST_ID);
  const [line] = parsed(lines);
  assert.equal(lines.length, 1);
  assert.deepEqual(
    [line.event, line.fn, line.requestId, line.operationId, line.status],
    ['request', 'worker-v1', REQUEST_ID, OPERATION_ID, 201],
  );
  assert.equal(typeof line.durationMs, 'number');
});

test('an ID that is not a UUID is never taken from the caller: a new request ID is made', async () => {
  const lines = [];
  const serve = withRequestLog('ai-check-v1', async () => new Response('{}'), {
    write: (line) => lines.push(line),
  });
  const response = await serve(post({ 'x-request-id': TOKEN, 'x-operation-id': BARE_PHONE }));
  clean(lines);
  const [line] = parsed(lines);
  assert.match(line.requestId, UUID);
  assert.equal(line.operationId, undefined);
  assert.equal(response.headers.get('x-request-id'), line.requestId);
});

test('a handler that throws is answered 500 and logged by code, never by its message', async () => {
  const reported = [];
  const lines = await captured(async () => {
    const serve = withRequestLog(
      'personal-image-url-v1',
      async () => {
        throw new Error(POISON);
      },
      { report: async (error) => reported.push(error) },
    );
    const response = await serve(post({ 'x-request-id': REQUEST_ID }));
    assert.equal(response.status, 500);
    assert.ok(!(await response.text()).includes('ghee'));
  });
  clean(lines);
  assert.equal(reported.length, 1);
  const [line] = parsed(lines);
  assert.deepEqual([line.code, line.status, line.requestId], ['UNHANDLED', 500, REQUEST_ID]);
});

test('a refusal is logged with its code, and nothing else from its body', async () => {
  const lines = [];
  const answer = (body, status) =>
    withRequestLog('push-dispatch-v1', async () => new Response(body, { status }), {
      write: (line) => lines.push(line),
    })(post());
  const refused = await answer(
    JSON.stringify({ code: 'PUSH_NOT_CONFIGURED', message: POISON }),
    503,
  );
  await answer(JSON.stringify({ code: POISON }), 400);
  await answer(POISON, 500);
  await answer(JSON.stringify({ code: 'READY' }), 200);
  clean(lines);
  assert.deepEqual(
    parsed(lines).map((line) => line.code),
    ['PUSH_NOT_CONFIGURED', undefined, undefined, undefined],
  );
  assert.equal((await refused.json()).code, 'PUSH_NOT_CONFIGURED', 'the body is still readable');
});

test('the worker logs each job under the request and operation ID, with a member text and a failing database around it', async () => {
  let claimed = 0;
  const rpc = async (name) => {
    if (name === 'ai_images_expired_v1') return [];
    if (name === 'ai_job_claim_v1')
      return claimed++
        ? []
        : [
            {
              analysisId: ANALYSIS_ID,
              dispatchId: DISPATCH_ID,
              operationId: OPERATION_ID,
              kind: 'text',
              text: POISON,
            },
          ];
    return { status: 'failed' };
  };
  const lines = await captured(async () => {
    const serve = withRequestLog('worker-v1', (request, log) =>
      handleAiWorker(request, {
        env: () => 'test',
        rpc,
        gateway: { analyse: async () => ({ ok: false, code: 'PROVIDER_UNAVAILABLE' }) },
        store: { read: async () => null, remove: async () => true },
        sleep: async () => undefined,
        log,
      }),
    );
    await serve(post({ 'x-request-id': REQUEST_ID }));
    const broken = withRequestLog('worker-v1', (request, log) =>
      handleAiWorker(request, {
        env: () => 'test',
        rpc: async () => {
          throw new Error(POISON);
        },
        gateway: { analyse: async () => ({ ok: false, code: 'PROVIDER_UNAVAILABLE' }) },
        store: { read: async () => null, remove: async () => true },
        log,
      }),
    );
    await broken(post({ 'x-request-id': REQUEST_ID }));
  });
  clean(lines);
  const events = parsed(lines);
  const job = events.find((line) => line.event === 'ai.job');
  assert.deepEqual(
    [job.requestId, job.operationId, job.jobId, job.outcome, job.code],
    [REQUEST_ID, OPERATION_ID, ANALYSIS_ID, 'failed', 'PROVIDER_UNAVAILABLE'],
  );
  assert.deepEqual(
    events.filter((line) => line.event === 'request').map((line) => line.status),
    [200, 500],
  );
  for (const line of events) assert.equal(line.requestId, REQUEST_ID);
});

test('push dispatch and the AI check log nothing from what they fail on', async () => {
  const lines = await captured(async () => {
    const push = withRequestLog('push-dispatch-v1', (request) =>
      handlePushDispatch(request, {
        env: (name) => ({ PUSH_TRANSPORT: 'expo', EXPO_PUSH_ACCESS_TOKEN: TOKEN })[name],
        rpc: async () => {
          throw new Error(POISON);
        },
      }),
    );
    assert.equal((await push(post({}, { note: POISON }))).status, 500);
    const check = withRequestLog('ai-check-v1', (request) =>
      handleAiCheck(request, {
        gateway: {
          analyse: async () => {
            throw new Error(POISON);
          },
        },
      }),
    );
    assert.equal((await check(post({}, { sample: 'text', note: POISON }))).status, 500);
  });
  clean(lines);
  assert.equal(lines.length, 2);
});

test('an error report to the monitor carries no phone number or push token either', () => {
  const event = scrubServerEvent({
    message: `send to ${PHONE} / ${BARE_PHONE} via ${PUSH_TOKEN}`,
    exception: { values: [{ value: `no route to ${PHONE} ${PUSH_TOKEN} ${TOKEN}` }] },
  });
  const sent = JSON.stringify(event);
  for (const secret of [PHONE, BARE_PHONE, PUSH_TOKEN, TOKEN])
    assert.ok(!sent.includes(secret), sent);
});

test('a phone number is removed however it is written, and longer numbers are left alone', () => {
  const written = [
    '9876543210',
    '98765 43210',
    '98765-43210',
    '09876543210',
    '098765 43210',
    '919876543210',
    '91 98765 43210',
    '+91 98765-43210',
  ];
  for (const phone of written) {
    const { message } = scrubServerEvent({ message: `call ${phone} now` });
    assert.equal(message, 'call [phone] now', phone);
  }
  const { message } = scrubServerEvent({ message: 'at 1798050169000 after 123456 ms' });
  assert.equal(message, 'at 1798050169000 after 123456 ms');
});

const FUNCTIONS = join(REPO_ROOT, 'supabase/functions');
const sources = readdirSync(FUNCTIONS, { recursive: true })
  .map(String)
  .filter((path) => path.endsWith('.ts'));

test('no Edge Function writes a log line except through the logger', () => {
  assert.ok(sources.length > 10);
  const writers = sources.filter((path) =>
    /\bconsole\s*(\?\.|[.[])|Deno\.(stdout|stderr)/.test(
      readFileSync(join(FUNCTIONS, path), 'utf8'),
    ),
  );
  assert.deepEqual(writers, [join('_shared', 'log.ts')]);
});

test('worker-v1 hands its request logger to the worker, so job lines carry the operation ID', () => {
  const text = readFileSync(join(FUNCTIONS, 'worker-v1', 'index.ts'), 'utf8');
  assert.match(text, /\(request, log\) => handleAiWorker\(request, \{[^}]*\blog\b[^}]*\}\)/);
});

test('every Edge Function serves through the request log, under its own name', () => {
  const served = readdirSync(FUNCTIONS).filter(
    (name) => name !== '_shared' && !name.startsWith('.'),
  );
  assert.ok(served.length >= 5);
  for (const name of served) {
    const text = readFileSync(join(FUNCTIONS, name, 'index.ts'), 'utf8');
    assert.match(text, new RegExp(`Deno\\.serve\\(\\s*withRequestLog\\(\\s*'${name}'`), name);
  }
});
