import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { AI_MODEL } from '../../supabase/functions/_shared/ai/models.ts';
import { checkImage } from '../../supabase/functions/personal-image-url-v1/image-check.ts';
import { CANDIDATE_MODELS, main } from './ai-eval.mjs';
import { parseMealSet } from './ai-eval/meals.mjs';
import { preparePhoto } from './ai-eval/photo.mjs';
import { scoreGroup } from './ai-eval/score.mjs';

// AI-2 (PRD 10.3; DEC-08): the food-AI accuracy harness, run with stand-in providers and, for the real adapter, a fake fetch.
// No request leaves this process and no key exists. Numbers from the fixture set measure the harness, never a model.

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const EVIDENCE = join(ROOT, 'docs/evidence/AI-2');
const KEY = 'sk-test-canary-not-a-key';
const scratch = [];
after(() => scratch.forEach((dir) => rmSync(dir, { recursive: true, force: true })));
const folder = () => {
  const dir = mkdtempSync(join(tmpdir(), 'ai-eval-'));
  scratch.push(dir);
  return dir;
};

const macros = (kcal, protein, carbs, fat, fibre) => ({ kcal, protein, carbs, fat, fibre });
const recipe = (per100g, extra = {}) => ({
  cookedGrams: 200,
  ingredients: [{ name: 'atta', grams: 100, source: 'packet label', per100g }],
  ...extra,
});
const mealSet = (extra = {}) => ({
  recipes: { roti: recipe(macros(300, 10, 60, 2, 10)) },
  meals: [
    { id: 'm1', class: 'bread', text: '2 rotis', portions: [{ recipe: 'roti', servedGrams: 100 }] },
  ],
  ...extra,
});
const withMeal = (extra) => mealSet({ meals: [{ ...mealSet().meals[0], ...extra }] });

// ---- truth from the weighed ingredients ----

test('a meal is worth its share of the cooked recipe, and an unknown nutrient stays unknown', () => {
  const set = parseMealSet(
    mealSet({
      recipes: {
        roti: recipe(macros(300, 10, 60, 2, 10)),
        snack: recipe(macros(500, 8, 50, 30, null), { cookedGrams: 100 }),
      },
      meals: [
        ...mealSet().meals,
        {
          id: 'm2',
          class: 'thali',
          text: 'roti and snack',
          portions: [
            { recipe: 'roti', servedGrams: 200 },
            { recipe: 'snack', servedGrams: 50 },
          ],
        },
      ],
    }),
  );
  assert.deepEqual(set.meals[0].truth, macros(150, 5, 30, 1, 5));
  assert.equal(set.meals[0].grams, 100);
  assert.deepEqual(set.meals[1].truth, macros(550, 14, 85, 17, null));
});

test('a meal file that would give a wrong truth is refused', () => {
  const refused = [
    [withMeal({ class: 'curry' }), /class/],
    [withMeal({ portions: [{ recipe: 'dal', servedGrams: 10 }] }), /recipe/],
    [withMeal({ portions: [{ recipe: 'roti', servedGrams: 201 }] }), /servedGrams/],
    [withMeal({ portions: [] }), /portions/],
    [withMeal({ text: undefined }), /text or a photo/],
    [withMeal({ text: 'x'.repeat(2_001) }), /text/],
    [withMeal({ photo: '../secret.jpg' }), /photo/],
    [withMeal({ photo: '/etc/passwd' }), /photo/],
    [withMeal({ calories: 100 }), /calories/],
    [mealSet({ meals: [mealSet().meals[0], mealSet().meals[0]] }), /twice/],
    [mealSet({ meals: [] }), /meals/],
    // Values per serving, or a missing decimal point, typed where per 100 g is asked.
    [mealSet({ recipes: { roti: recipe(macros(3000, 10, 60, 2, 10)) } }), /kcal/],
    [mealSet({ recipes: { roti: recipe(macros(300, 60, 60, 2, 10)) } }), /100 g/],
    [mealSet({ recipes: { roti: recipe(macros(300, 10, 60, -2, 10)) } }), /fat/],
    [mealSet({ recipes: { roti: recipe({ kcal: 300 }) } }), /protein/],
  ];
  for (const [set, expected] of refused) assert.throws(() => parseMealSet(set), expected);
});

test('the example meal file in the protocol is accepted, and the protocol names the real command', () => {
  const protocol = readFileSync(join(EVIDENCE, 'weighed-meal-protocol.md'), 'utf8');
  const set = parseMealSet(JSON.parse(/```json\n([\s\S]*?)```/.exec(protocol)[1]));
  assert.equal(set.fixture, false);
  assert.equal(set.meals.length, 2);
  // 80 g of dal, 5 g of ghee, 500 g cooked, 150 g eaten: what the protocol tells the owner to expect.
  assert.match(protocol, new RegExp(`${set.meals[0].truth.kcal} kcal`));
  assert.match(protocol, /node scripts\/food\/ai-eval\.mjs --real --meals \S+ --cap-usd \d/);
});

