import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { aiModelOutputSchema } from '../../packages/domain/src/foodAi.ts';
import { createAiGateway } from '../../supabase/functions/_shared/ai/gateway.ts';
import { AI_LIMITS, AI_MODEL, maxCostMicros } from '../../supabase/functions/_shared/ai/models.ts';
import {
  FOOD_INSTRUCTIONS,
  FOOD_SCHEMA,
  parseProposal,
  PROMPT_VERSION,
} from '../../supabase/functions/_shared/ai/proposal.ts';
import { testProvider } from '../../supabase/functions/_shared/ai/test-provider.ts';
import {
  handleAiWorker,
  imageSize,
  memberInputAllowed,
  workerLedger,
} from '../../supabase/functions/_shared/ai/worker.ts';
import { REPO_ROOT } from './local-stack.mjs';

// AI-3: worker-v1 with every outside port faked (the database, storage and the clock). The provider is the local test
// provider, or a spy where a test must count calls. verify-ai-jobs.mjs proves the same paths on a real database.

const serviceKey = `x.${Buffer.from(JSON.stringify({ role: 'service_role' })).toString('base64url')}.y`;
const request = (method = 'POST', token = serviceKey) =>
  new Request('http://local/worker-v1', {
    method,
    headers: { authorization: `Bearer ${token}` },
  });
const envOf = (values) => (name) => values[name];
const LOCAL = envOf({ AI_PROVIDER: 'test' });
const DISPATCH = '11111111-2222-4333-8444-555555555555';
const textJob = (text = '2 eggs and 1 roti', extra = {}) => ({
  analysisId: '22222222-2222-4333-8444-555555555555',
  dispatchId: DISPATCH,
  kind: 'text',
  text,
  objectPath: null,
  contentType: null,
  ...extra,
});

/** A database that hands out `jobs` once and records every RPC. */
function fakeDatabase({ jobs = [textJob()], dispatch = 'reserved', finish, expired = [] } = {}) {
  const calls = [];
  const queue = [...jobs];
  const rpc = async (name, args) => {
    calls.push([name, args]);
    if (name === 'ai_job_claim_v1') return queue.length ? [queue.shift()] : [];
    if (name === 'ai_dispatch_v1') return { status: dispatch };
    if (name === 'ai_finish_v1')
      return finish ? finish(args, queue) : { status: args.p_report.outcome };
    if (name === 'ai_images_expired_v1') return expired.splice(0);
    if (name === 'ai_spend_settle_v1') return { status: 'settled' };
    if (name === 'ai_spend_release_v1') return { status: 'released' };
    return { status: 'deleted' };
  };
  return {
    rpc,
    calls,
    reports: () => calls.filter(([n]) => n === 'ai_finish_v1').map(([, a]) => a.p_report),
  };
}

/** The test provider, counting what reaches it. */
function spyProvider(name = 'test') {
  const inner = testProvider();
  const seen = [];
  return {
    seen,
    provider: {
      name,
      checkModel: async (m) => (seen.push('check'), inner.checkModel(m)),
      complete: async (r) => (seen.push('complete'), inner.complete(r)),
    },
  };
}

async function run(db, { provider = testProvider(), env = LOCAL, store, sleeps = [] } = {}) {
  const gateway = createAiGateway({ provider, ledger: workerLedger(db.rpc) });
  const response = await handleAiWorker(request(), {
    env,
    rpc: db.rpc,
    gateway,
    store: store ?? { read: async () => null, remove: async () => true },
    sleep: async (ms) => void sleeps.push(ms),
  });
  return { status: response.status, body: await response.json() };
}

test('only a service-role POST runs the worker; anyone else claims nothing', async () => {
  const db = fakeDatabase();
  const gateway = createAiGateway({ provider: testProvider(), ledger: workerLedger(db.rpc) });
  const anon = `x.${Buffer.from(JSON.stringify({ role: 'authenticated' })).toString('base64url')}.y`;
  for (const [req, status] of [
    [request('GET'), 405],
    [request('POST', anon), 401],
    [request('POST', 'nothing'), 401],
  ]) {
    const response = await handleAiWorker(req, { env: LOCAL, rpc: db.rpc, gateway, store: {} });
    assert.equal(response.status, status);
  }
  assert.deepEqual(db.calls, []);
});

