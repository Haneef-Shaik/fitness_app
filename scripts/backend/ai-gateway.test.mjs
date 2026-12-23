import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import Anthropic from '@anthropic-ai/sdk';
import {
  anthropicProvider,
  createAnthropicClient,
} from '../../supabase/functions/_shared/ai/anthropic.ts';
import { handleAiCheck } from '../../supabase/functions/_shared/ai/check.ts';
import { AiConfigError, loadAiConfig } from '../../supabase/functions/_shared/ai/config.ts';
import {
  createAiGateway,
  createAiGatewayFromEnv,
} from '../../supabase/functions/_shared/ai/gateway.ts';
import { rpcSpendLedger } from '../../supabase/functions/_shared/ai/ledger.ts';
import {
  AI_LIMITS,
  AI_MODEL,
  costMicros,
  maxCostMicros,
} from '../../supabase/functions/_shared/ai/models.ts';
import { ProviderError } from '../../supabase/functions/_shared/ai/provider.ts';
import { samplePhoto, sampleRequest } from '../../supabase/functions/_shared/ai/sample.ts';
import { testProvider } from '../../supabase/functions/_shared/ai/test-provider.ts';
import { REPO_ROOT } from './local-stack.mjs';

// AI-1 (PRD 10.3, 23.2; DEC-08): the AI gateway's configuration guard, model pin, spend reservation and provider adapter, run
// under Node with every outside port faked: no request leaves this process and no key exists. verify-ai.mjs proves the spend
// ledger itself, and the gateway over it, against a real database.

const HOSTED = 'https://abcdefghijklmnop.supabase.co';
const LOCAL = 'http://kong:8000';
const KEY = 'sk-test-canary-not-a-key';
const envOf = (values) => (name) => values[name];
const DISPATCH = '11111111-2222-4333-8444-555555555555';
const schema = {
  type: 'object',
  additionalProperties: false,
  required: ['ok'],
  properties: { ok: { type: 'boolean' } },
};
const parse = (value) => {
  if (typeof value?.ok !== 'boolean') throw new Error('bad');
  return value;
};
const textRequest = (extra = {}) => ({
  dispatchId: DISPATCH,
  kind: 'text',
  text: '2 eggs and 3 rotis',
  instructions: 'List the food.',
  schema,
  parse,
  ...extra,
});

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
/** A provider that records each call and answers from `answer`. */
function fakeProvider(answer = {}, listed = 'listed') {
  const calls = [];
  return {
    calls,
    name: 'test',
    checkModel: async (model) => {
      calls.push(['checkModel', model]);
      if (listed instanceof Error) throw listed;
      return listed;
    },
    complete: async (request) => {
      calls.push(['complete', request]);
      if (answer instanceof Error) throw answer;
      return {
        text: '{"ok":true}',
        stopReason: 'end_turn',
        usage: { inputTokens: 1000, outputTokens: 200 },
        requestId: 'req_1',
        ...answer,
      };
    },
  };
}
const completes = (provider) => provider.calls.filter(([name]) => name === 'complete').length;
const ledgerNames = (ledger) => ledger.calls.map(([name]) => name);

// ---- box 1: a deployed configuration refuses the test provider ----

test('a deployed configuration with the test provider refuses to start, before anything is reserved or fetched', () => {
  const ledger = fakeLedger();
  let loads = 0;
  assert.throws(
    () =>
      createAiGatewayFromEnv(envOf({ AI_PROVIDER: 'test', SUPABASE_URL: HOSTED }), {
        ledger,
        loadSdk: async () => ((loads += 1), Anthropic),
      }),
    (error) => error instanceof AiConfigError && error.code === 'TEST_PROVIDER_DEPLOYED',
  );
  assert.deepEqual([ledger.calls.length, loads], [0, 0]);
});