// ---- photos ----

const segment = (marker, body) => {
  const data = Buffer.from(body, 'latin1');
  return Buffer.from([0xff, marker, (data.length + 2) >> 8, (data.length + 2) & 255, ...data]);
};
const jpeg = (width, height, { extra = [], trailing = '' } = {}) =>
  Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    segment(0xe0, 'JFIF\0\x01\x01\0\0\x01\0\x01\0\0'),
    ...extra,
    segment(
      0xc0,
      String.fromCharCode(8, height >> 8, height & 255, width >> 8, width & 255, 1, 1, 17, 0),
    ),
    segment(0xda, '\x01\x01\0\0\x3f\0'),
    Buffer.from([0x12, 0xff, 0x00, 0x34, 0xff, 0xd9]),
    Buffer.from(trailing, 'latin1'),
  ]);

test('a photo is sent without location or any other metadata, including data after the picture', () => {
  const source = jpeg(640, 480, {
    extra: [
      segment(0xe1, 'Exif\0\0GPS-CANARY'),
      segment(0xe1, 'http://ns.adobe.com/xap/1.0/\0XMP-CANARY'),
      segment(0xfe, 'COMMENT-CANARY'),
    ],
    trailing: 'ftypmp42 MOTION-CANARY',
  });
  const sent = Buffer.from(preparePhoto(source));
  assert.equal(sent.includes('CANARY'), false);
  assert.deepEqual(checkImage(sent, 'image/jpeg'), { ok: true });
  assert.equal(sent.includes(Buffer.from([0x12, 0xff, 0x00, 0x34])), true);
});

test('a photo that is not a JPEG, is cut off or is too large is refused', () => {
  assert.throws(() => preparePhoto(Buffer.from('not a picture')), /JPEG/);
  assert.throws(() => preparePhoto(jpeg(640, 480).subarray(0, 40)), /JPEG/);
  assert.throws(() => preparePhoto(jpeg(4_032, 3_024)), /2048/);
});

// ---- scoring ----

const scored = (truth, items, extra = {}) => ({
  status: 'answered',
  truth,
  grams: 100,
  items,
  ...extra,
});
const food = (kcal, { quantity = null, unit = null, fibre = 1 } = {}) => ({
  name: 'x',
  quantity,
  unit,
  nutrients: macros(kcal, 1, 1, 1, fibre),
});
const truth = (kcal) => macros(kcal, 1, 1, 1, 1);

test('errors are mean absolute, mean signed and total absolute over total weighed', () => {
  const { nutrients } = scoreGroup([
    scored(truth(100), [food(130)]),
    scored(truth(300), [food(100), food(170)]),
  ]);
  assert.deepEqual(nutrients.kcal, { n: 2, mae: 30, bias: 0, wape: 0.15 });
});

test('a value the model or the weighing does not have is left out, never counted as zero', () => {
  const group = scoreGroup([
    scored(truth(100), [food(100, { fibre: null }), food(0)]),
    scored({ ...truth(100), kcal: null }, [food(100)]),
    scored(truth(100), [food(100)]),
  ]);
  assert.equal(group.nutrients.fibre.n, 2);
  assert.equal(group.nutrients.kcal.n, 2);
  assert.equal(group.attempted, 3);
});

test('an unusable answer counts against the model, and an outage does not', () => {
  const group = scoreGroup([
    scored(truth(100), [food(100)]),
    { status: 'failed', code: 'NOT_FOOD', truth: truth(100), grams: 100 },
    { status: 'unanswered', code: 'PROVIDER_UNAVAILABLE', truth: truth(100), grams: 100 },
    { status: 'missing', truth: truth(100), grams: 100 },
  ]);
  assert.equal(group.attempted, 2);
  assert.equal(group.failed, 1);
  assert.deepEqual(group.failures, { NOT_FOOD: 1 });
  assert.equal(group.unanswered, 2);
  assert.equal(group.nutrients.kcal.n, 1);
});

test('portion error is reported only where the answer uses a unit that can be compared', () => {
  const group = scoreGroup([
    scored(truth(1), [food(1, { quantity: 60, unit: 'g' }), food(1, { quantity: 60, unit: 'g' })]),
    scored(truth(1), [food(1, { quantity: 3, unit: 'Pieces' })], {
      count: { unit: 'piece', quantity: 2 },
    }),
    scored(truth(1), [food(1, { quantity: 1, unit: 'katori' })]),
    scored(truth(1), [food(1)]),
  ]);
  assert.deepEqual(group.portion, { n: 2, error: 0.35 });
});

// ---- the whole run ----