test('a described meal is dispatched once, settled and reported ready with the raw answer', async () => {
  const db = fakeDatabase();
  const { status, body } = await run(db);
  assert.equal(status, 200);
  assert.equal(body.ready, 1);
  const dispatched = db.calls.filter(([n]) => n === 'ai_dispatch_v1');
  assert.deepEqual(
    dispatched.map(([, a]) => a),
    [{ p_dispatch: DISPATCH, p_model: AI_MODEL.id, p_micros: maxCostMicros(AI_MODEL) }],
  );
  assert.equal(db.calls.filter(([n]) => n === 'ai_spend_settle_v1').length, 1);
  const [report] = db.reports();
  assert.equal(report.outcome, 'ready');
  assert.equal(report.model, AI_MODEL.id);
  assert.equal(report.promptVersion, PROMPT_VERSION);
  assert.ok(report.costMicros > 0);
  assert.deepEqual(JSON.parse(report.raw).items, report.items);
  assert.ok(report.items.length >= 2);
  // The order is what makes it safe: claim, commit the dispatch, call, then report.
  const order = db.calls.map(([n]) => n);
  assert.ok(order.indexOf('ai_dispatch_v1') < order.indexOf('ai_spend_settle_v1'));
  assert.ok(order.indexOf('ai_spend_settle_v1') < order.indexOf('ai_finish_v1'));
});

test('member input never reaches a real provider until DEC-08 is approved', async () => {
  const blocked = spyProvider('anthropic');
  const db = fakeDatabase();
  await run(db, { provider: blocked.provider, env: envOf({ AI_PROVIDER: 'anthropic' }) });
  assert.deepEqual(blocked.seen, [], 'no call of any kind');
  assert.equal(db.calls.filter(([n]) => n === 'ai_dispatch_v1').length, 0);
  assert.deepEqual(
    db.reports().map(({ worker, ...report }) => [typeof worker, report]),
    [
      [
        'string',
        { outcome: 'failed', code: 'PROVIDER_NOT_APPROVED', retryable: false, costMicros: 0 },
      ],
    ],
  );
  assert.equal(memberInputAllowed(envOf({ AI_PROVIDER: 'anthropic' })), false);
  assert.equal(memberInputAllowed(envOf({})), false);
  assert.equal(
    memberInputAllowed(envOf({ AI_PROVIDER: 'anthropic', AI_MEMBER_INPUT_APPROVED: 'yes' })),
    false,
  );
  const approved = spyProvider('anthropic');
  await run(fakeDatabase(), {
    provider: approved.provider,
    env: envOf({ AI_PROVIDER: 'anthropic', AI_MEMBER_INPUT_APPROVED: 'DEC-08' }),
  });
  assert.deepEqual(approved.seen, ['check', 'complete']);
});

test('each provider failure is reported with its code, and only transient ones may be retried', async () => {
  for (const [marker, code, retryable] of [
    ['test:malformed', 'OUTPUT_INVALID', false],
    ['test:wrong-shape', 'OUTPUT_INVALID', false],
    ['test:truncated', 'OUTPUT_TRUNCATED', false],
    ['test:refusal', 'PROVIDER_REFUSED', false],
    ['test:not-food', 'NOT_FOOD', false],
    ['test:timeout', 'PROVIDER_UNAVAILABLE', true],
    ['test:busy', 'PROVIDER_UNAVAILABLE', true],
  ]) {
    const db = fakeDatabase({ jobs: [textJob(`lunch ${marker}`)] });
    await run(db);
    const [report] = db.reports();
    assert.deepEqual(
      [report.outcome, report.code, report.retryable],
      ['failed', code, retryable],
      marker,
    );
    assert.equal(report.raw, undefined, 'a rejected answer is not stored');
  }
});

test('a certainly unbilled failure releases its reservation; a timeout keeps it', async () => {
  const busy = fakeDatabase({ jobs: [textJob('test:busy')] });
  await run(busy);
  assert.equal(busy.calls.filter(([n]) => n === 'ai_spend_release_v1').length, 1);
  const timeout = fakeDatabase({ jobs: [textJob('test:timeout')] });
  await run(timeout);
  assert.equal(timeout.calls.filter(([n]) => n === 'ai_spend_release_v1').length, 0);
});

test('without a committed dispatch there is no provider call, and a duplicate is left to its owner', async () => {
  for (const [answer, reports] of [
    ['blocked', 1],
    ['closed', 1],
    ['mismatch', 1],
    ['duplicate', 0],
  ]) {
    const spy = spyProvider();
    const db = fakeDatabase({ dispatch: answer });
    await run(db, { provider: spy.provider });
    assert.deepEqual(spy.seen, ['check'], answer);
    assert.equal(db.reports().length, reports, answer);
  }
});

