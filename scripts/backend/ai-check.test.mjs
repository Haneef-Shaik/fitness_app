import assert from 'node:assert/strict';
import { test } from 'node:test';
import { handleAiCheck } from '../../supabase/functions/_shared/ai/check.ts';
import { createAiGateway } from '../../supabase/functions/_shared/ai/gateway.ts';
import { AI_LIMITS, AI_MODEL } from '../../supabase/functions/_shared/ai/models.ts';
import { samplePhoto, sampleRequest } from '../../supabase/functions/_shared/ai/sample.ts';
import { testProvider } from '../../supabase/functions/_shared/ai/test-provider.ts';

// AI-1: the test provider, the built-in samples and the operator's check function, under Node with every outside port faked.

const DISPATCH = '11111111-2222-4333-8444-555555555555';

/** A ledger that records each call. `reserve` answers from `status`. */
function fakeLedger(status = 'reserved') {
  const calls = [];
  return {
    calls,
    reserve: async (entry) => (calls.push(['reserve', entry]), status),
    settle: async (entry) => void calls.push(['settle', entry]),
    release: async (dispatchId) => void calls.push(['release', { dispatchId }]),
  };
}
/** A provider that records each call. */
function fakeProvider(text = '{"ok":true}') {
  const calls = [];
  return {
    calls,
    name: 'test',
    checkModel: async (model) => (calls.push(['checkModel', model]), 'listed'),
    complete: async (request) => {
      calls.push(['complete', request]);
      const usage = { inputTokens: 1000, outputTokens: 200 };
      return { text, stopReason: 'end_turn', usage, requestId: 'req_1' };
    },
  };
}
const KEY = 'sk-test-canary-not-a-key';

// ---- the test provider and the operator check ----

test('the test provider answers both samples within their schemas, without a network', async () => {
  for (const kind of ['text', 'photo']) {
    const gateway = createAiGateway({ provider: testProvider(), ledger: fakeLedger() });
    const out = await gateway.analyse({ dispatchId: DISPATCH, ...(await sampleRequest(kind)) });
    assert.equal(out.ok, true, kind);
    assert.ok(out.costMicros > 0, kind);
  }
});

test('the photo sample is a synthetic PNG at the largest size a member photo is sent at', async () => {
  const picture = await samplePhoto();
  assert.equal(picture.mediaType, 'image/png');
  const bytes = Buffer.from(picture.data, 'base64');
  assert.deepEqual([...bytes.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  assert.deepEqual([bytes.readUInt32BE(16), bytes.readUInt32BE(20)], [2048, 1536]);
  assert.ok(picture.data.length <= AI_LIMITS.maxImageChars);
});

const bearer = (role) =>
  `Bearer x.${Buffer.from(JSON.stringify({ role })).toString('base64url')}.y`;
const checkRequest = (body, authorization = bearer('service_role'), method = 'POST') =>
  new Request('http://local/functions/v1/ai-check-v1', {
    method,
    headers: authorization ? { authorization } : {},
    ...(method === 'POST' ? { body: typeof body === 'string' ? body : JSON.stringify(body) } : {}),
  });

test('the check answers only an operator POST naming a sample, and sends only the built-in sample', async () => {
  const provider = fakeProvider('{"items":[]}');
  const ledger = fakeLedger();
  const gateway = createAiGateway({ provider, ledger });
  const call = async (request) => {
    const response = await handleAiCheck(request, { gateway });
    return [response.status, await response.json()];
  };
  assert.equal((await call(checkRequest(undefined, bearer('service_role'), 'GET')))[0], 405);
  for (const authorization of [null, bearer('authenticated'), bearer('anon'), 'Bearer nonsense'])
    assert.equal(
      (await call(checkRequest({ sample: 'text' }, authorization)))[0],
      401,
      String(authorization),
    );
  for (const body of ['nope', {}, { sample: 'video' }, { sample: ['text'] }, 'null'])
    assert.equal((await call(checkRequest(body)))[0], 400, JSON.stringify(body));
  assert.deepEqual([provider.calls.length, ledger.calls.length], [0, 0]);

  const [status, data] = await call(
    checkRequest({ sample: 'text', text: 'member words', dispatchId: DISPATCH }),
  );
  assert.equal(status, 200);
  assert.deepEqual(data, {
    sample: 'text',
    provider: 'test',
    model: AI_MODEL.id,
    usage: { inputTokens: 1000, outputTokens: 200 },
    costMicros: 8000,
  });
  const sent = provider.calls.find(([name]) => name === 'complete')[1];
  assert.ok(!sent.text.includes('member words'));
  assert.notEqual(ledger.calls[0][1].dispatchId, DISPATCH);
});

test('a refused or failed sample answers its code with an error status', async () => {
  for (const [status, ledgerStatus, code] of [
    [429, 'cap_exceeded', 'CAP_EXCEEDED'],
    [503, 'not_configured', 'CAP_NOT_CONFIGURED'],
  ]) {
    const response = await handleAiCheck(checkRequest({ sample: 'photo' }), {
      gateway: createAiGateway({ provider: fakeProvider(), ledger: fakeLedger(ledgerStatus) }),
    });
    assert.deepEqual([response.status, await response.json()], [status, { sample: 'photo', code }]);
  }
  const reported = [];
  const broken = await handleAiCheck(checkRequest({ sample: 'text' }), {
    gateway: { analyse: async () => Promise.reject(new Error(KEY)) },
    report: async (error) => void reported.push(error.message),
  });
  assert.equal(broken.status, 500);
  assert.ok(!JSON.stringify(await broken.json()).includes(KEY));
  assert.deepEqual(reported, ['ai check failed']);
});