test('anything that is not a local stack address counts as deployed', () => {
  for (const url of [
    undefined,
    '',
    'not a url',
    HOSTED,
    'https://kong.example.com',
    'http://localhost.example.com:8000',
    'http://127.0.0.1.example.com',
    'http://evil.example/?u=http://127.0.0.1',
    'http://kong:8000@example.com',
    'http://10.0.0.5:8000',
    // A local host over TLS is not how the local stack is reached.
    'https://localhost:8000',
  ])
    assert.throws(
      () => loadAiConfig(envOf({ AI_PROVIDER: 'test', SUPABASE_URL: url })),
      { code: 'TEST_PROVIDER_DEPLOYED' },
      String(url),
    );
  for (const url of [
    LOCAL,
    'http://127.0.0.1:55321',
    'http://localhost:55321',
    'http://host.docker.internal:55321',
  ])
    assert.equal(
      loadAiConfig(envOf({ AI_PROVIDER: 'test', SUPABASE_URL: url })).provider,
      'test',
      url,
    );
});

test('there is no default and no fallback provider, locally or deployed', () => {
  for (const SUPABASE_URL of [LOCAL, HOSTED]) {
    assert.throws(() => loadAiConfig(envOf({ SUPABASE_URL })), { code: 'PROVIDER_NOT_SET' });
    for (const AI_PROVIDER of ['stub', 'Test', 'TEST', 'fake', ' test'])
      assert.throws(
        () => loadAiConfig(envOf({ SUPABASE_URL, AI_PROVIDER })),
        { code: 'PROVIDER_UNKNOWN' },
        AI_PROVIDER,
      );
    // A key alone never turns on a provider, and a missing key never falls back to the test provider.
    assert.throws(() => loadAiConfig(envOf({ SUPABASE_URL, AI_PROVIDER_API_KEY: KEY })), {
      code: 'PROVIDER_NOT_SET',
    });
    assert.throws(() => loadAiConfig(envOf({ SUPABASE_URL, AI_PROVIDER: 'anthropic' })), {
      code: 'KEY_NOT_SET',
    });
    assert.throws(
      () =>
        loadAiConfig(envOf({ SUPABASE_URL, AI_PROVIDER: 'anthropic', AI_PROVIDER_API_KEY: '  ' })),
      {
        code: 'KEY_NOT_SET',
      },
    );
  }
  const config = loadAiConfig(
    envOf({ SUPABASE_URL: HOSTED, AI_PROVIDER: 'anthropic', AI_PROVIDER_API_KEY: KEY }),
  );
  assert.equal(config.provider, 'anthropic');
});

test('a configuration error never quotes a value from the environment', () => {
  for (const values of [
    { AI_PROVIDER: KEY, SUPABASE_URL: HOSTED },
    { AI_PROVIDER: 'test', SUPABASE_URL: `https://${KEY}.supabase.co` },
  ]) {
    assert.throws(
      () => loadAiConfig(envOf(values)),
      (error) => !error.message.includes(KEY),
    );
  }
});

/** Imports the deployed function's entry with a stand-in Deno, as the Edge runtime would start it. */
async function boot(values, tag) {
  const served = [];
  globalThis.Deno = { env: { get: envOf(values) }, serve: (handler) => served.push(handler) };
  try {
    await import(`../../supabase/functions/ai-check-v1/index.ts?${tag}`);
    return { served };
  } catch (error) {
    return { served, error };
  } finally {
    delete globalThis.Deno;
  }
}

