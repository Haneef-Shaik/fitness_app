import type { Food, MealItem } from '@fitlog/domain';
import type { LoggedMeal, LoggedPortion } from '@/data/logged-portion';

/** How many recent foods a search opens with: a week's usual ones, before the list of everything. */
export const MAX_RECENT = 8;

/**
 * The foods this member logged last, newest first, each once. Only what is on the device and can still be logged: a deleted
 * entry, an archived food and a quick add (which names no food) are left out.
 */
export function recentFoods(
  meals: readonly MealItem[],
  foods: readonly Food[],
  limit = MAX_RECENT,
): Food[] {
  const loggable = new Map(foods.filter((food) => !food.archived).map((food) => [food.id, food]));
  const newest = meals
    .filter((item) => !item.deletedAt && item.foodId !== null)
    .sort((a, b) => b.consumedAt.localeCompare(a.consumedAt));
  const ids = [...new Set(newest.map((item) => item.foodId!))];
  return ids.flatMap((id) => loggable.get(id) ?? []).slice(0, limit);
}

/** How much of a food was logged last, and what it held. */
export interface LastPortion {
  readonly quantity: number;
  readonly unit: string;
  readonly kcal: number | null;
  /** The household portion it was counted in, such as 2 × katori; null for a plain amount. */
  readonly portion: LoggedPortion | null;
}

/** The latest entry of each food the member logged, by food id. */
export function lastPortions(meals: readonly LoggedMeal[]): ReadonlyMap<string, LastPortion> {
  const latest = new Map<string, LoggedMeal>();
  for (const item of meals) {
    if (item.deletedAt || item.foodId === null) continue;
    const seen = latest.get(item.foodId);
    if (!seen || item.consumedAt > seen.consumedAt) latest.set(item.foodId, item);
  }
  return new Map(
    [...latest].map(([id, item]) => [
      id,
      {
        quantity: item.quantity,
        unit: item.unit,
        kcal: item.nutrients.kcal,
        portion: item.portion ?? null,
      },
    ]),
  );
}
