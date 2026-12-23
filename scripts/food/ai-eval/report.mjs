// The committed table (AI-2). It holds totals by model and dish class only: no meal text, photo or answer.

import { PROMPT_VERSION } from '../../../supabase/functions/_shared/ai/proposal.ts';
import { DISH_CLASSES, NUTRIENTS } from './meals.mjs';
import { predicted, scoreGroup } from './score.mjs';

export const MIN_MEALS = 50;

const none = '-';
const fixed = (value) => (value === null ? none : value.toFixed(1));
const signed = (value) => (value === null ? none : `${value > 0 ? '+' : ''}${value.toFixed(1)}`);
const percent = (value) => (value === null ? none : `${(value * 100).toFixed(1)}%`);
const usd = (micros) => `$${(micros / 1_000_000).toFixed(6)}`;

const table = (head, rows) =>
  [head, head.map(() => '---'), ...rows].map((cells) => `| ${cells.join(' | ')} |`).join('\n');

/** One group per model, input kind and dish class (and all classes together) that has records. */
function groups(models, records) {
  return models.flatMap(({ id }) =>
    ['text', 'photo'].flatMap((kind) =>
      ['all', ...DISH_CLASSES].flatMap((dishClass) => {
        const members = records.filter(
          (record) =>
            record.model === id &&
            record.kind === kind &&
            (dishClass === 'all' || record.class === dishClass),
        );
        return members.length
          ? [{ labels: [id, kind, dishClass], score: scoreGroup(members) }]
          : [];
      }),
    ),
  );
}

/** One nutrient for every model, over only the meals each of them gave a value for. */
function sharedRow(models, records, key) {
  const usable = (record) =>
    record.status === 'answered' &&
    record.truth[key] !== null &&
    predicted(record.items, key) !== null;
  const answeredBy = records.filter(usable).map((record) => record.mealId);
  const shared = new Set(
    answeredBy.filter((id) => answeredBy.filter((other) => other === id).length === models.length),
  );
  const cells = models.map(({ id }) => {
    const own = records.filter((r) => r.model === id && shared.has(r.mealId));
    return percent(scoreGroup(own).nutrients[key].wape);
  });
  return [key, String(shared.size), ...cells];
}

/** The models side by side, per dish class. */
function sideBySide(models, records, kind) {
  const ofKind = records.filter((record) => record.kind === kind);
  if (!ofKind.length) return [];
  const rows = ['all', ...DISH_CLASSES].flatMap((dishClass) => {
    const members = ofKind.filter((r) => dishClass === 'all' || r.class === dishClass);
    return members.length
      ? NUTRIENTS.map((key) => [dishClass, ...sharedRow(models, members, key)])
      : [];
  });
  const head = ['class', 'nutrient', 'meals', ...models.map(({ id }) => id)];
  return [`### ${kind}`, table(head, rows)];
}

const quantile = (values, q) =>
  values.length
    ? (values.toSorted((a, b) => a - b)[Math.ceil(q * values.length) - 1] / 1_000).toFixed(1)
    : none;

function costTable(models, records, spend) {
  const rows = models.map(({ id }) => {
    const { calls = 0, settled = 0, held = 0 } = spend[id] ?? {};
    const times = records
      .filter((r) => r.model === id && r.ms !== undefined && r.status !== 'unanswered')
      .map((r) => r.ms);
    return [
      id,
      String(calls),
      usd(settled),
      usd(held),
      calls ? usd(settled / calls) : none,
      quantile(times, 0.5),
      quantile(times, 0.95),
    ];
  });
  const head = ['model', 'calls billed', 'spent', 'held (billing unknown)', 'per billed call'];
  return table([...head, 'median s', 'p95 s'], rows);
}

function banners({ fixture, meals, records, stopped }) {
  const open = records.filter((r) => r.status === 'unanswered' || r.status === 'missing');
  return [
    fixture &&
      '**FIXTURE DATA.** Invented meals answered by stand-in providers. These numbers prove the script and are not a measurement of any model.',
    open.length > 0 &&
      `**INCOMPLETE: ${open.length} of ${records.length} answers are missing${stopped ? ` (stopped: ${stopped})` : ''}. Do not compare the models until a re-run fills them.**`,
    !fixture &&
      meals.length < MIN_MEALS &&
      `**This set has ${meals.length} meals, fewer than ${MIN_MEALS} (PRD 10.3). It cannot settle DEC-08.**`,
  ].filter(Boolean);
}

export function renderReport({ fixture, meals, models, records, spend, capMicros, stopped }) {
  const scored = groups(models, records);
  const dates = [...new Set(records.map((r) => r.date).filter(Boolean))].sort();
  const count = (kind) => meals.filter((meal) => meal.inputs.some((i) => i.kind === kind)).length;
  return [
    '# AI-2 · food-estimate error by model',
    ...banners({ fixture, meals, records, stopped }),
    `Meals: ${meals.length} (${count('text')} as text, ${count('photo')} as photo). Prompt: ${PROMPT_VERSION}. Spend cap: ${usd(capMicros)}.${dates.length ? ` Answered on: ${dates.join(', ')}.` : ''}`,
    'Errors compare a whole meal with what was weighed. "Scored 5/6" means 5 of 6 attempted meals had a value on both sides; an unknown value is never read as zero.',
    '## Models side by side',
    'Total absolute error ÷ total weighed, over the meals that every model gave a value for. Lower is closer.',
    ...['text', 'photo'].flatMap((kind) => sideBySide(models, records, kind)),
    '## Failed detection and portion error',
    "Failed: the model saw no food, or its answer could not be used. Portion error is counted only where the answer used grams or the meal's own count unit.",
    table(
      ['model', 'input', 'class', 'answered', 'failed', 'not answered', 'portion error (n)'],
      scored.map(({ labels, score }) => [
        ...labels,
        `${score.answered}/${score.attempted}`,
        score.failed
          ? `${score.failed} (${Object.entries(score.failures)
              .sort()
              .map(([code, n]) => `${code} ${n}`)
              .join(', ')})`
          : '0',
        String(score.unanswered),
        `${percent(score.portion.error)} (${score.portion.n})`,
      ]),
    ),
    '## Error per nutrient and dish class',
    'Units: kcal for energy, grams for the rest. A plus sign in the signed error means the model says too much.',
    table(
      ['model', 'input', 'class', 'nutrient', 'scored', 'mean error', 'signed', 'error ÷ weighed'],
      scored.flatMap(({ labels, score }) =>
        NUTRIENTS.map((key) => {
          const { n, mae, bias, wape } = score.nutrients[key];
          return [
            ...labels,
            key,
            `${n}/${score.attempted}`,
            fixed(mae),
            signed(bias),
            percent(wape),
          ];
        }),
      ),
    ),
    '## Measured cost and time',
    costTable(models, records, spend),
    'Human correction rate (PRD 10.3) needs a person and is not computed here: see the protocol, step 7.',
    '',
  ].join('\n\n');
}