/** Runs the CLI and returns its exit code, everything it printed and the folder it wrote to. */
async function run(args, { env = {}, fetchImpl } = {}) {
  const lines = [];
  const code = await main(args, { env, fetchImpl, log: (line) => lines.push(line) });
  return { code, output: lines.join('\n') };
}
const noFetch = async () => assert.fail('no request may be made');

test('with no key and no flag, two stand-in models are scored from the fixture set and labelled as such', async () => {
  const out = folder();
  const { code, output } = await run(['--out', out], { fetchImpl: noFetch });
  assert.equal(code, 0, output);
  const report = readFileSync(join(out, 'report.md'), 'utf8');
  assert.match(report, /FIXTURE/);
  assert.match(report, /not a measurement of any model/);
  assert.doesNotMatch(report, /claude-/);
  for (const word of [
    'stand-in-a',
    'stand-in-b',
    'bread',
    'dal',
    'rice',
    'sabzi',
    'thali',
    'photo',
  ])
    assert.ok(report.includes(word), `the report names ${word}`);
  for (const nutrient of ['kcal', 'protein', 'carbs', 'fat', 'fibre'])
    assert.ok(report.includes(nutrient), `the report has ${nutrient}`);
  // Stand-in A answers every text meal 10% high: 1585 kcal weighed over six meals.
  assert.match(
    report,
    /\| stand-in-a \| text \| all \| kcal \| 6\/6 \| 26\.4 \| \+26\.4 \| 10\.0% \|/,
  );
  // Stand-in B fails two text meals, and the failures stand beside its error.
  assert.match(
    report,
    /\| stand-in-b \| text \| all \| 4\/6 \| 2 \(NOT_FOOD 1, OUTPUT_TRUNCATED 1\)/,
  );
});

test('the committed fixture report is what the script produces now', async () => {
  const out = folder();
  await run(['--out', out]);
  assert.equal(
    readFileSync(join(EVIDENCE, 'fixture/report.md'), 'utf8'),
    readFileSync(join(out, 'report.md'), 'utf8'),
    'regenerate with: node scripts/food/ai-eval.mjs',
  );
});

test('a run stopped by the spend cap says so, keeps what it measured and fails', async () => {
  const out = folder();
  const { code, output } = await run(['--out', out, '--cap-usd', '0.005']);
  assert.equal(code, 1);
  assert.match(output, /CAP_EXCEEDED/);
  const report = readFileSync(join(out, 'report.md'), 'utf8');
  assert.match(report, /INCOMPLETE/);
  assert.match(report, /do not compare/i);
  assert.match(report, /\| stand-in-a \| text \| all \| kcal \| \d/);
});

test("a stand-in run never takes the owner's meals, and a real run never takes the fixtures", async () => {
  const dir = folder();
  const meals = join(dir, 'meals.json');
  writeFileSync(meals, JSON.stringify(mealSet()));
  const standIn = await run(['--meals', meals], { fetchImpl: noFetch });
  assert.equal(standIn.code, 2);
  assert.match(standIn.output, /--real/);

  const env = { AI_PROVIDER_API_KEY: KEY };
  for (const args of [
    ['--real', '--cap-usd', '1'],
    ['--real', '--meals', meals],
    ['--real', '--meals', meals, '--cap-usd', 'lots'],
    ['--real', '--meals', meals, '--cap-usd', '1', '--models', AI_MODEL.id],
    ['--real', '--meals', meals, '--cap-usd', '1', '--models', `${AI_MODEL.id},claude-unpriced`],
  ]) {
    const result = await run(args, { env, fetchImpl: noFetch });
    assert.equal(result.code, 2, `${args.join(' ')}: ${result.output}`);
  }
  const fixtures = join(ROOT, 'scripts/food/ai-eval/fixtures/meals.json');
  const real = await run(['--real', '--meals', fixtures, '--cap-usd', '1'], {
    env,
    fetchImpl: noFetch,
  });
  assert.equal(real.code, 2);
  assert.match(real.output, /fixture/);

  // The repository is public: the owner's meals and photos stay outside it.
  const inside = join(ROOT, 'docs/evidence/AI-2/no-such-meals.json');
  const committed = await run(['--real', '--meals', inside, '--cap-usd', '1'], {
    env,
    fetchImpl: noFetch,
  });
  assert.equal(committed.code, 2);
  assert.match(committed.output, /outside the repository/);
});

test('a real run without a key stops before any request and writes no report', async () => {
  const dir = folder();
  const meals = join(dir, 'meals.json');
  writeFileSync(meals, JSON.stringify(mealSet()));
  const out = join(dir, 'out');
  const { code, output } = await run(['--real', '--meals', meals, '--cap-usd', '1', '--out', out], {
    fetchImpl: noFetch,
  });
  assert.equal(code, 2);
  assert.match(output, /AI_PROVIDER_API_KEY/);
  assert.equal(existsSync(out), false);
});

// ---- the real adapter, over a fake fetch ----

