// AI-2 food-AI accuracy harness (PRD 10.3; DEC-08): the error per nutrient and dish class for two or more models, against
// weighed meals. Re-runnable.
//
//   node scripts/food/ai-eval.mjs
//       The fixture set with stand-in providers. No key, no network. Proves the script; measures no model.
//   node scripts/food/ai-eval.mjs --real --meals ~/fitlog-meals/meals.json --cap-usd 5
//       The owner's weighed meals against real models (OW-22). This spends money. The key is read from AI_PROVIDER_API_KEY
//       and is never printed or written. See docs/evidence/AI-2/weighed-meal-protocol.md.
//
// Exit status: 0 every answer is in; 1 the report is incomplete; 2 nothing was run.

import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import {
  anthropicProvider,
  createAnthropicClient,
} from '../../supabase/functions/_shared/ai/anthropic.ts';
import { loadAiConfig } from '../../supabase/functions/_shared/ai/config.ts';
import { AI_MODEL } from '../../supabase/functions/_shared/ai/models.ts';
import { NUTRIENTS, parseMealSet } from './ai-eval/meals.mjs';
import { preparePhoto } from './ai-eval/photo.mjs';
import { renderReport } from './ai-eval/report.mjs';
import { reviewSheet } from './ai-eval/review.mjs';
import { askModels, emptyState, pendingCalls, savedAnswer } from './ai-eval/run.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const FIXTURES = fileURLToPath(new URL('./ai-eval/fixtures/', import.meta.url));
const EVIDENCE = join(ROOT, 'docs/evidence/AI-2');

const price = (id, inputMicrosPerMTok, outputMicrosPerMTok, checkedOn) =>
  Object.freeze({ id, inputMicrosPerMTok, outputMicrosPerMTok, checkedOn });

/** The models OW-22 compares: the pin and the two cheaper current ones (docs/evidence/AI-1/model-check.md). */
export const CANDIDATE_MODELS = Object.freeze([
  AI_MODEL,
  price('claude-sonnet-5-6', 2_000_000, 10_000_000, '2026-12-23'),
  price('claude-haiku-5-5', 100_000, 500_000, '2026-12-23'),
]);
const STAND_IN_MODELS = [
  price('stand-in-a', 100_000, 500_000, 'fixture'),
  price('stand-in-b', 100_000, 500_000, 'fixture'),
];

class Refused extends Error {}
const refuse = (message) => {
  throw new Refused(message);
};

function options(argv) {
  const { values } = parseArgs({
    args: argv,
    options: {
      real: { type: 'boolean', default: false },
      meals: { type: 'string' },
      'cap-usd': { type: 'string' },
      models: { type: 'string' },
      out: { type: 'string' },
    },
  });
  const { real, meals, models, out } = values;
  if (!real && (meals || models))
    refuse('--meals and --models need --real; without it only the fixture set and stand-ins run');
  if (real && !(meals && values['cap-usd']))
    refuse('a real run needs --meals <file> and --cap-usd <dollars>');
  const capUsd = Number(values['cap-usd'] ?? 1);
  if (!(Number.isFinite(capUsd) && capUsd > 0)) refuse('--cap-usd must be a number above 0');
  return { real, meals, models, out, capMicros: Math.round(capUsd * 1_000_000) };
}

function chosenModels(names) {
  if (!names) return CANDIDATE_MODELS;
  const chosen = [...new Set(names.split(','))].map(
    (id) =>
      CANDIDATE_MODELS.find((model) => model.id === id) ??
      refuse(`no price is recorded for "${id}"; add it to CANDIDATE_MODELS`),
  );
  return chosen.length >= 2 ? chosen : refuse('name at least two models to compare');
}

