// The sheet on which the owner marks which answers a member would have had to correct (PRD 10.3, human correction rate). It
// stays beside the meals. A re-run keeps a mark whose answer has not changed.

import { NUTRIENTS } from './meals.mjs';

const MARK = '  Needs correcting (yes/no):';
const shown = (value) => value ?? '?';

function food({ name, quantity, unit, nutrients }) {
  const [energy, ...rest] = NUTRIENTS;
  const values = rest.map((key) => `${key} ${shown(nutrients[key])}`).join(', ');
  return `  ${name}: ${shown(quantity)} ${unit ?? ''}, ${shown(nutrients[energy])} kcal, ${values}`;
}

const entry = ({ mealId, model, kind, text, items }) =>
  [`${mealId} · ${model} · ${kind}`, ...(text ? [`  Meal: ${text}`] : []), ...items.map(food)].join(
    '\n',
  );

/** What the owner wrote after the mark, by the answer it was written under. */
const marks = (sheet) =>
  new Map(
    sheet
      .split('\n\n')
      .map((block) => block.trimEnd().split(`\n${MARK}`))
      .filter((parts) => parts.length === 2),
  );

export function reviewSheet(records, previous) {
  const kept = marks(previous);
  const blocks = records
    .filter((record) => record.status === 'answered')
    .map(entry)
    .map((answer) => `${answer}\n${MARK}${kept.get(answer) ?? ''}`);
  return `${blocks.join('\n\n')}\n`;
}