test('the deployed function entry refuses to start with the test provider and serves nothing', async () => {
  const refused = await boot({ AI_PROVIDER: 'test', SUPABASE_URL: HOSTED }, 'deployed-test');
  assert.equal(refused.error?.code, 'TEST_PROVIDER_DEPLOYED');
  assert.equal(refused.served.length, 0);
  const unset = await boot({ SUPABASE_URL: HOSTED }, 'deployed-unset');
  assert.equal(unset.error?.code, 'PROVIDER_NOT_SET');
  assert.equal(unset.served.length, 0);
  // The control: the same entry starts on a local stack, and with a real provider and its key when deployed.
  for (const [values, tag] of [
    [{ AI_PROVIDER: 'test', SUPABASE_URL: LOCAL }, 'local-test'],
    [{ AI_PROVIDER: 'anthropic', AI_PROVIDER_API_KEY: KEY, SUPABASE_URL: HOSTED }, 'deployed-real'],
  ]) {
    const started = await boot(values, tag);
    assert.equal(started.error, undefined, tag);
    assert.equal(started.served.length, 1, tag);
  }
});

// ---- box 2: the pinned model ----

test('the model is pinned by its full ID with the price of each token kind, and the environment cannot change it', () => {
  assert.equal(AI_MODEL.id, 'claude-opus-5-6');
  assert.deepEqual(
    [AI_MODEL.inputMicrosPerMTok, AI_MODEL.outputMicrosPerMTok],
    [4_000_000, 20_000_000],
  );
  assert.match(AI_MODEL.checkedOn, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(Object.isFrozen(AI_MODEL) && Object.isFrozen(AI_LIMITS));
  const config = loadAiConfig(
    envOf({
      AI_PROVIDER: 'anthropic',
      AI_PROVIDER_API_KEY: KEY,
      SUPABASE_URL: HOSTED,
      AI_MODEL: 'other-model',
    }),
  );
  assert.equal(config.model, AI_MODEL);
});

test('a cost is whole micro-USD rounded up, and the reservation is the dearest call the limits allow', () => {
  assert.equal(costMicros(AI_MODEL, { inputTokens: 1000, outputTokens: 200 }), 8000);
  assert.equal(
    costMicros(
      { inputMicrosPerMTok: 100_000, outputMicrosPerMTok: 500_000 },
      { inputTokens: 1, outputTokens: 1 },
    ),
    1,
  );
  assert.equal(costMicros(AI_MODEL, { inputTokens: 0, outputTokens: 0 }), 0);
  assert.equal(
    maxCostMicros(AI_MODEL),
    costMicros(AI_MODEL, {
      inputTokens: AI_LIMITS.maxInputTokens,
      outputTokens: AI_LIMITS.maxOutputTokens,
    }),
  );
});

test('the model is checked against the provider list once, and an unlisted model is never called or reserved for', async () => {
  const ledger = fakeLedger();
  const provider = fakeProvider();
  const gateway = createAiGateway({ provider, ledger });
  assert.equal((await gateway.analyse(textRequest())).ok, true);
  assert.equal((await gateway.analyse(textRequest())).ok, true);
  assert.deepEqual(
    provider.calls.filter(([name]) => name === 'checkModel'),
    [['checkModel', AI_MODEL.id]],
  );

  const unlisted = fakeProvider({}, 'missing');
  const untouched = fakeLedger();
  const refused = await createAiGateway({ provider: unlisted, ledger: untouched }).analyse(
    textRequest(),
  );
  assert.deepEqual(refused, { ok: false, code: 'MODEL_NOT_LISTED' });
  assert.deepEqual([completes(unlisted), untouched.calls.length], [0, 0]);
});

test('a model check that could not run refuses the call and is tried again, never taken as listed', async () => {
  const ledger = fakeLedger();
  const provider = fakeProvider({}, new ProviderError('PROVIDER_UNAVAILABLE', 'unknown'));
  const gateway = createAiGateway({ provider, ledger });
  assert.deepEqual(await gateway.analyse(textRequest()), {
    ok: false,
    code: 'PROVIDER_UNAVAILABLE',
  });
  assert.deepEqual(await gateway.analyse(textRequest()), {
    ok: false,
    code: 'PROVIDER_UNAVAILABLE',
  });
  assert.deepEqual([provider.calls.length, ledger.calls.length], [2, 0]);
});

// ---- box 2: the spend cap ----

test('the provider is asked for the pinned model, with no more output than was reserved for', async () => {
  const provider = fakeProvider();
  await createAiGateway({ provider, ledger: fakeLedger() }).analyse(textRequest());
  const sent = provider.calls.find(([name]) => name === 'complete')[1];
  assert.deepEqual([sent.model, sent.maxOutputTokens], ['claude-opus-5-6', 4_000]);
});

test('one call reserves 160,000 micro-USD, and the input limits fit inside what that pays for', () => {
  assert.equal(maxCostMicros(AI_MODEL), 160_000);
  // Characters at one token each, with room for a picture's tokens (under 5,000).
  const { maxTextChars, maxInstructionChars, maxSchemaChars, maxInputTokens } = AI_LIMITS;
  assert.ok(maxTextChars + maxInstructionChars + maxSchemaChars + 5_000 <= maxInputTokens);
  assert.equal(maxTextChars, 2_000, 'PRD: AI text is at most 2,000 characters');
});

test('the worst-case cost is reserved before the call and the real cost settled after it', async () => {
  const ledger = fakeLedger();
  const provider = fakeProvider();
  const order = [];
  const gateway = createAiGateway({
    ledger: {
      ...ledger,
      reserve: async (entry) => (order.push('reserve'), ledger.reserve(entry)),
    },
    provider: {
      ...provider,
      complete: async (r) => (order.push('complete'), provider.complete(r)),
    },
  });
  const out = await gateway.analyse(textRequest());
  assert.deepEqual(order, ['reserve', 'complete']);
  assert.deepEqual(ledger.calls[0], [
    'reserve',
    { dispatchId: DISPATCH, model: AI_MODEL.id, kind: 'text', micros: maxCostMicros(AI_MODEL) },
  ]);
  assert.deepEqual(ledger.calls[1], [
    'settle',
    {
      dispatchId: DISPATCH,
      micros: 8000,
      inputTokens: 1000,
      outputTokens: 200,
      requestId: 'req_1',
    },
  ]);
  assert.deepEqual(out, {
    ok: true,
    output: { ok: true },
    provider: 'test',
    model: AI_MODEL.id,
    usage: { inputTokens: 1000, outputTokens: 200 },
    costMicros: 8000,
  });
});

test('no refused reservation reaches the provider', async () => {
  for (const [status, code] of [
    ['cap_exceeded', 'CAP_EXCEEDED'],
    ['not_configured', 'CAP_NOT_CONFIGURED'],
    ['duplicate', 'DUPLICATE_DISPATCH'],
    ['anything else', 'LEDGER_UNAVAILABLE'],
  ]) {
    const provider = fakeProvider();
    const ledger = fakeLedger(status);
    const out = await createAiGateway({ provider, ledger }).analyse(textRequest());
    assert.deepEqual(out, { ok: false, code }, status);
    assert.deepEqual([completes(provider), ledgerNames(ledger)], [0, ['reserve']], status);
  }
  const provider = fakeProvider();
  const ledger = { ...fakeLedger(), reserve: async () => Promise.reject(new Error('down')) };
  assert.deepEqual(await createAiGateway({ provider, ledger }).analyse(textRequest()), {
    ok: false,
    code: 'LEDGER_UNAVAILABLE',
  });
  assert.equal(completes(provider), 0);
});

test('a request the provider refused unbilled is released; one that may have been billed keeps its reservation', async () => {
  for (const [error, code, final] of [
    [new ProviderError('PROVIDER_REJECTED', 'no'), 'PROVIDER_REJECTED', ['release']],
    [new ProviderError('PROVIDER_UNAVAILABLE', 'no'), 'PROVIDER_UNAVAILABLE', ['release']],
    [new ProviderError('PROVIDER_UNAVAILABLE', 'unknown'), 'PROVIDER_UNAVAILABLE', []],
    // An error the adapter did not classify is treated as possibly billed.
    [new Error('socket hang up'), 'PROVIDER_UNAVAILABLE', []],
  ]) {
    const ledger = fakeLedger();
    const out = await createAiGateway({ provider: fakeProvider(error), ledger }).analyse(
      textRequest(),
    );
    assert.deepEqual(out, { ok: false, code }, error.message);
    assert.deepEqual(ledgerNames(ledger), ['reserve', ...final], error.message);
  }
});

test('an answer that cannot be used is a typed failure that is still charged', async () => {
  for (const [answer, code] of [
    [{ stopReason: 'refusal', text: '' }, 'PROVIDER_REFUSED'],
    [{ stopReason: 'max_tokens', text: '{"ok":' }, 'OUTPUT_TRUNCATED'],
    [{ stopReason: 'schema_enforcement_failed' }, 'OUTPUT_INVALID'],
    [{ stopReason: null }, 'OUTPUT_INVALID'],
    [{ text: 'not json' }, 'OUTPUT_INVALID'],
    [{ text: '{"ok":"yes"}' }, 'OUTPUT_INVALID'],
    [{ text: '' }, 'OUTPUT_INVALID'],
  ]) {
    const ledger = fakeLedger();
    const out = await createAiGateway({ provider: fakeProvider(answer), ledger }).analyse(
      textRequest(),
    );
    assert.deepEqual(out, { ok: false, code, costMicros: 8000 }, JSON.stringify(answer));
    assert.deepEqual(ledgerNames(ledger), ['reserve', 'settle'], code);
  }
});

test('a usage the gateway cannot count is not settled, so the whole reservation stays charged', async () => {
  for (const usage of [
    { inputTokens: NaN, outputTokens: 1 },
    { inputTokens: 1, outputTokens: -1 },
  ]) {
    const ledger = fakeLedger();
    const out = await createAiGateway({ provider: fakeProvider({ usage }), ledger }).analyse(
      textRequest(),
    );
    assert.deepEqual([out.ok, out.costMicros], [true, maxCostMicros(AI_MODEL)]);
    assert.deepEqual(ledgerNames(ledger), ['reserve']);
  }
});

test('a settlement that fails keeps the reservation, returns the answer and is reported without details', async () => {
  const reported = [];
  const ledger = { ...fakeLedger(), settle: async () => Promise.reject(new Error(`row ${KEY}`)) };
  const out = await createAiGateway({
    provider: fakeProvider(),
    ledger,
    report: async (error) => void reported.push(error.message),
  }).analyse(textRequest());
  assert.equal(out.ok, true);
  assert.deepEqual(reported, ['ai gateway: a settlement was not recorded']);
});

test('input outside the limits is refused before anything is checked, reserved or sent', async () => {
  const image = { mediaType: 'image/jpeg', data: 'AAAA' };
  const bad = {
    'no text': textRequest({ text: undefined }),
    'blank text': textRequest({ text: '   ' }),
    'text over 2000 characters': textRequest({ text: 'a'.repeat(AI_LIMITS.maxTextChars + 1) }),
    'a picture with a text request': textRequest({ image }),
    'a photo request with no picture': textRequest({ kind: 'photo', text: undefined }),
    'a photo request with text': textRequest({ kind: 'photo', image }),
    'an unknown picture type': textRequest({
      kind: 'photo',
      text: undefined,
      image: { mediaType: 'image/heic', data: 'AAAA' },
    }),
    'a picture that is not base64': textRequest({
      kind: 'photo',
      text: undefined,
      image: { ...image, data: 'http://x' },
    }),
    'a picture too large': textRequest({
      kind: 'photo',
      text: undefined,
      image: { ...image, data: 'A'.repeat(AI_LIMITS.maxImageChars + 4) },
    }),
    'an unknown kind': textRequest({ kind: 'audio' }),
    'no dispatch ID': textRequest({ dispatchId: 'x' }),
    'long instructions': textRequest({
      instructions: 'a'.repeat(AI_LIMITS.maxInstructionChars + 1),
    }),
    'a large schema': textRequest({
      schema: { type: 'object', description: 'a'.repeat(AI_LIMITS.maxSchemaChars) },
    }),
  };
  for (const [what, request] of Object.entries(bad)) {
    const provider = fakeProvider();
    const ledger = fakeLedger();
    assert.deepEqual(
      await createAiGateway({ provider, ledger }).analyse(request),
      { ok: false, code: 'INVALID_REQUEST' },
      what,
    );
    assert.deepEqual([provider.calls.length, ledger.calls.length], [0, 0], what);
  }
  const atLimit = textRequest({ text: 'a'.repeat(AI_LIMITS.maxTextChars) });
  assert.equal(
    (await createAiGateway({ provider: fakeProvider(), ledger: fakeLedger() }).analyse(atLimit)).ok,
    true,
  );
});

test('the ledger port calls the service RPCs and passes on only the status', async () => {
  const calls = [];
  const ledger = rpcSpendLedger(
    async (name, args) => (calls.push([name, args]), { status: 'reserved' }),
  );
  assert.equal(
    await ledger.reserve({ dispatchId: DISPATCH, model: AI_MODEL.id, kind: 'photo', micros: 5 }),
    'reserved',
  );
  await ledger.release(DISPATCH);
  assert.deepEqual(calls, [
    [
      'ai_spend_reserve_v1',
      { p_dispatch: DISPATCH, p_model: AI_MODEL.id, p_kind: 'photo', p_micros: 5 },
    ],
    ['ai_spend_release_v1', { p_dispatch: DISPATCH }],
  ]);
  const failing = rpcSpendLedger(async () => ({ status: 'unknown' }));
  await assert.rejects(
    failing.settle({ dispatchId: DISPATCH, micros: 1, inputTokens: 1, outputTokens: 1 }),
    /not recorded/,
  );
});

// ---- the Anthropic adapter, over the real SDK with a fake fetch ----

test('the deployed function loads the same SDK version these tests run', () => {
  const pinned = JSON.parse(readFileSync(join(REPO_ROOT, 'package.json'), 'utf8')).devDependencies[
    '@anthropic-ai/sdk'
  ];
  assert.match(pinned, /^\d+\.\d+\.\d+$/);
  for (const file of ['ai-check-v1/index.ts', '_shared/ai/anthropic.ts']) {
    const source = readFileSync(join(REPO_ROOT, 'supabase/functions', file), 'utf8');
    const versions = [...source.matchAll(/npm:@anthropic-ai\/sdk@([^'"]+)/g)].map((m) => m[1]);
    assert.deepEqual(versions, [pinned], file);
  }
});

/** A fetch that records each request and answers from `reply(url, body)`. */
function fakeFetch(reply) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ url: String(url), method: init.method, headers: new Headers(init.headers), body });
    const out = await reply(String(url), body);
    if (out instanceof Error) throw out;
    return new Response(JSON.stringify(out.body), {
      status: out.status ?? 200,
      headers: { 'content-type': 'application/json', 'request-id': 'req_abc' },
    });
  };
  return { fetchImpl, calls };
}
const message = (extra = {}) => ({
  id: 'msg_1',
  type: 'message',
  role: 'assistant',
  model: AI_MODEL.id,
  content: [
    { type: 'thinking', thinking: '', signature: 's' },
    { type: 'text', text: '{"ok":true}' },
  ],
  stop_reason: 'end_turn',
  usage: {
    input_tokens: 900,
    output_tokens: 50,
    cache_read_input_tokens: 60,
    cache_creation_input_tokens: 40,
  },
  ...extra,
});
const adapter = (reply) => {
  const http = fakeFetch(reply);
  return {
    ...http,
    provider: anthropicProvider(createAnthropicClient(Anthropic, KEY, http.fetchImpl)),
  };
};
const completeRequest = (extra = {}) => ({
  model: AI_MODEL.id,
  maxOutputTokens: AI_LIMITS.maxOutputTokens,
  instructions: 'List the food.',
  schema,
  text: '2 eggs',
  ...extra,
});

test('the adapter asks for the pinned model with a schema, once, at the fixed address, whatever the environment says', async () => {
  const before = { base: process.env.ANTHROPIC_BASE_URL, token: process.env.ANTHROPIC_AUTH_TOKEN };
  process.env.ANTHROPIC_BASE_URL = 'https://stub.example';
  process.env.ANTHROPIC_AUTH_TOKEN = 'other';
  try {
    const { provider, calls } = adapter(() => ({ body: message() }));
    const out = await provider.complete(
      completeRequest({ image: { mediaType: 'image/png', data: 'AAAA' } }),
    );
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'https://api.anthropic.com/v1/messages');
    // API version 2026-10-21 carries the key as a bearer token; ANTHROPIC_AUTH_TOKEN ('other') is not used.
    assert.equal(calls[0].headers.get('authorization'), `Bearer ${KEY}`);
    assert.deepEqual(calls[0].body, {
      model: AI_MODEL.id,
      max_tokens: AI_LIMITS.maxOutputTokens,
      system: 'List the food.',
      output_config: { effort: 'low', format: { type: 'json_schema', schema } },
      messages: [
        {
          role: 'user',
          content: [
            { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAAA' } },
            { type: 'text', text: '2 eggs' },
          ],
        },
      ],
    });
    assert.deepEqual(out, {
      text: '{"ok":true}',
      stopReason: 'end_turn',
      usage: { inputTokens: 1000, outputTokens: 50 },
      requestId: 'req_abc',
    });
  } finally {
    for (const [name, value] of [
      ['ANTHROPIC_BASE_URL', before.base],
      ['ANTHROPIC_AUTH_TOKEN', before.token],
    ])
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
  }
});

test('a provider error is classified as billed or not, is not retried and never carries the answer or the input', async () => {
  for (const [status, code, billed] of [
    [400, 'PROVIDER_REJECTED', 'no'],
    [401, 'PROVIDER_REJECTED', 'no'],
    [404, 'PROVIDER_REJECTED', 'no'],
    [413, 'PROVIDER_REJECTED', 'no'],
    [429, 'PROVIDER_UNAVAILABLE', 'no'],
    [408, 'PROVIDER_UNAVAILABLE', 'unknown'],
    [409, 'PROVIDER_UNAVAILABLE', 'unknown'],
    [500, 'PROVIDER_UNAVAILABLE', 'unknown'],
    [529, 'PROVIDER_UNAVAILABLE', 'unknown'],
  ]) {
    const { provider, calls } = adapter(() => ({
      status,
      body: { type: 'error', error: { type: 'x', message: `echo 2 eggs ${KEY}` } },
    }));
    await assert.rejects(provider.complete(completeRequest()), (error) => {
      assert.ok(error instanceof ProviderError);
      assert.deepEqual([error.code, error.billed], [code, billed], String(status));
      assert.ok(!error.message.includes('eggs') && !error.message.includes(KEY), error.message);
      assert.equal(error.cause, undefined);
      return true;
    });
    assert.equal(calls.length, 1, `${status} retried`);
  }
  const dropped = adapter(() => new Error('socket hang up'));
  await assert.rejects(dropped.provider.complete(completeRequest()), {
    code: 'PROVIDER_UNAVAILABLE',
    billed: 'unknown',
  });
  assert.equal(dropped.calls.length, 1);
});

test('the client neither retries, logs, traces nor waits without end, whatever the environment says', () => {
  const before = {
    log: process.env.ANTHROPIC_LOG,
    mode: process.env.ANTHROPIC_OPEN_TELEMETRY_TRACES_CONTENT_MODE,
  };
  process.env.ANTHROPIC_LOG = 'debug';
  process.env.ANTHROPIC_OPEN_TELEMETRY_TRACES_CONTENT_MODE = 'content';
  try {
    const client = createAnthropicClient(Anthropic, KEY);
    assert.deepEqual([client.maxRetries, client.logLevel, client.timeout], [0, 'off', 60_000]);
    assert.equal(client.openTelemetry.traces.enabled, false);
  } finally {
    for (const [name, value] of [
      ['ANTHROPIC_LOG', before.log],
      ['ANTHROPIC_OPEN_TELEMETRY_TRACES_CONTENT_MODE', before.mode],
    ])
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
  }
});

test('an SDK that could not load is loaded again on the next call', async () => {
  const http = fakeFetch((url) =>
    url.includes('/v1/models/')
      ? { body: { type: 'model', id: AI_MODEL.id } }
      : { body: message() },
  );
  let loads = 0;
  const gateway = createAiGatewayFromEnv(
    envOf({ AI_PROVIDER: 'anthropic', AI_PROVIDER_API_KEY: KEY, SUPABASE_URL: HOSTED }),
    {
      ledger: fakeLedger(),
      loadSdk: async () => {
        loads += 1;
        if (loads === 1) throw new Error('registry down');
        return Anthropic;
      },
      fetchImpl: http.fetchImpl,
    },
  );
  assert.deepEqual(await gateway.analyse(textRequest()), {
    ok: false,
    code: 'PROVIDER_UNAVAILABLE',
  });
  assert.equal((await gateway.analyse(textRequest())).ok, true);
  assert.equal(loads, 2);
});

test('the model check reads the provider model list entry, and only a 404 means the model is not listed', async () => {
  const listed = adapter(() => ({
    body: { type: 'model', id: AI_MODEL.id, display_name: 'x', created_at: 'y' },
  }));
  assert.equal(await listed.provider.checkModel(AI_MODEL.id), 'listed');
  assert.deepEqual(
    listed.calls.map((c) => [c.method, c.url]),
    [['GET', `https://api.anthropic.com/v1/models/${AI_MODEL.id}`]],
  );
  const other = adapter(() => ({ body: { type: 'model', id: 'another-model' } }));
  assert.equal(await other.provider.checkModel(AI_MODEL.id), 'missing');
  const gone = adapter(() => ({
    status: 404,
    body: { type: 'error', error: { type: 'not_found_error' } },
  }));
  assert.equal(await gone.provider.checkModel(AI_MODEL.id), 'missing');
  for (const status of [401, 429, 500]) {
    const failing = adapter(() => ({ status, body: { type: 'error', error: { type: 'x' } } }));
    await assert.rejects(failing.provider.checkModel(AI_MODEL.id), ProviderError, String(status));
  }
});

test('the real provider loads its SDK only when a call needs it, and goes through the same reservation', async () => {
  const http = fakeFetch((url) =>
    url.includes('/v1/models/')
      ? { body: { type: 'model', id: AI_MODEL.id } }
      : { body: message() },
  );
  let loads = 0;
  const ledger = fakeLedger();
  const gateway = createAiGatewayFromEnv(
    envOf({ AI_PROVIDER: 'anthropic', AI_PROVIDER_API_KEY: KEY, SUPABASE_URL: HOSTED }),
    { ledger, loadSdk: async () => ((loads += 1), Anthropic), fetchImpl: http.fetchImpl },
  );
  assert.equal(loads, 0);
  const out = await gateway.analyse(textRequest());
  assert.equal(out.ok, true);
  assert.equal(out.provider, 'anthropic');
  assert.equal(loads, 1);
  assert.deepEqual(ledgerNames(ledger), ['reserve', 'settle']);
  assert.equal(http.calls.length, 2);
});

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
  const provider = fakeProvider({ text: '{"items":[]}' });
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
