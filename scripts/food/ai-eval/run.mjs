// Asks each model about each meal through the app's own AI gateway (AI-1), with the app's own prompt, schema and parser
// (AI-3), so what is measured is what a member would get. The gateway reserves the dearest possible cost of a call against the
// spend cap before it calls, and settles the real cost after. Answers and spend are saved after every change, so a re-run asks
// only for what is missing and the cap covers the whole answers file.

import { createHash, randomUUID } from 'node:crypto';
import { createAiGateway } from '../../../supabase/functions/_shared/ai/gateway.ts';
import {
  FOOD_INSTRUCTIONS,
  FOOD_SCHEMA,
  parseProposal,
  PROMPT_VERSION,
} from '../../../supabase/functions/_shared/ai/proposal.ts';

/** The model answered, and the answer cannot be used: its failure. */
const MODEL_FAILURES = ['OUTPUT_INVALID', 'OUTPUT_TRUNCATED', 'PROVIDER_REFUSED'];
/** No answer for reasons outside the meal: asked again on the next run. Any other code stops the run. */
const OUTAGES = ['PROVIDER_UNAVAILABLE', 'PROVIDER_REJECTED'];

export const emptyState = () => ({ spend: {}, answers: {} });
export const answerKey = (model, kind, mealId) => `${model}|${kind}|${mealId}`;

/** Changes when what is sent changes, so an edited meal is asked again and a corrected weight is only re-scored. */
const inputHash = (input) =>
  createHash('sha256')
    .update([PROMPT_VERSION, FOOD_INSTRUCTIONS, input.kind, input.text ?? input.image.data].join())
    .digest('hex');

/** The answers still to be asked for: never asked, asked about something else, or lost to an outage. */
export function pendingCalls(meals, models, state) {
  return meals.flatMap((meal) =>
    meal.inputs.flatMap((input) =>
      models.flatMap((model) => {
        const key = answerKey(model.id, input.kind, meal.id);
        const hash = inputHash(input);
        const saved = state.answers[key];
        return saved?.hash === hash && saved.status !== 'unanswered'
          ? []
          : [{ key, hash, model, input }];
      }),
    ),
  );
}

const total = (spend) =>
  Object.values(spend).reduce((sum, model) => sum + model.settled + model.held, 0);

/** The gateway's spend ledger, in this process, with one cap over every model. */
function capLedger(state, capMicros, save) {
  const open = new Map();
  const change = (model, settled, held, calls) => {
    const before = state.spend[model] ?? { settled: 0, held: 0, calls: 0 };
    state.spend = {
      ...state.spend,
      [model]: {
        settled: before.settled + settled,
        held: before.held + held,
        calls: before.calls + calls,
      },
    };
    save(state);
  };
  return {
    async reserve({ dispatchId, model, micros }) {
      if (total(state.spend) + micros > capMicros) return 'cap_exceeded';
      open.set(dispatchId, { model, micros });
      change(model, 0, micros, 0);
      return 'reserved';
    },
    async settle({ dispatchId, micros }) {
      const held = open.get(dispatchId);
      open.delete(dispatchId);
      change(held.model, micros, -held.micros, 1);
    },
    async release(dispatchId) {
      const held = open.get(dispatchId);
      open.delete(dispatchId);
      change(held.model, 0, -held.micros, 0);
    },
  };
}

function answerOf(result) {
  if (result.ok) {
    const { isFood, items } = result.output;
    return isFood && items.length > 0
      ? { status: 'answered', items }
      : { status: 'failed', code: 'NOT_FOOD' };
  }
  const status = MODEL_FAILURES.includes(result.code) ? 'failed' : 'unanswered';
  return { status, code: result.code };
}

/** Makes the calls in order, meal by meal across the models. Returns the code that stopped the run, or null. */
export async function askModels({ calls, provider, state, capMicros, save, clock }) {
  const ledger = capLedger(state, capMicros, save);
  const gateways = new Map(
    calls.map(({ model }) => [model.id, createAiGateway({ provider, ledger, model })]),
  );
  for (const { key, hash, model, input } of calls) {
    const started = clock?.now();
    const result = await gateways.get(model.id).analyse({
      dispatchId: randomUUID(),
      ...input,
      instructions: FOOD_INSTRUCTIONS,
      schema: FOOD_SCHEMA,
      parse: parseProposal,
    });
    if (!result.ok && !MODEL_FAILURES.includes(result.code) && !OUTAGES.includes(result.code))
      return result.code;
    const timing = clock ? { ms: clock.now() - started, date: clock.date() } : {};
    state.answers = { ...state.answers, [key]: { hash, ...answerOf(result), ...timing } };
    save(state);
  }
  return null;
}