/** The provider's API as the official SDK sees it. `reply(body)` answers a message request. */
function fakeApi(reply, { listed = () => true } = {}) {
  const requests = [];
  const json = (status, body) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json', 'request-id': 'req_1' },
    });
  const fetchImpl = async (url, init) => {
    const path = new URL(url).pathname;
    if (path.startsWith('/v1/models/')) {
      const id = decodeURIComponent(path.slice('/v1/models/'.length));
      return listed(id)
        ? json(200, { id, type: 'model' })
        : json(404, { type: 'error', error: { type: 'not_found_error', message: 'no' } });
    }
    const body = JSON.parse(init.body);
    requests.push({ body, key: new Headers(init.headers).get('authorization'), url: String(url) });
    const answer = reply(body);
    if (answer.status)
      return json(answer.status, { type: 'error', error: { type: 'api_error', message: KEY } });
    return json(200, {
      id: 'msg_1',
      type: 'message',
      role: 'assistant',
      model: body.model,
      stop_reason: answer.stopReason ?? 'end_turn',
      content: [{ type: 'text', text: JSON.stringify(answer.proposal) }],
      usage: { input_tokens: 1_000, output_tokens: 500 },
    });
  };
  return { fetchImpl, requests };
}
const proposal = {
  isFood: true,
  items: [{ ...food(150, { quantity: 100, unit: 'g' }), confidence: 0.9, assumptions: [] }],
};
function weighed() {
  const dir = folder();
  writeFileSync(join(dir, 'plate.jpg'), jpeg(640, 480, { extra: [segment(0xe1, 'Exif\0\0GPS')] }));
  const meals = join(dir, 'meals.json');
  writeFileSync(meals, JSON.stringify(withMeal({ photo: 'plate.jpg' })));
  const out = join(dir, 'out');
  const args = ['--real', '--meals', meals, '--cap-usd', '1', '--out', out];
  return { dir, out, args, env: { AI_PROVIDER_API_KEY: KEY } };
}

test("a real run asks every candidate model through the gateway's provider and prices it, and never prints or stores the key", async () => {
  const { dir, out, args, env } = weighed();
  const api = fakeApi(() => ({ proposal }));
  const { code, output } = await run(args, { env, fetchImpl: api.fetchImpl });
  assert.equal(code, 0, output);

  assert.deepEqual(
    CANDIDATE_MODELS.map((model) => model.id),
    [AI_MODEL.id, 'claude-sonnet-5-6', 'claude-haiku-5-5'],
  );
  assert.equal(api.requests.length, 6);
  for (const model of CANDIDATE_MODELS) {
    const sent = api.requests.filter((r) => r.body.model === model.id);
    assert.equal(sent.length, 2, `${model.id} is asked for the text and the photo`);
  }
  assert.deepEqual([...new Set(api.requests.map((r) => r.key))], [`Bearer ${KEY}`]);
  assert.ok(api.requests.every((r) => r.url.startsWith('https://api.anthropic.com/')));
  const picture = api.requests.flatMap((r) => r.body.messages[0].content).find((c) => c.source);
  assert.equal(Buffer.from(picture.source.data, 'base64').includes('GPS'), false);

  const report = readFileSync(join(out, 'report.md'), 'utf8');
  assert.doesNotMatch(report, /FIXTURE/);
  assert.match(report, /fewer than 50/);
  // 1,000 in and 500 out: $0.014 on the pinned model, $0.007 and $0.00035 on the others, twice each.
  assert.match(report, /\| claude-opus-5-6 \| 2 \| \$0\.028000 \|/);
  assert.match(report, /\| claude-sonnet-5-6 \| 2 \| \$0\.014000 \|/);
  assert.match(report, /\| claude-haiku-5-5 \| 2 \| \$0\.000700 \|/);
  assert.doesNotMatch(report, /2 rotis/);

  const written = [join(out, 'report.md'), join(dir, 'answers.json'), join(dir, 'review.txt')];
  for (const file of written)
    assert.equal(readFileSync(file, 'utf8').includes(KEY), false, `${file} holds no key`);
  assert.equal(output.includes(KEY), false);
});

test('a second run re-scores the saved answers without a key or a request', async () => {
  const { out, args, env } = weighed();
  await run(args, { env, fetchImpl: fakeApi(() => ({ proposal })).fetchImpl });
  const first = readFileSync(join(out, 'report.md'), 'utf8');
  const again = await run(args, { fetchImpl: noFetch });
  assert.equal(again.code, 0, again.output);
  assert.equal(readFileSync(join(out, 'report.md'), 'utf8'), first);
});

test('a changed meal is asked again, and only that one', async () => {
  const { dir, args, env } = weighed();
  await run(args, { env, fetchImpl: fakeApi(() => ({ proposal })).fetchImpl });
  writeFileSync(
    join(dir, 'meals.json'),
    JSON.stringify(withMeal({ text: '3 rotis', photo: 'plate.jpg' })),
  );
  const api = fakeApi(() => ({ proposal }));
  await run(args, { env, fetchImpl: api.fetchImpl });
  assert.equal(api.requests.length, 3);
});

