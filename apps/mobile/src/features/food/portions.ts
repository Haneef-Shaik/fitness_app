import {
  scaleMicronutrients,
  scaleNutrients,
  scalePortion,
  type Food,
  type FoodAmount,
  type Micronutrients,
  type Nutrients,
} from '@fitlog/domain';
import { t, type CopyKey } from '@/lib/i18n';
import { parseNumber } from './food-commands';
import type { Subject } from './food-search';
import type { LastPortion } from './recent-foods';

// H-05: the measures a food or recipe can be logged in, which one the sheet starts on, and what an amount of it holds.

export interface PortionChoice {
  key: string;
  label: string;
  /** What the amount field holds when this measure is chosen. */
  start: string;
  /** A weight or volume typed in its unit, or a number of portions. */
  kind: 'measure' | 'count';
}

export const UNIT_COPY: Record<'g' | 'ml' | 'serving', CopyKey> = {
  g: 'unitG',
  ml: 'foodUnitMl',
  serving: 'foodUnitServing',
};

/** A measure as a choice to press, where a lone "g" would be a word short. */
const MEASURE_COPY: Record<'g' | 'ml' | 'serving', CopyKey> = {
  g: 'foodInGrams',
  ml: 'foodInMl',
  serving: 'foodInServings',
};

type Serving = Food['servings'][number];

const REFERENCE = 'reference';
const PORTION = 'portion:';
const isPortion = (choice: string) => choice.startsWith(PORTION);

// The food tables name portions for a lab as well as for a kitchen. These words sort them; a name none of them matches is
// taken as the food's own unit ("1 banana").
const ODD =
  /\b(?:linear|cubic|surface) inch|\bNLEA\b|\bNFS\b|guideline amount|\byields?\b|\bquarts?\b|\blbs?\b/i;
const METRIC = /^[\d./]+ ?(?:g|gm|gms|grams?|ml)\b/i;
const IMPERIAL = /^[\d./]+ ?(?:fl )?oz\b/i;
const SPOON = /\b(?:tbsp|tsp|tablespoons?|teaspoons?)\b/i;
const CUP = /\bcups?\b/i;
const PACK = /\b(?:containers?|packages?|packs?|packets?|bags?|cans?|bottles?)\b/i;
const PART =
  /\b(?:slices?|wedges?|pieces?|chunks?|cubes?|strips?|sticks?|rings?|balls?|lea(?:f|ves)|sprigs?|sections?|flowerets?|kernels?|seeds?)\b/i;

/** More than this at once is a jar, a loaf or a whole melon, not a helping. */
const HELPING_MAX_KCAL = 500;
const HELPING_MAX_QUANTITY = 400;
/** A single one smaller than this (a raisin, a leaf) is not eaten one at a time. */
const BITE_QUANTITY = 15;

const enum Rank {
  Medium,
  Whole,
  Household,
  Pack,
  Small,
  Weight,
  Large,
  Imperial,
  Odd,
}
/** Ranks a food may start on. Past these its own unit is the plainer start. */
const LAST_NATURAL = Rank.Small;

function rankOf(serving: Serving, food: Food): Rank {
  const { name, quantity } = serving;
  if (ODD.test(name)) return Rank.Odd;
  if (IMPERIAL.test(name)) return Rank.Imperial;
  const { kcal } = food.nutrients;
  const energy = kcal === null ? 0 : (kcal * quantity) / food.referenceQuantity;
  if (quantity > HELPING_MAX_QUANTITY || energy > HELPING_MAX_KCAL) return Rank.Large;
  if (METRIC.test(name)) return Rank.Weight;
  if (SPOON.test(name)) return Rank.Small;
  if (CUP.test(name)) return Rank.Household;
  const single = !/^\d/.test(name) || /^1 /.test(name);
  if (quantity < BITE_QUANTITY && single) return Rank.Small;
  if (PACK.test(name)) return Rank.Pack;
  if (PART.test(name) || !single) return Rank.Household;
  return /\bmedium\b/i.test(name) ? Rank.Medium : Rank.Whole;
}

function foodChoices(food: Food): PortionChoice[] {
  const ranked = food.servings
    .filter((serving) => serving.unit === food.referenceUnit)
    .map((serving) => ({ serving, rank: rankOf(serving, food) }))
    .sort((a, b) => a.rank - b.rank);
  const best = ranked[0];
  const reference: PortionChoice = {
    key: REFERENCE,
    label: t(MEASURE_COPY[food.referenceUnit]),
    // A pack that only names a weight ("30 g") starts on that weight, typed in grams.
    start: String(best?.rank === Rank.Weight ? best.serving.quantity : food.referenceQuantity),
    kind: food.referenceUnit === 'serving' ? 'count' : 'measure',
  };
  const portions = ranked.map(
    ({ serving }): PortionChoice => ({
      key: `${PORTION}${serving.name}`,
      label: serving.name,
      start: '1',
      kind: 'count',
    }),
  );
  // The food's own unit always comes first or second, so grams are one tap away.
  return best && best.rank <= LAST_NATURAL
    ? [portions[0]!, reference, ...portions.slice(1)]
    : [reference, ...portions];
}