/** The meal file, with each meal's text and photo as they will be sent. */
function loadMeals(file) {
  const set = parseMealSet(JSON.parse(readFileSync(file, 'utf8')));
  const photo = (meal) => {
    try {
      const data = preparePhoto(readFileSync(join(dirname(file), meal.photo))).toString('base64');
      return { kind: 'photo', image: { mediaType: 'image/jpeg', data } };
    } catch (error) {
      return refuse(`meal "${meal.id}": ${error.message}`);
    }
  };
  const meals = set.meals.map((meal) => ({
    ...meal,
    inputs: [
      ...(meal.text ? [{ kind: 'text', text: meal.text }] : []),
      ...(meal.photo ? [photo(meal)] : []),
    ],
  }));
  return { fixture: set.fixture, meals };
}

/** Answers written for the fixture set: it proves the script, and is no model. */
function standInProvider(meals) {
  const { answers } = JSON.parse(readFileSync(join(FIXTURES, 'standins.json'), 'utf8'));
  const asked = new Map(
    meals.flatMap((meal) =>
      meal.inputs.map((input) => [input.text ?? input.image.data, `${meal.id}@${input.kind}`]),
    ),
  );
  const item = ([name, quantity, unit, ...values]) => ({
    name,
    quantity,
    unit,
    nutrients: Object.fromEntries(NUTRIENTS.map((key, i) => [key, values[i]])),
    confidence: 0.9,
    assumptions: [],
  });
  return {
    name: 'test',
    checkModel: async () => 'listed',
    async complete({ model, text, image }) {
      const answer = answers[model][asked.get(text ?? image.data)];
      const truncated = answer === 'truncated';
      return {
        text: truncated
          ? '{'
          : JSON.stringify({ isFood: answer.length > 0, items: answer.map(item) }),
        stopReason: truncated ? 'max_tokens' : 'end_turn',
        usage: { inputTokens: 1_000, outputTokens: 200 },
        requestId: 'stand-in',
      };
    },
  };
}

/** The app's own Anthropic adapter. The key goes from the environment to the SDK and nowhere else. */
async function realProvider(env, fetchImpl) {
  const config = loadAiConfig((name) => (name === 'AI_PROVIDER' ? 'anthropic' : env[name]));
  const { default: Sdk } = await import('@anthropic-ai/sdk');
  return anthropicProvider(createAnthropicClient(Sdk, config.apiKey, fetchImpl));
}

/** Asked before anything is spent, so a wrong key or model ID costs nothing and leaves nothing behind. */
async function preflight(provider, calls) {
  for (const id of new Set(calls.map(({ model }) => model.id))) {
    const listed = await provider
      .checkModel(id)
      .catch((error) => refuse(`${id}: ${error.message}`));
    if (listed !== 'listed') refuse(`${id} is not on the provider's model list`);
  }
}

/** The saved answers and spend. The cap is only as good as the spend, so a file that does not add up is refused. */
function readState(file) {
  let state;
  try {
    state = JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return emptyState();
    throw error;
  }
  const amount = (value) => Number.isSafeInteger(value) && value >= 0;
  const sound =
    state?.answers &&
    state.spend &&
    Object.values(state.spend).every((m) => [m.settled, m.held, m.calls].every(amount));
  if (!sound) refuse(`${file} does not hold answers and spend as this script wrote them`);
  return state;
}

/** One run at a time on an answers file: two would each check the cap against their own copy of the spend. */
async function locked(file, work) {
  if (!file) return work();
  const lock = `${file}.lock`;
  try {
    writeFileSync(lock, '', { flag: 'wx' });
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    refuse(`another run is using ${file}; if none is, delete ${lock}`);
  }
  try {
    return await work();
  } finally {
    rmSync(lock, { force: true });
  }
}

/** Whether a folder, followed through any link, is in a Git checkout: what is written there could be committed. */
function inCheckout(folder) {
  let at = realpathSync.native(folder);
  while (!existsSync(join(at, '.git'))) {
    if (at === dirname(at)) return false;
    at = dirname(at);
  }
  return true;
}