test('an outage is asked again next time, and what it may have cost stays counted against the cap', async () => {
  const { out, args, env } = weighed();
  const down = fakeApi(() => ({ status: 500 }));
  const first = await run(args, { env, fetchImpl: down.fetchImpl });
  assert.equal(first.code, 1);
  assert.equal(down.requests.length, 6, 'nothing is retried within a run');
  const report = readFileSync(join(out, 'report.md'), 'utf8');
  assert.match(report, /INCOMPLETE/);
  // The whole reservation of the pinned model, twice.
  assert.match(report, /\| claude-opus-5-6 \| 0 \| \$0\.000000 \| \$0\.320000 \|/);
  assert.equal((first.output + report).includes(KEY), false);

  const up = fakeApi(() => ({ proposal }));
  const second = await run(args, { env, fetchImpl: up.fetchImpl });
  assert.equal(second.code, 0, second.output);
  assert.equal(up.requests.length, 6);
});

test('the cap holds across re-runs of one answers file', async () => {
  const { args, env } = weighed();
  const down = fakeApi(() => ({ status: 500 }));
  await run(args, { env, fetchImpl: down.fetchImpl });
  // Held after the outage: 2 x ($0.16 + $0.08 + $0.004) = $0.488. A $0.49 cap leaves no room to reserve another call.
  const up = fakeApi(() => ({ proposal }));
  const capped = args.map((arg) => (arg === '1' ? '0.49' : arg));
  const second = await run(capped, { env, fetchImpl: up.fetchImpl });
  assert.equal(second.code, 1);
  assert.equal(up.requests.length, 0);
});

test('a model the provider does not list stops the run before anything is spent', async () => {
  const { out, args, env } = weighed();
  const api = fakeApi(() => ({ proposal }), { listed: (id) => !id.includes('haiku') });
  const { code, output } = await run(args, { env, fetchImpl: api.fetchImpl });
  assert.equal(code, 2);
  assert.match(output, /claude-haiku-5-5/);
  assert.equal(api.requests.length, 0);
  assert.equal(existsSync(out), false);
});

// ---- what the reviews found ----

/** A fetch that counts what it is asked and serves nothing: a refused run must not reach it. */
function counted() {
  const seen = [];
  const fetchImpl = async (url) => {
    seen.push(String(url));
    return new Response('{}', { status: 500 });
  };
  return { fetchImpl, seen };
}
const threeMeals = () => ({
  ...mealSet(),
  meals: ['m1', 'm2', 'm3'].map((id) => ({ ...mealSet().meals[0], id, text: `${id} rotis` })),
});
/** Writes `set` as the owner's meals and returns the arguments of a real run over them. */
function owned(set = mealSet(), dir = folder()) {
  const meals = join(dir, 'meals.json');
  writeFileSync(meals, JSON.stringify(set));
  const out = join(dir, 'out');
  const args = ['--real', '--meals', meals, '--cap-usd', '1', '--out', out];
  return { dir, out, meals, args, env: { AI_PROVIDER_API_KEY: KEY } };
}
const answers = () => fakeApi(() => ({ proposal }));
const reportOf = (out) => readFileSync(join(out, 'report.md'), 'utf8');

test('an answer to an earlier version of a meal is never scored against the new one', async () => {
  const { dir, out, args, env } = owned();
  await run(args, { env, fetchImpl: answers().fetchImpl });
  writeFileSync(join(dir, 'meals.json'), JSON.stringify(withMeal({ text: '9 rotis' })));
  const capped = args.map((arg) => (arg === '1' ? '0.001' : arg));
  const { code, output } = await run(capped, { env, fetchImpl: answers().fetchImpl });
  assert.equal(code, 1, output);
  const report = reportOf(out);
  assert.match(report, /INCOMPLETE: 3 of 3 answers are missing \(stopped: CAP_EXCEEDED\)/);
  assert.match(report, /\| claude-opus-5-6 \| text \| all \| kcal \| 0\/0 \|/);
});

test('each bad real-run argument is refused for its own reason, before any request', async () => {
  const { meals, env } = owned();
  const cases = [
    [['--meals', meals], /needs --meals .* and --cap-usd/],
    ...['lots', '0', '-1', 'Infinity'].map((cap) => [
      ['--meals', meals, `--cap-usd=${cap}`],
      /--cap-usd must be a number above 0/,
    ]),
    [['--meals', meals, '--cap-usd', '1', '--models', AI_MODEL.id], /at least two models/],
    [['--meals', meals, '--cap-usd', '1', '--models', `${AI_MODEL.id},claude-x`], /no price/],
  ];
  for (const [args, expected] of cases) {
    const api = counted();
    const result = await run(['--real', ...args], { env, fetchImpl: api.fetchImpl });
    assert.equal(result.code, 2, result.output);
    assert.match(result.output, expected);
    assert.equal(api.seen.length, 0);
  }
});

