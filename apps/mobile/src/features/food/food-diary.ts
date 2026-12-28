import {
  addDays,
  NUTRIENT_KEYS,
  summariseDiary,
  type DayNutrient,
  type DaySummary,
  type MealItem,
  type NutrientKey,
} from '@fitlog/domain';
import type { LoggedMeal } from '@/data/logged-portion';
import type { CopyKey } from '@/lib/i18n';

// Pure diary helpers for the Food screens (SC-4). A value no item states is unknown, never zero (AC18): these functions
// hand the screens `null` for it and the screens print a dash or "Not logged", never "0".

export const DEFAULT_CATEGORIES = ['breakfast', 'lunch', 'dinner', 'snack'] as const;
export const DEFAULT_CATEGORY_KEYS: readonly CopyKey[] = DEFAULT_CATEGORIES;

/** A real calendar date: 31 February is refused, not rolled into March. */
export const isDate = (value: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(value);
};

export const shiftDay = (date: string, days: number) => addDays(date, days);

/** The nutrients the diary card shows (fibre is tracked but not drawn on the card). */
export const CARD_METRICS: readonly NutrientKey[] = NUTRIENT_KEYS.filter((key) => key !== 'fibre');

export interface FigureRow {
  key: NutrientKey;
  known: number | null;
  target: number | null;
  incomplete: boolean;
  coverage: { known: number; total: number } | null;
  remaining: RemainingLine | null;
}
export interface DayFigures {
  logged: boolean;
  rows: FigureRow[];
}

export type RemainingLine =
  | { kind: 'reached' }
  | { kind: 'left'; amount: number }
  | { kind: 'over'; amount: number }
  | { kind: 'overAtLeast'; amount: number };

/** A total as the summaries show it, in whole grams and calories; unknown stays unknown. Portions keep their decimals. */
export const wholeFigure = (value: number | null): number | null =>
  value === null ? null : Math.round(value);

/**
 * What is left or over for one nutrient, taken between the whole figures on screen so that they add up. Over target is
 * allowed and stated. With an unknown component the known subtotal is only a lower bound, so under target says nothing
 * and over target says "at least".
 */
export function remainingLine(nutrient: DayNutrient): RemainingLine | null {
  const known = wholeFigure(nutrient.known);
  const target = wholeFigure(nutrient.target);
  if (known === null || target === null) return null;
  const left = target - known;
  if (left < 0) return { kind: nutrient.incomplete ? 'overAtLeast' : 'over', amount: -left };
  if (nutrient.incomplete) return null;
  return left === 0 ? { kind: 'reached' } : { kind: 'left', amount: left };
}

export function dayFigures(summary: DaySummary): DayFigures {
  return {
    logged: summary.logged,
    rows: CARD_METRICS.map((key) => {
      const n = summary.nutrients[key];
      return {
        key,
        known: wholeFigure(n.known),
        target: wholeFigure(n.target),
        incomplete: n.incomplete,
        coverage:
          n.coverage === null || n.unknownCount === 0
            ? null
            : { known: n.knownCount, total: n.knownCount + n.unknownCount },
        remaining: remainingLine(n),
      };
    }),
  };
}

export interface MealGroup {
  category: string;
  items: LoggedMeal[];
}

/** A day's live items by category, in the order of `categories`, then any category only the history holds. */
export function groupMeals(
  items: readonly LoggedMeal[],
  categories: readonly string[],
): MealGroup[] {
  const live = items.filter((item) => !item.deletedAt);
  const all = categoriesWithHistory(categories, live);
  return all.map((category) => ({
    category,
    items: live.filter((item) => item.category === category),
  }));
}

/** The categories the member keeps, then any label a past item used that the list no longer has (history is kept). */
export function categoriesWithHistory(
  categories: readonly string[],
  items: readonly MealItem[],
): string[] {
  const seen = new Set(categories);
  const extra: string[] = [];
  for (const item of items)
    if (!item.deletedAt && !seen.has(item.category)) {
      seen.add(item.category);
      extra.push(item.category);
    }
  return [...categories, ...extra];
}

/** One meal's totals; a value any item lacks stays a flagged known subtotal. */
export function mealTotals(items: readonly MealItem[]): Record<NutrientKey, DayNutrient> {
  const date = items[0]?.localDate ?? '2000-01-01';
  return summariseDiary(items, [], date, date).days[0]!.nutrients;
}

export interface FoodFailure {
  code: string | null;
  message: string;
}
const NETWORK = /network|fetch|timeout|timed out|offline|connection/i;
const REPLACE = /confirm to replace/i;

/**
 * The copy for a refused or failed send. The server's own words (SQL, ids, tokens) are never shown: the code picks the
 * message (22023 invalid input, 40001 stale or already there, 42501 not found or not yours), a connection failure says so.
 */
export function failureCopy(failure: FoodFailure): CopyKey {
  if (failure.code === '40001' && REPLACE.test(failure.message)) return 'foodTargetReplace';
  if (failure.code === '22023') return 'foodErrInvalid';
  if (failure.code === '40001') return 'foodErrChanged';
  if (failure.code === '42501') return 'foodErrNotFound';
  if (!failure.code && NETWORK.test(failure.message)) return 'foodErrOffline';
  return 'foodErrGeneral';
}