test('a short retry is waited for and claimed again; a long one is left to the tick', async () => {
  const retry = (seconds) => (args, queue) => {
    if (args.p_report.outcome !== 'failed') return { status: 'ready' };
    queue.push(textJob('2 eggs', { dispatchId: '33333333-2222-4333-8444-555555555555' }));
    return { status: 'retry', delaySeconds: seconds };
  };
  const sleeps = [];
  const short = fakeDatabase({ jobs: [textJob('test:busy')], finish: retry(5) });
  const { body } = await run(short, { sleeps });
  assert.deepEqual(sleeps, [5_500]);
  assert.deepEqual([body.retried, body.ready], [1, 1]);
  const long = fakeDatabase({ jobs: [textJob('test:busy')], finish: retry(120) });
  const waited = [];
  await run(long, { sleeps: waited });
  assert.deepEqual(waited, []);
});

const jpeg = (width, height) =>
  Uint8Array.from([
    0xff,
    0xd8,
    0xff,
    0xc0,
    0x00,
    0x0b,
    0x08,
    height >> 8,
    height & 0xff,
    width >> 8,
    width & 0xff,
    0x01,
    0x01,
    0x11,
    0x00,
    0xff,
    0xda,
    0x00,
    0x02,
    0xff,
    0xd9,
  ]);
const png = (width, height) => {
  const out = new Uint8Array(33);
  out.set([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82]);
  new DataView(out.buffer).setUint32(16, width);
  new DataView(out.buffer).setUint32(20, height);
  return out;
};
const photoJob = () =>
  textJob(null, { kind: 'photo', objectPath: 'owner/asset', contentType: 'image/jpeg' });

test('a photo is sent only when it reads as its type and is at most 2048 px', async () => {
  assert.deepEqual(imageSize(jpeg(2048, 1536), 'image/jpeg'), { width: 2048, height: 1536 });
  assert.deepEqual(imageSize(png(640, 480), 'image/png'), { width: 640, height: 480 });
  assert.equal(imageSize(png(640, 480), 'image/jpeg'), null);
  assert.equal(imageSize(new Uint8Array([0xff, 0xd8]), 'image/jpeg'), null);
  for (const [bytes, expected] of [
    [jpeg(2048, 1536), ['ready', undefined]],
    [jpeg(2049, 10), ['failed', 'IMAGE_TOO_LARGE']],
    [jpeg(10, 4000), ['failed', 'IMAGE_TOO_LARGE']],
    [new Uint8Array([1, 2, 3]), ['failed', 'IMAGE_UNSUPPORTED']],
    [null, ['failed', 'IMAGE_UNAVAILABLE']],
  ]) {
    const spy = spyProvider();
    const db = fakeDatabase({ jobs: [photoJob()] });
    await run(db, {
      provider: spy.provider,
      store: { read: async () => bytes, remove: async () => true },
    });
    const [report] = db.reports();
    assert.deepEqual([report.outcome, report.code], expected);
    assert.equal(spy.seen.includes('complete'), expected[0] === 'ready');
  }
});

test('expired photos are removed from storage before they are confirmed gone', async () => {
  const removed = [];
  const db = fakeDatabase({
    jobs: [],
    expired: [
      { assetId: 'a', objectPath: 'o/a' },
      { assetId: 'b', objectPath: 'o/b' },
    ],
  });
  const store = { read: async () => null, remove: async (p) => (removed.push(p), p === 'o/a') };
  const { body } = await run(db, { store });
  assert.deepEqual(removed, ['o/a', 'o/b']);
  assert.equal(body.purged, 1);
  assert.deepEqual(
    db.calls.filter(([n]) => n === 'ai_image_purged_v1').map(([, a]) => a.p_asset_id),
    ['a'],
  );
});

test('a database failure answers without its details and is reported', async () => {
  const reports = [];
  const gateway = createAiGateway({
    provider: testProvider(),
    ledger: workerLedger(async () => ({})),
  });
  const response = await handleAiWorker(request(), {
    env: LOCAL,
    rpc: async () => {
      throw new Error('row (member text) violates');
    },
    gateway,
    store: {},
    report: async (e) => reports.push(e.message),
  });
  assert.equal(response.status, 500);
  assert.equal((await response.text()).includes('member text'), false);
  assert.deepEqual(reports, ['ai worker failed']);
});

const nutrients = { kcal: 10, protein: 1, carbs: 1, fat: 1, fibre: null };
const item = {
  name: 'egg',
  quantity: 2,
  unit: 'piece',
  nutrients,
  confidence: 0.9,
  assumptions: [],
};