test('the money for a call is on disk before the provider is asked', async () => {
  const { dir, args, env } = owned();
  const held = [];
  const api = fakeApi((body) => {
    const saved = JSON.parse(readFileSync(join(dir, 'answers.json'), 'utf8'));
    held.push(saved.spend[body.model].held);
    return { proposal };
  });
  await run(args, { env, fetchImpl: api.fetchImpl });
  assert.deepEqual(held, [160_000, 80_000, 4_000]);
});

test('an answers file that cannot be trusted stops the run and is left alone', async () => {
  for (const saved of ['{not json', '{"spend":{"x":{"settled":999000000}},"answers":{}}']) {
    const { dir, args, env } = owned();
    writeFileSync(join(dir, 'answers.json'), saved);
    const api = counted();
    const { code } = await run(args, { env, fetchImpl: api.fetchImpl });
    assert.equal(code, 2);
    assert.equal(api.seen.length, 0);
    assert.equal(readFileSync(join(dir, 'answers.json'), 'utf8'), saved);
  }
});

test('a second run is refused while one is using the same answers file', async () => {
  const { dir, args, env } = owned();
  writeFileSync(join(dir, 'answers.json.lock'), '');
  const api = counted();
  const { code, output } = await run(args, { env, fetchImpl: api.fetchImpl });
  assert.equal(code, 2);
  assert.match(output, /answers\.json\.lock/);
  assert.equal(api.seen.length, 0);
  rmSync(join(dir, 'answers.json.lock'));
  assert.equal((await run(args, { env, fetchImpl: answers().fetchImpl })).code, 0);
  assert.equal(existsSync(join(dir, 'answers.json.lock')), false);
});

test("an unusable answer is the model's failure, is not asked again, and the run goes on", async () => {
  const replies = {
    'm1 rotis': { proposal, stopReason: 'refusal' },
    'm2 rotis': { proposal: { nonsense: true } },
    'm3 rotis': { proposal: { ...proposal, isFood: false } },
  };
  const { out, args, env } = owned(threeMeals());
  const api = fakeApi((body) => replies[body.messages[0].content[0].text]);
  const first = await run(args, { env, fetchImpl: api.fetchImpl });
  assert.equal(first.code, 0, first.output);
  assert.equal(api.requests.length, 9);
  assert.match(
    reportOf(out),
    /\| claude-opus-5-6 \| text \| all \| 0\/3 \| 3 \(NOT_FOOD 1, OUTPUT_INVALID 1, PROVIDER_REFUSED 1\)/,
  );
  const second = await run(args, { fetchImpl: noFetch });
  assert.equal(second.code, 0, second.output);
});

test('a rejected call costs nothing, the rest go on, and it is asked again', async () => {
  const { out, args, env } = owned();
  const api = fakeApi((body) => (body.model.includes('haiku') ? { status: 400 } : { proposal }));
  const { code, output } = await run(args, { env, fetchImpl: api.fetchImpl });
  assert.equal(code, 1);
  assert.match(output, /PROVIDER_REJECTED/);
  assert.match(output, /check the request or the account/);
  assert.match(reportOf(out), /\| claude-haiku-5-5 \| 0 \| \$0\.000000 \| \$0\.000000 \|/);
  assert.match(reportOf(out), /\| claude-opus-5-6 \| 1 \| \$0\.014000 \|/);
});

test('six outages in a row stop the run, so an outage cannot use up the cap', async () => {
  const { args, env } = owned(threeMeals());
  const api = fakeApi(() => ({ status: 500 }));
  const { code, output } = await run(args, { env, fetchImpl: api.fetchImpl });
  assert.equal(code, 1);
  assert.equal(api.requests.length, 6, output);
});

test('a run stopped part way by the cap keeps what was answered', async () => {
  const { out, args, env } = owned(threeMeals());
  // 160,000 + 80,000 + 4,000 reserved in turn, settled to 14,000 + 7,000 + 350: a $0.17 cap stops in the second meal.
  const capped = args.map((arg) => (arg === '1' ? '0.17' : arg));
  const api = answers();
  const { code } = await run(capped, { env, fetchImpl: api.fetchImpl });
  assert.equal(code, 1);
  assert.equal(api.requests.length, 3);
  assert.match(reportOf(out), /\| claude-haiku-5-5 \| text \| all \| kcal \| 1\/1 \|/);
});

test('a meal file marked as a fixture is refused wherever it is', async () => {
  const { args, env } = owned({ fixture: true, ...mealSet() });
  const api = counted();
  const { code, output } = await run(args, { env, fetchImpl: api.fetchImpl });
  assert.equal(code, 2);
  assert.match(output, /marked as a fixture/);
  assert.equal(api.seen.length, 0);
});

