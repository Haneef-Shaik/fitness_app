import { addDays, type DiarySummary } from '@fitlog/domain';

// H-14 model: what the analytics screen draws, from the domain's one diary summary. A day nobody logged is "not
// logged" (a gap, not a zero bar); a day with an unknown energy value is a known subtotal; an average says how many
// days it rests on and the calendar-day average is a separate figure (PRD 9.3, AC18).

export type RangePreset = 'week' | 'month';
export const RANGE_DAYS: Record<RangePreset, number> = { week: 7, month: 30 };

export function rangeFor(preset: RangePreset, today: string): { from: string; to: string } {
  return { from: addDays(today, 1 - RANGE_DAYS[preset]), to: today };
}

export type DayState = 'notLogged' | 'incomplete' | 'complete';
export interface DayBar {
  date: string;
  state: DayState;
  /** The known energy for the day; null when not logged or when no item states it. */
  kcal: number | null;
}
export interface AnalyticsModel {
  days: DayBar[];
  scaleMax: number;
  targetKcal: number | null;
  loggedDays: number;
  notLoggedDays: number;
  calendarDays: number;
  kcal: { average: number | null; averageDenominator: number; calendarDayAverage: number | null };
  protein: {
    evaluatedDays: number;
    adherentDays: number;
    excludedDays: number;
    average: number | null;
    averageDenominator: number;
  };
  kcalAdherence: { evaluatedDays: number; adherentDays: number; excludedDays: number };
}

export function analyticsModel(summary: DiarySummary): AnalyticsModel {
  const days: DayBar[] = summary.days.map((d) => ({
    date: d.date,
    state: !d.logged ? 'notLogged' : d.nutrients.kcal.incomplete ? 'incomplete' : 'complete',
    kcal: d.logged ? d.nutrients.kcal.known : null,
  }));
  const last = summary.days.at(-1);
  const targetKcal = last?.nutrients.kcal.target ?? null;
  const tallest = Math.max(0, ...days.map((d) => d.kcal ?? 0), targetKcal ?? 0);
  const { range } = summary;
  return {
    days,
    scaleMax: tallest > 0 ? tallest : 1,
    targetKcal,
    loggedDays: range.loggedDays,
    notLoggedDays: range.notLoggedDays,
    calendarDays: range.calendarDays,
    kcal: {
      average: range.nutrients.kcal.average,
      averageDenominator: range.nutrients.kcal.averageDenominator,
      calendarDayAverage: range.nutrients.kcal.calendarDayAverage,
    },
    protein: {
      ...range.adherence.protein,
      average: range.nutrients.protein.average,
      averageDenominator: range.nutrients.protein.averageDenominator,
    },
    kcalAdherence: range.adherence.kcal,
  };
}
