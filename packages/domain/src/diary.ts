import { addDays } from './calculations.ts';
import { NUTRIENT_KEYS, type MaybeNutrients, type NutrientKey } from './food.ts';

// MB-5 diary maths (PRD 9.3, AC18). SQL mirrors this in public.diary_summary_v1 and both run the one fixture,
// packages/domain/fixtures/food-diary.v1.json. A value no item states is unknown, never zero: a day with an unknown
// component shows its known subtotal flagged incomplete, an unlogged day is "not logged" (not fasting), remaining may be
// negative, and an average says how many days it rests on.

export interface DiaryItem {
  localDate: string;
  nutrients: MaybeNutrients;
  /** Only confirmed, non-deleted items count. */
  confirmed: boolean;
  deletedAt: string | null;
}
export interface DiaryTarget {
  effectiveDate: string;
  kcal: number | null;
  protein: number | null;
  carbs: number | null;
  fat: number | null;
  fibre: number | null;
}

export interface DayNutrient {
  /** Sum of the values that are known; null when none is (or the day is not logged). */
  known: number | null;
  knownCount: number;
  unknownCount: number;
  incomplete: boolean;
  /** Share of the day's items that state this value; null when nothing is logged. */
  coverage: number | null;
  target: number | null;
  /** Target minus the known value; negative when over. Null when either is unknown. */
  remaining: number | null;
  /** Known over target, only when nothing is unknown: an incomplete value gets no falsely precise ring. */
  progress: number | null;
}
export interface DaySummary {
  date: string;
  itemCount: number;
  logged: boolean;
  nutrients: Record<NutrientKey, DayNutrient>;
}
export interface RangeNutrient {
  known: number | null;
  daysWithKnown: number;
  completeDays: number;
  incompleteDays: number;
  /** Known sum over the days that state a value (the denominator below); null when none does. */
  average: number | null;
  averageDenominator: number;
  /** Days that state a value over logged days; null when nothing is logged. */
  coverage: number | null;
  /** Known sum over every calendar day in the range, a separate figure that counts unlogged days as absent. */
  calendarDayAverage: number | null;
}
export interface Adherence {
  evaluatedDays: number;
  adherentDays: number;
  excludedDays: number;
  percent: number | null;
}
export interface RangeSummary {
  from: string;
  to: string;
  calendarDays: number;
  loggedDays: number;
  notLoggedDays: number;
  nutrients: Record<NutrientKey, RangeNutrient>;
  adherence: { kcal: Adherence; protein: Adherence };
}
export interface DiarySummary {
  days: DaySummary[];
  range: RangeSummary;
}

/** The target in force on `date`: the one with the latest effective date on or before it. */
export function targetInEffect(targets: readonly DiaryTarget[], date: string): DiaryTarget | null {
  let found: DiaryTarget | null = null;
  for (const target of targets)
    if (target.effectiveDate <= date && (!found || target.effectiveDate > found.effectiveDate))
      found = target;
  return found;
}

const KCAL_BAND = 0.1;
export const MAX_SUMMARY_DAYS = 400;

function daySummary(
  date: string,
  items: readonly DiaryItem[],
  target: DiaryTarget | null,
): DaySummary {
  const nutrients = Object.fromEntries(
    NUTRIENT_KEYS.map((key) => {
      const known = items.flatMap((i) => (i.nutrients[key] === null ? [] : [i.nutrients[key]]));
      const goal = target?.[key] ?? null;
      const value = known.length ? known.reduce((a, b) => a + b, 0) : null;
      const unknownCount = items.length - known.length;
      return [
        key,
        {
          known: value,
          knownCount: known.length,
          unknownCount,
          incomplete: unknownCount > 0,
          coverage: items.length ? known.length / items.length : null,
          target: goal,
          remaining: value === null || goal === null ? null : goal - value,
          progress:
            value === null || goal === null || goal <= 0 || unknownCount > 0 ? null : value / goal,
        },
      ];
    }),
  ) as Record<NutrientKey, DayNutrient>;
  return { date, itemCount: items.length, logged: items.length > 0, nutrients };
}

const adherence = (evaluated: boolean[], loggedDays: number): Adherence => ({
  evaluatedDays: evaluated.length,
  adherentDays: evaluated.filter(Boolean).length,
  excludedDays: loggedDays - evaluated.length,
  percent: evaluated.length ? (100 * evaluated.filter(Boolean).length) / evaluated.length : null,
});

/** One summary row per calendar day from `from` to `to`, and the range's figures (default adherence: kcal ±10%, protein ≥ target). */
export function summariseDiary(
  items: readonly DiaryItem[],
  targets: readonly DiaryTarget[],
  from: string,
  to: string,
): DiarySummary {
  const calendarDays =
    Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;
  if (!(calendarDays >= 1) || calendarDays > MAX_SUMMARY_DAYS)
    throw new Error('Invalid date range');
  const counted = items.filter((i) => i.confirmed && !i.deletedAt);
  const days: DaySummary[] = [];
  for (let n = 0; n < calendarDays; n++) {
    const date = addDays(from, n);
    days.push(
      daySummary(
        date,
        counted.filter((i) => i.localDate === date),
        targetInEffect(targets, date),
      ),
    );
  }
  const logged = days.filter((d) => d.logged);
  const nutrients = Object.fromEntries(
    NUTRIENT_KEYS.map((key) => {
      const withKnown = logged.filter((d) => d.nutrients[key].known !== null);
      const sum = withKnown.length
        ? withKnown.reduce((a, d) => a + (d.nutrients[key].known ?? 0), 0)
        : null;
      return [
        key,
        {
          known: sum,
          daysWithKnown: withKnown.length,
          completeDays: logged.filter((d) => !d.nutrients[key].incomplete).length,
          incompleteDays: logged.filter((d) => d.nutrients[key].incomplete).length,
          average: sum === null ? null : sum / withKnown.length,
          averageDenominator: withKnown.length,
          coverage: logged.length ? withKnown.length / logged.length : null,
          calendarDayAverage: sum === null ? null : sum / calendarDays,
        },
      ];
    }),
  ) as Record<NutrientKey, RangeNutrient>;
  const kcalDays = logged.flatMap((d) => {
    const n = d.nutrients.kcal;
    return n.incomplete || n.known === null || n.target === null || n.target <= 0
      ? []
      : [Math.abs(n.known - n.target) <= KCAL_BAND * n.target];
  });
  const proteinDays = logged.flatMap((d) => {
    const n = d.nutrients.protein;
    return n.incomplete || n.known === null || n.target === null ? [] : [n.known >= n.target];
  });
  return {
    days,
    range: {
      from,
      to,
      calendarDays,
      loggedDays: logged.length,
      notLoggedDays: calendarDays - logged.length,
      nutrients,
      adherence: {
        kcal: adherence(kcalDays, logged.length),
        protein: adherence(proteinDays, logged.length),
      },
    },
  };
}