test('meals inside any Git checkout are refused, also through a link to one', async () => {
  const checkout = folder();
  mkdirSync(join(checkout, '.git'));
  mkdirSync(join(checkout, 'private'));
  writeFileSync(join(checkout, 'private/meals.json'), JSON.stringify(mealSet()));
  const link = join(folder(), 'meals-link');
  symlinkSync(join(checkout, 'private'), link);
  for (const dir of [join(checkout, 'private'), link]) {
    const api = counted();
    const { code, output } = await run(
      ['--real', '--meals', join(dir, 'meals.json'), '--cap-usd', '1'],
      { env: { AI_PROVIDER_API_KEY: KEY }, fetchImpl: api.fetchImpl },
    );
    assert.equal(code, 2);
    assert.match(output, /outside the repository/);
    assert.equal(api.seen.length, 0);
  }
});

test('a failed check of the key prints no key and writes nothing', async () => {
  const { dir, args, env } = owned();
  const fetchImpl = async () =>
    new Response(JSON.stringify({ type: 'error', error: { message: KEY } }), {
      status: 401,
      headers: { 'content-type': 'application/json' },
    });
  const { code, output } = await run(args, { env, fetchImpl });
  assert.equal(code, 2);
  assert.match(output, /PROVIDER_REJECTED/);
  assert.equal(output.includes(KEY), false);
  assert.deepEqual(readdirSync(dir), ['meals.json']);
});

test('a photo that cannot be sent is refused with the meal it belongs to', async () => {
  const { dir, args, env } = owned(withMeal({ photo: 'big.jpg' }));
  writeFileSync(join(dir, 'big.jpg'), jpeg(4_032, 3_024));
  const api = counted();
  const { code, output } = await run(args, { env, fetchImpl: api.fetchImpl });
  assert.equal(code, 2);
  assert.match(output, /meal "m1": .*2048/);
  assert.equal(api.seen.length, 0);
});

/** An Exif block that says to turn the picture a quarter (Orientation 6). */
const turned = segment(
  0xe1,
  'Exif\0\0MM\0*\0\0\0\x08\0\x01\x01\x12\0\x03\0\0\0\x01\0\x06\0\0\0\0\0\0',
);

test('a photo stored sideways is refused, since removing its rotation note would send it turned', () => {
  assert.throws(() => preparePhoto(jpeg(640, 480, { extra: [turned] })), /rotated/);
});

test('either side over 2048 is refused, and only picture data survives the two checks', () => {
  assert.throws(() => preparePhoto(jpeg(2_049, 100)), /2048/);
  assert.throws(() => preparePhoto(jpeg(100, 2_049)), /2048/);
  const mpf = jpeg(10, 10, { extra: [segment(0xe2, 'MPF\0MPF-CANARY')] });
  assert.equal(Buffer.from(preparePhoto(mpf)).includes('CANARY'), false);
  // A segment the stripper does not know is stopped by the server's own upload check.
  assert.throws(() => preparePhoto(jpeg(10, 10, { extra: [segment(0xf0, 'X-CANARY')] })));
});

test('the models are compared per dish class over only the meals all of them answered', async () => {
  const out = folder();
  await run(['--out', out]);
  const [, sideBySide] = /## Models side by side([\s\S]*?)## Failed/.exec(reportOf(out));
  assert.match(sideBySide, /\| class \| nutrient \| meals \| stand-in-a \| stand-in-b \|/);
  assert.match(sideBySide, /\| dal \| kcal \| 1 \| 10\.0% \| 20\.0% \|/);
  // Stand-in B gave nothing for the rice text meal, so neither model is scored on it there.
  assert.match(sideBySide, /\| rice \| kcal \| 0 \| - \| - \|/);
});

test('the review sheet shows every number, and keeps what the owner marked', async () => {
  const { dir, args, env } = owned();
  await run(args, { env, fetchImpl: answers().fetchImpl });
  const sheet = join(dir, 'review.txt');
  const first = readFileSync(sheet, 'utf8');
  assert.match(first, /2 rotis/);
  assert.match(first, /150 kcal, protein 1, carbs 1, fat 1, fibre 1/);
  const marked = first.replace('(yes/no):', '(yes/no): yes, portion');
  writeFileSync(sheet, marked);
  await run(args, { fetchImpl: noFetch });
  assert.equal(readFileSync(sheet, 'utf8'), marked);
});