test("the worker's parser accepts exactly what the contract accepts", () => {
  const answer = (items) => ({ isFood: true, items });
  const cases = [
    answer([item]),
    answer([]),
    { isFood: false, items: [] },
    answer([{ ...item, quantity: null, unit: null, confidence: null }]),
    answer([{ ...item, name: '  egg ' }]),
    answer([{ ...item, name: '' }]),
    answer([{ ...item, name: 'x'.repeat(101) }]),
    answer([{ ...item, unit: 'x'.repeat(21) }]),
    answer([{ ...item, quantity: 0 }]),
    answer([{ ...item, quantity: 100001 }]),
    answer([{ ...item, quantity: '2' }]),
    answer([{ ...item, confidence: 1.01 }]),
    answer([{ ...item, assumptions: ['a', 'b', 'c', 'd', 'e', 'f'] }]),
    answer([{ ...item, assumptions: ['x'.repeat(201)] }]),
    answer([{ ...item, extra: 1 }]),
    answer([{ ...item, nutrients: { ...nutrients, kcal: -1 } }]),
    answer([{ ...item, nutrients: { ...nutrients, sugar: 1 } }]),
    answer([{ ...item, nutrients: { kcal: 1 } }]),
    answer(Array.from({ length: 31 }, () => item)),
    { isFood: true, items: [item], note: 'log it' },
    { items: [item] },
    [item],
    null,
  ];
  for (const value of cases) {
    const contract = aiModelOutputSchema.safeParse(value);
    let parsed;
    try {
      parsed = parseProposal(value);
    } catch {
      parsed = undefined;
    }
    assert.equal(parsed !== undefined, contract.success, JSON.stringify(value)?.slice(0, 200));
    if (parsed) assert.deepEqual(parsed, contract.data);
  }
});

test('the prompt and schema fit the gateway limits and every object is closed', () => {
  assert.ok(FOOD_INSTRUCTIONS.length <= AI_LIMITS.maxInstructionChars);
  assert.ok(JSON.stringify(FOOD_SCHEMA).length <= AI_LIMITS.maxSchemaChars);
  const objects = [];
  const walk = (node) => {
    if (!node || typeof node !== 'object') return;
    if (node.properties) objects.push(node);
    Object.values(node).forEach(walk);
  };
  walk(FOOD_SCHEMA);
  assert.equal(objects.length, 3);
  for (const node of objects) {
    assert.equal(node.additionalProperties, false);
    assert.deepEqual([...node.required].sort(), Object.keys(node.properties).sort());
  }
});

test('the money held at accept is the most the pinned model can cost', () => {
  const dir = join(REPO_ROOT, 'supabase/migrations');
  const sql = readdirSync(dir)
    .sort()
    .map((f) => readFileSync(join(dir, f), 'utf8'))
    .join('\n');
  const found = [
    ...sql.matchAll(
      /private\.ai_reservation\(\)[^$]*\$\$\s*select jsonb_build_object\('model','([^']+)','micros',(\d+)\)/g,
    ),
  ];
  assert.ok(found.length, 'private.ai_reservation is in the migrations');
  const [, model, micros] = found.at(-1);
  assert.equal(model, AI_MODEL.id);
  assert.equal(Number(micros), maxCostMicros(AI_MODEL));
});

test('text the database cannot hold is refused as unreadable output', () => {
  const item = {
    name: 'Egg',
    quantity: 1,
    unit: 'piece',
    nutrients: { kcal: 70, protein: 6, carbs: 0, fat: 5, fibre: null },
    confidence: 0.9,
    assumptions: [],
  };
  assert.equal(parseProposal({ isFood: true, items: [item] }).items.length, 1);
  for (const bad of [
    { ...item, name: 'Egg\u0000' },
    { ...item, unit: 'pie\ud800ce' },
    { ...item, assumptions: ['boiled\u0000'] },
  ])
    assert.throws(() => parseProposal({ isFood: true, items: [bad] }));
});

test('a report names its worker, and a lost report is sent again before giving up', async () => {
  let failures = 2;
  const sleeps = [];
  const db = fakeDatabase({
    finish: () => {
      if (failures-- > 0) throw new Error('connection reset');
      return { status: 'ready' };
    },
  });
  const { status, body } = await run(db, { sleeps });
  assert.deepEqual([status, body.ready], [200, 1]);
  const claimed = db.calls.find(([n]) => n === 'ai_job_claim_v1')[1].p_worker;
  assert.deepEqual(
    db.reports().map((r) => r.worker),
    [claimed, claimed, claimed],
  );
  assert.deepEqual(sleeps, [1000, 2000]);

  const gone = fakeDatabase({
    finish: () => {
      throw new Error('down');
    },
  });
  assert.equal((await run(gone)).status, 500);
  assert.equal(gone.reports().length, 3);
});

test('photos are swept before any job, so a broken provider never stops their removal', async () => {
  const db = fakeDatabase();
  await run(db);
  const order = db.calls.map(([n]) => n);
  assert.ok(order.indexOf('ai_images_expired_v1') < order.indexOf('ai_job_claim_v1'));
});