/** Written beside and renamed over, so an interrupted run never leaves half a file. */
function write(file, text) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(`${file}.tmp`, text);
  renameSync(`${file}.tmp`, file);
}

const recordsOf = (meals, models, state) =>
  meals.flatMap((meal) =>
    meal.inputs.flatMap((input) =>
      models.map(({ id }) => ({
        status: 'missing',
        ...savedAnswer(state, id, meal.id, input),
        model: id,
        kind: input.kind,
        mealId: meal.id,
        text: meal.text,
        class: meal.class,
        truth: meal.truth,
        grams: meal.grams,
        count: meal.count,
      })),
    ),
  );

async function evaluate(argv, context) {
  const { real, ...named } = options(argv);
  const file = real ? resolve(named.meals) : join(FIXTURES, 'meals.json');
  if (real && file.startsWith(FIXTURES))
    refuse('the fixture set is invented; a real run needs your weighed meals');
  if (real && inCheckout(dirname(file)))
    refuse('keep your meals and photos outside the repository, or any other Git folder');
  const set = loadMeals(file);
  if (real && set.fixture) refuse('this meal file is marked as a fixture');
  const models = real ? chosenModels(named.models) : STAND_IN_MODELS;
  const answersFile = real ? join(dirname(file), 'answers.json') : null;
  return locked(answersFile, () =>
    measure({ ...context, ...named, real, file, set, models, answersFile }),
  );
}

async function measure(run) {
  const { env, fetchImpl, log, progress, real, capMicros, file, set, models, answersFile } = run;
  const state = answersFile ? readState(answersFile) : emptyState();
  const out = run.out ? resolve(run.out) : join(EVIDENCE, real ? 'measured' : 'fixture');
  const calls = pendingCalls(set.meals, models, state);
  let stopped = null;
  if (calls.length) {
    const provider = real ? await realProvider(env, fetchImpl) : standInProvider(set.meals);
    await preflight(provider, calls);
    // Before any money is spent, so a report that could not be written is found out now.
    mkdirSync(out, { recursive: true });
    log(`${calls.length} calls to make, cap $${capMicros / 1_000_000}.`);
    progress.called = true;
    stopped = await askModels({
      calls,
      provider,
      state,
      capMicros,
      save: (next) => answersFile && write(answersFile, JSON.stringify(next, null, 2)),
      clock: real
        ? { now: () => Date.now(), date: () => new Date().toISOString().slice(0, 10) }
        : null,
    });
  }

  const records = recordsOf(set.meals, models, state);
  const report = join(out, 'report.md');
  write(
    report,
    renderReport({
      fixture: !real,
      meals: set.meals,
      models,
      records,
      spend: state.spend,
      capMicros,
      stopped,
    }),
  );
  if (answersFile) {
    const sheet = join(dirname(file), 'review.txt');
    write(sheet, reviewSheet(records, existsSync(sheet) ? readFileSync(sheet, 'utf8') : ''));
  }

  const open = records.filter((r) => r.status === 'missing' || r.status === 'unanswered');
  const codes = [...new Set([stopped, ...open.map((r) => r.code)].filter(Boolean))];
  log(`Report: ${report}`);
  if (!open.length && !stopped) return 0;
  const advice = codes.includes('PROVIDER_REJECTED')
    ? 'The provider refused a call: check the request or the account.'
    : 'Run the same command again.';
  log(`INCOMPLETE: ${open.length} answers missing ${codes.join(', ')}. ${advice}`);
  return 1;
}

export async function main(argv, { env = {}, fetchImpl, log }) {
  const progress = { called: false };
  try {
    return await evaluate(argv, { env, fetchImpl, log, progress });
  } catch (error) {
    const state = progress.called ? 'Stopped (answers so far are saved)' : 'Nothing was run';
    log(`${state}: ${error.message}`);
    return 2;
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url))
  process.exitCode = await main(process.argv.slice(2), { env: process.env, log: console.log });