test('no deployed function names a model: the pin is the only one the app can use', () => {
  const root = join(ROOT, 'supabase/functions');
  const callers = readdirSync(root, { recursive: true })
    .filter((path) => path.endsWith('.ts') && !path.endsWith('_shared/ai/gateway.ts'))
    .filter((path) => /createAiGateway\(/.test(readFileSync(join(root, path), 'utf8')));
  assert.deepEqual(callers, []);
});

/** A real run of a text and photo meal, with every answer then marked by the owner. */
async function marked() {
  const made = weighed();
  await run(made.args, { env: made.env, fetchImpl: answers().fetchImpl });
  const sheet = join(made.dir, 'review.txt');
  writeFileSync(sheet, readFileSync(sheet, 'utf8').replaceAll('(yes/no):', '(yes/no): yes'));
  return {
    ...made,
    sheet,
    marks: () => readFileSync(sheet, 'utf8').split('(yes/no): yes').length - 1,
  };
}

test('comparing fewer models later keeps the marks made on the others', async () => {
  const { args, marks } = await marked();
  assert.equal(marks(), 6);
  const two = [...args, '--models', `${AI_MODEL.id},claude-sonnet-5-6`];
  assert.equal((await run(two, { fetchImpl: noFetch })).code, 0);
  assert.equal(marks(), 6);
  await run(args, { fetchImpl: noFetch });
  assert.equal(marks(), 6);
});

test('editing a meal text keeps the mark on its unchanged photo answer', async () => {
  const { dir, args, env, sheet } = await marked();
  writeFileSync(
    join(dir, 'meals.json'),
    JSON.stringify(withMeal({ text: '3 rotis', photo: 'plate.jpg' })),
  );
  await run(args, { env, fetchImpl: answers().fetchImpl });
  const photo = readFileSync(sheet, 'utf8')
    .split('\n\n')
    .find((block) => block.startsWith(`m1 · ${AI_MODEL.id} · photo`));
  assert.match(photo, /Meal: 3 rotis/);
  assert.match(photo, /\(yes\/no\): yes/);
});

// A model that answers hard meals in a unit nothing can be compared with must not look better on portions for it.
test('portion error side by side counts only the meals every model can be compared on', async () => {
  const answer = (kcal, quantity, unit) => ({
    proposal: {
      isFood: true,
      items: [{ ...food(kcal, { quantity, unit }), confidence: 0.9, assumptions: [] }],
    },
  });
  // Truth is 150 kcal and 100 g. The second model is never closer on kcal or on grams.
  const replies = {
    [AI_MODEL.id]: [answer(150, 101, 'g'), answer(150, 131, 'g'), answer(150, 130, 'g')],
    'claude-sonnet-5-6': [
      answer(180, 102, 'g'),
      answer(200, 1, 'katori'),
      answer(200, 1, 'katori'),
    ],
  };
  const { out, args, env } = owned(threeMeals());
  const api = fakeApi((body) => replies[body.model][body.messages[0].content[0].text[1] - 1]);
  const models = Object.keys(replies).join(',');
  const { code, output } = await run([...args, '--models', models], {
    env,
    fetchImpl: api.fetchImpl,
  });
  assert.equal(code, 0, output);

  const report = reportOf(out);
  const [, sideBySide] = /## Models side by side([\s\S]*?)## Failed/.exec(report);
  const [, portion] = /### text: portion error([\s\S]*)$/.exec(sideBySide);
  assert.match(portion, /\| all \| 1 \| 1\.0% \| 2\.0% \|/);
  assert.match(portion, /\| bread \| 1 \| 1\.0% \| 2\.0% \|/);
  // Each model's own figure is still shown, and says it cannot rank them.
  assert.match(report, /portion error, own answers \(n\): not comparable across models/);
  assert.match(report, /\| claude-opus-5-6 \| text \| all \| 3\/3 \| 0 \| 0 \| 20\.7% \(3\) \|/);
  assert.match(report, /\| claude-sonnet-5-6 \| text \| all \| 3\/3 \| 0 \| 0 \| 2\.0% \(1\) \|/);
});

test('a class with no meal every model can be compared on shows no portion figure', async () => {
  const out = folder();
  await run(['--out', out]);
  const report = reportOf(out);
  const [, photo] = /### photo: portion error([\s\S]*?)## Failed/.exec(report);
  // Stand-in A answered the rice photo in katori, so neither model has a portion figure there.
  assert.match(photo, /\| rice \| 0 \| - \| - \|/);
  const [, text] = /### text: portion error([\s\S]*?)### photo/.exec(report);
  // Of six text meals only the roti is comparable for both: A's 8.0% over five meals does not rank it against B.
  assert.match(text, /\| all \| 1 \| 0\.0% \| 0\.0% \|/);
});

test('the protocol ranks models from the side-by-side tables only', () => {
  const protocol = readFileSync(join(EVIDENCE, 'weighed-meal-protocol.md'), 'utf8');
  const step = (n) => new RegExp(`## Step ${n}:[\\s\\S]*?(?=## Step|$)`).exec(protocol)[0];
  for (const n of [6, 8]) assert.match(step(n), /Models side by side/, `step ${n}`);
});
