// The committed table (AI-2). It holds totals by model and dish class only: no meal text, photo or answer.

import { PROMPT_VERSION } from '../../../supabase/functions/_shared/ai/proposal.ts';
import { DISH_CLASSES, NUTRIENTS } from './meals.mjs';
import { portionError, predicted, scoreGroup } from './score.mjs';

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

/** The meal count and one figure per model, over only the meals where every model's answer passes `usable`. */
function sharedCells(models, records, usable, figure) {
  const passed = records.filter(usable).map((record) => record.mealId);
  const shared = new Set(
    passed.filter((id) => passed.filter((other) => other === id).length === models.length),
  );
  const cells = models.map(({ id }) =>
    percent(figure(scoreGroup(records.filter((r) => r.model === id && shared.has(r.mealId))))),
  );
  return [String(shared.size), ...cells];
}

const hasValue = (key) => (record) =>
  record.status === 'answered' &&
  record.truth[key] !== null &&
  predicted(record.items, key) !== null;
const hasPortion = (record) => record.status === 'answered' && portionError(record) !== null;

/** The models side by side, per dish class: the only figures that rank them. */
function sideBySide(models, records, kind) {
  const ofKind = records.filter((record) => record.kind === kind);
  if (!ofKind.length) return [];
  const classes = ['all', ...DISH_CLASSES]
    .map((name) => [name, ofKind.filter((r) => name === 'all' || r.class === name)])
    .filter(([, members]) => members.length);
  const names = models.map(({ id }) => id);
  const nutrientRows = classes.flatMap(([name, members]) =>
    NUTRIENTS.map((key) => [
      name,
      key,
      ...sharedCells(models, members, hasValue(key), (score) => score.nutrients[key].wape),
    ]),
  );
  const portionRows = classes.map(([name, members]) => [
    name,
    ...sharedCells(models, members, hasPortion, (score) => score.portion.error),
  ]);
  return [
    `### ${kind}`,
    table(['class', 'nutrient', 'meals', ...names], nutrientRows),
    `### ${kind}: portion error`,
    table(['class', 'meals', ...names], portionRows),
  ];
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
    'Rank the models from these tables only. Each row counts the same meals for every model: for a nutrient, total absolute error ÷ total weighed over the meals that every model gave a value for; for portion error, the mean error of the amount over the meals where every model used a unit that can be compared. Lower is closer.',
    ...['text', 'photo'].flatMap((kind) => sideBySide(models, records, kind)),
    '## Failed detection and portion error',
    "Failed: the model saw no food, or its answer could not be used. Portion error is counted only where the answer used grams or the meal's own count unit. From here down each model is scored on its own answers, so the errors do not rank the models.",
    table(
      [
        'model',
        'input',
        'class',
        'answered',
        'failed',
        'not answered',
        'portion error, own answers (n): not comparable across models',
      ],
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
