import { distinctKey, tidy } from './normalise.mjs';

// The scripted review every record passes before it counts (PRD 9.1, D9). The rules are listed in RULES so the evidence can
// state how many records each one refused. A refused record is dropped, never repaired: nothing is guessed, and a value that
// is missing stays missing (it is neither filled in nor read as 0).

export const RULES = Object.freeze({
  name: 'R1 name is 2 to 100 characters with letters and no link',
  energy: 'R2 kcal is stated and between 0 and 900 per 100 g',
  range: 'R3 each stated protein, carbs, fat and fibre is between 0 and 100 g per 100 g',
  mass: 'R4 stated protein, carbs and fat add up to at most 100.5 g per 100 g',
  atwater:
    'R5 stated kcal agrees with 4P+4C+9F (not over 20 kcal and 20 percent apart), checked only when all four are stated',
  portions: 'R6 every household portion has a name and a positive weight in grams',
});

const ENERGY_MAX = 900;
const MASS_TOLERANCE = 100.5;

const known = (value) => value !== null && value !== undefined;

/** Reasons a record is refused; empty when it passes. */
export function reviewRecord(record) {
  const reasons = [];
  const name = tidy(record.name);
  if (
    name.length < 2 ||
    name.length > 100 ||
    (name.match(/\p{L}/gu) ?? []).length < 2 ||
    /https?:|www\./i.test(name)
  )
    reasons.push(RULES.name);
  const n = record.nutrients ?? {};
  if (!known(n.kcal) || n.kcal < 0 || n.kcal > ENERGY_MAX) reasons.push(RULES.energy);
  const macros = ['protein', 'carbs', 'fat', 'fibre'];
  if (macros.some((key) => known(n[key]) && (n[key] < 0 || n[key] > 100)))
    reasons.push(RULES.range);
  const stated = ['protein', 'carbs', 'fat'].filter((key) => known(n[key]));
  if (stated.reduce((sum, key) => sum + n[key], 0) > MASS_TOLERANCE) reasons.push(RULES.mass);
  if (known(n.kcal) && stated.length === 3) {
    const derived = 4 * n.protein + 4 * n.carbs + 9 * n.fat;
    const gap = Math.abs(n.kcal - derived);
    if (gap > 20 && gap > 0.2 * Math.max(n.kcal, derived)) reasons.push(RULES.atwater);
  }
  const portions = record.portions ?? [];
  if (portions.some((p) => tidy(p.name) === '' || !(p.quantity > 0) || p.unit !== 'g'))
    reasons.push(RULES.portions);
  return { accepted: reasons.length === 0, reasons };
}

const completeness = (record) =>
  Object.values(record.nutrients).filter(known).length * 10 + (record.portions?.length ? 5 : 0);

/** One record per distinct food (name and brand): the most complete wins, ties go to the first. Returns what it dropped. */
export function dedupeByKey(records) {
  const best = new Map();
  let dropped = 0;
  for (const record of records) {
    const key = distinctKey(record.name, record.brand ?? '');
    const current = best.get(key);
    if (!current) best.set(key, record);
    else {
      dropped += 1;
      if (completeness(record) > completeness(current)) best.set(key, record);
    }
  }
  return { kept: [...best.values()], dropped };
}
