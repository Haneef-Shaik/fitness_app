import type { MealItem } from '@fitlog/domain';
import { DEFAULT_CATEGORIES } from './food-diary';

// Which meal "Add food" starts on. It is only a starting point: the member can change it before anything is added.

type DefaultMeal = (typeof DEFAULT_CATEGORIES)[number];

/** The hour of the day, 0 to 23, on the member's clock. */
export function localHour(now: Date, timezone: string): number {
  const hour = new Intl.DateTimeFormat('en-GB', {
    timeZone: timezone,
    hour: '2-digit',
    hourCycle: 'h23',
  })
    .formatToParts(now)
    .find((part) => part.type === 'hour')?.value;
  return Number(hour);
}

function usualMeal(hour: number): DefaultMeal {
  if (hour >= 4 && hour < 11) return 'breakfast';
  if (hour >= 11 && hour < 15) return 'lunch';
  if (hour >= 18 && hour < 23) return 'dinner';
  return 'snack';
}

/** How far through a list of the member's own names each meal sits. */
const PLACE: Record<DefaultMeal, number> = { breakfast: 0, lunch: 0.4, snack: 0.7, dinner: 1 };

const NEXT_BEST: Record<DefaultMeal, readonly DefaultMeal[]> = {
  breakfast: ['snack', 'lunch', 'dinner'],
  lunch: ['snack', 'dinner', 'breakfast'],
  dinner: ['snack', 'lunch', 'breakfast'],
  snack: ['dinner', 'lunch', 'breakfast'],
};

/**
 * The member's own meal for an hour of the day. A renamed meal keeps its place in the list, so when the usual meal is gone the
 * member's own name between its neighbours stands for it; then the nearest usual meal; then the first meal there is.
 */
export function mealForHour(categories: readonly string[], hour: number): string {
  const usual = usualMeal(hour);
  if (categories.includes(usual)) return usual;
  const at = DEFAULT_CATEGORIES.indexOf(usual);
  const placeOf = (meals: readonly string[]) =>
    meals.map((meal) => categories.indexOf(meal)).filter((index) => index >= 0);
  const from = Math.max(-1, ...placeOf(DEFAULT_CATEGORIES.slice(0, at))) + 1;
  const to = Math.min(categories.length, ...placeOf(DEFAULT_CATEGORIES.slice(at + 1)));
  const known = DEFAULT_CATEGORIES as readonly string[];
  const own = categories.slice(from, to).filter((name) => !known.includes(name));
  const picked = own[Math.round(PLACE[usual] * (own.length - 1))];
  return (
    picked ??
    NEXT_BEST[usual].find((meal) => categories.includes(meal)) ??
    categories[0] ??
    'breakfast'
  );
}

/**
 * The meal to start on. Today it is the one for the time of day. On another day the clock says nothing, so it is the first
 * meal with nothing in it yet.
 */
export function mealForAdding({
  categories,
  items,
  day,
  today,
  hour,
}: {
  categories: readonly string[];
  /** The member's diary; only the live items of `day` count. */
  items: readonly Pick<MealItem, 'category' | 'localDate' | 'deletedAt'>[];
  day: string;
  today: string;
  hour: number;
}): string {
  if (day !== today) {
    const used = new Set(
      items.filter((item) => !item.deletedAt && item.localDate === day).map((i) => i.category),
    );
    const open = categories.find((name) => !used.has(name));
    if (open) return open;
  }
  return mealForHour(categories, hour);
}
