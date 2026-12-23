// The sheet on which the owner marks which answers a member would have had to correct (PRD 10.3, human correction rate). It
// stays beside the meals. A re-run never loses a mark: it stays with its answer while that answer is unchanged, and a marked
// answer that this run does not cover (fewer models, a meal not yet asked again) is carried over.

import { NUTRIENTS } from './meals.mjs';

const MARK = '  Needs correcting (yes/no):';
const MEAL = '  Meal: ';
const shown = (value) => value ?? '?';
/** A blank line separates answers, so no text inside one may hold a line break. */
const oneLine = (value) => String(value).replace(/\s+/g, ' ');

function food({ name, quantity, unit, nutrients }) {
  const [energy, ...rest] = NUTRIENTS;
  const values = rest.map((key) => `${key} ${shown(nutrients[key])}`).join(', ');
  const portion = `${shown(quantity)} ${oneLine(unit ?? '')}`;
  return `  ${oneLine(name)}: ${portion}, ${shown(nutrients[energy])} kcal, ${values}`;
}

const entry = ({ mealId, model, kind, text, items }) =>
  [
    `${mealId} · ${model} · ${kind}`,
    ...(text ? [`${MEAL}${oneLine(text)}`] : []),
    ...items.map(food),
  ].join('\n');

const header = (answer) => answer.split('\n')[0];
/** What a mark was given to: the answer itself, whatever the meal's words say now. */
const marked = (answer) =>
  answer
    .split('\n')
    .filter((line) => !line.startsWith(MEAL))
    .join('\n');

const marks = (sheet) =>
  sheet
    .split('\n\n')
    .map((block) => block.trimEnd().split(`\n${MARK}`))
    .filter((parts) => parts.length === 2)
    .map(([answer, mark]) => ({ answer, mark }));

export function reviewSheet(records, previous) {
  const before = marks(previous);
  const kept = new Map(before.map(({ answer, mark }) => [marked(answer), mark]));
  const answers = records.filter((record) => record.status === 'answered').map(entry);
  const covered = new Set(answers.map(header));
  const blocks = [
    ...answers.map((answer) => `${answer}\n${MARK}${kept.get(marked(answer)) ?? ''}`),
    ...before
      .filter(({ answer, mark }) => mark.trim() && !covered.has(header(answer)))
      .map(({ answer, mark }) => `${answer}\n${MARK}${mark}`),
  ];
  return `${blocks.join('\n\n')}\n`;
}
