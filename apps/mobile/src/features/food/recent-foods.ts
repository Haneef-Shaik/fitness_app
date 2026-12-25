import type { Food, MealItem } from '@fitlog/domain';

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
