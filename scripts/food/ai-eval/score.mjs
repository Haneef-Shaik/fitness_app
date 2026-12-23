// How far a set of answers is from the weighed truth (AI-2; PRD 10.3). Whole meals are compared, so no dish name has to be
// matched. An unknown value on either side is left out and counted out of `n`: it is never read as zero.

import { NUTRIENTS } from './meals.mjs';

const GRAM_UNITS = ['g', 'gm', 'gram'];
const unitOf = (unit) =>
  String(unit ?? '')
    .trim()
    .toLowerCase()
    .replace(/(ss)es$/, '$1')
    .replace(/([^s])s$/, '$1');

const sum = (values) => values.reduce((total, value) => total + value, 0);
const mean = (values) => (values.length ? sum(values) / values.length : null);

/** The model's total for a meal, or null when any of its foods has no value. */
export const predicted = (items, key) =>
  items.some((item) => item.nutrients[key] === null)
    ? null
    : sum(items.map((item) => item.nutrients[key]));

function nutrient(answered, key) {
  const pairs = answered
    .map((record) => ({ truth: record.truth[key], guess: predicted(record.items, key) }))
    .filter(({ truth, guess }) => truth !== null && guess !== null);
  const errors = pairs.map(({ truth, guess }) => guess - truth);
  const absolute = errors.map(Math.abs);
  const weighed = sum(pairs.map(({ truth }) => truth));
  return {
    n: pairs.length,
    mae: mean(absolute),
    bias: mean(errors),
    wape: weighed > 0 ? sum(absolute) / weighed : null,
  };
}

/** The relative error of the amount, where the answer's unit is grams, or the meal's own count unit; else null. */
export function portionError({ items, grams, count }) {
  if (items.some((item) => item.quantity === null)) return null;
  const off = (truth) => Math.abs(sum(items.map((item) => item.quantity)) - truth) / truth;
  if (items.every((item) => GRAM_UNITS.includes(unitOf(item.unit)))) return off(grams);
  if (count && items.length === 1 && unitOf(items[0].unit) === unitOf(count.unit))
    return off(count.quantity);
  return null;
}

/**
 * `failed` records are the model's own failures (no food seen, or an answer that cannot be used). `unanswered` and `missing`
 * are calls that never got an answer, which say nothing about the model.
 */
export function scoreGroup(records) {
  const answered = records.filter((record) => record.status === 'answered');
  const failed = records.filter((record) => record.status === 'failed');
  const portions = answered.map(portionError).filter((error) => error !== null);
  return {
    attempted: answered.length + failed.length,
    answered: answered.length,
    failed: failed.length,
    failures: failed.reduce(
      (counts, { code }) => ({ ...counts, [code]: (counts[code] ?? 0) + 1 }),
      {},
    ),
    unanswered: records.length - answered.length - failed.length,
    nutrients: Object.fromEntries(NUTRIENTS.map((key) => [key, nutrient(answered, key)])),
    portion: { n: portions.length, error: mean(portions) },
  };
}