/** The measures to offer, the one to start on first: the food's natural portion when it has one, otherwise its own unit. */
export function choicesFor(subject: Subject): PortionChoice[] {
  if (subject.kind === 'food') return foodChoices(subject.food);
  const { cookedYield } = subject.recipe;
  return [
    { key: 'serving', label: t('foodInServings'), start: '1', kind: 'count' },
    ...(cookedYield
      ? [
          {
            key: cookedYield.unit,
            label: t(MEASURE_COPY[cookedYield.unit]),
            start: String(cookedYield.quantity),
            kind: 'measure' as const,
          },
        ]
      : []),
  ];
}

/**
 * What the sheet opens on: the amount logged last time, when one was given and the food can still be logged that way, else the
 * first measure at its usual start.
 */
export function startFrom(
  subject: Subject,
  choices: readonly PortionChoice[],
  last?: LastPortion,
): { choice: string; amount: string } {
  const first = choices[0]!;
  const usual = { choice: first.key, amount: first.start };
  if (!last || subject.kind !== 'food') return usual;
  const { portion, quantity, unit } = last;
  if (!portion)
    return unit === subject.food.referenceUnit
      ? { choice: REFERENCE, amount: String(quantity) }
      : usual;
  const key = `${PORTION}${portion.name}`;
  return choices.some((choice) => choice.key === key)
    ? { choice: key, amount: String(portion.count) }
    : usual;
}

export const amountOfChoice = (food: Food, choice: string, count: number): FoodAmount =>
  isPortion(choice)
    ? { kind: 'portion', name: choice.slice(PORTION.length), count }
    : { kind: 'reference', quantity: count, unit: food.referenceUnit };

/** A typed amount as a number above zero, or null: the preview never guesses. */
function readAmount(amount: string): number | null {
  try {
    const n = parseNumber(amount);
    return n !== null && n > 0 ? n : null;
  } catch {
    return null;
  }
}

/** The values for an amount, or null when the amount cannot be read. */
export function previewNutrients(
  subject: Subject,
  choice: string,
  amount: string,
): Nutrients | null {
  const n = readAmount(amount);
  if (n === null) return null;
  try {
    if (subject.kind === 'food')
      return scalePortion(subject.food, amountOfChoice(subject.food, choice, n)).nutrients;
    const { recipe } = subject;
    const servings =
      choice === 'serving' || !recipe.cookedYield
        ? n
        : (n / recipe.cookedYield.quantity) * recipe.yieldServings;
    return scaleNutrients(recipe.nutrients, servings);
  } catch {
    return null;
  }
}

/** What the chosen amount of a food states beyond the macros. A recipe's are worked out by the server on Add. */
export function previewMicronutrients(
  subject: Subject,
  choice: string,
  amount: string,
): Micronutrients | undefined {
  const n = readAmount(amount);
  if (n === null || subject.kind === 'recipe' || !subject.food.micronutrients) return undefined;
  try {
    const { ratio } = scalePortion(subject.food, amountOfChoice(subject.food, choice, n));
    return scaleMicronutrients(subject.food.micronutrients, ratio);
  } catch {
    return undefined;
  }
}

/** A counted portion with what it weighs, so the member sees exactly what is added; null for an amount typed as a weight. */
export function portionWeight(
  subject: Subject,
  choice: string,
  amount: string,
): { count: number; name: string; quantity: number; unit: Food['referenceUnit'] } | null {
  const n = readAmount(amount);
  if (n === null || subject.kind === 'recipe' || !isPortion(choice)) return null;
  const name = choice.slice(PORTION.length);
  const serving = subject.food.servings.find((entry) => entry.name === name);
  return serving ? { count: n, name, quantity: n * serving.quantity, unit: serving.unit } : null;
}

const WEIGHT_STEP = 10;
const round = (n: number) => String(Math.round(n * 100) / 100);

/** The amount one press of − or + away. It never reaches zero, and text that is not a number goes back to the start. */
export function stepAmount(choice: PortionChoice, amount: string, by: -1 | 1): string {
  const n = readAmount(amount);
  if (n === null) return choice.start;
  if (choice.kind === 'count') {
    if (by > 0) return round(n < 1 ? 1 : n + 1);
    return round(n > 1 ? Math.max(n - 1, 0.5) : Math.min(n, 0.5));
  }
  const step = by > 0 ? (n < WEIGHT_STEP ? 1 : WEIGHT_STEP) : n <= WEIGHT_STEP ? 1 : WEIGHT_STEP;
  return round(by > 0 ? n + step : Math.max(n - step, Math.min(n, 1)));
}
