import { addDays, bodyDailyValues, type BodyMetric, type BodyRecord } from '@fitlog/domain';
import {
  formatDay,
  formatLifted,
  formatMeasure,
  tf,
  weightFromKg,
  type MeasureUnit,
} from '@/lib/i18n';
import { firstAndLast } from './body-model';
import { metricFigure, metricText, type Units } from './body-text';

export interface Dated {
  readonly date: string;
  readonly value: number;
}

const rounded = (value: number, digits: number) => {
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
};

/**
 * "Up 5 kg since 17 Oct": a change in plain words, with no word on whether it is good. The difference is taken between the
 * two figures as they are shown, so it always adds up with them, and a change too small to show reads as the same. The first
 * day names its year unless `today`, the day it is read, is in the same one.
 */
export function changeText(
  first: Dated,
  last: Dated,
  digits: number,
  today: string,
  amount: (difference: number) => string,
): string {
  const difference = rounded(rounded(last.value, digits) - rounded(first.value, digits), digits);
  const date = formatDay(first.date, today);
  if (difference === 0) return tf('changeSame', { date });
  return tf(difference > 0 ? 'changeUp' : 'changeDown', {
    amount: amount(Math.abs(difference)),
    date,
  });
}

/** A lift's figure to one decimal: an estimate is not known to ten grams. */
const oneDecimal = (value: number, unit: Units['weightUnit']) =>
  formatMeasure(rounded(value, 1), unit);
export const liftText = (kg: number, unit: Units['weightUnit']) =>
  oneDecimal(weightFromKg(kg, unit), unit);
export function liftChangeText(
  { first, last }: { first: Dated; last: Dated },
  unit: Units['weightUnit'],
  today: string,
): string {
  const shown = (d: Dated): Dated => ({ ...d, value: weightFromKg(d.value, unit) });
  return changeText(shown(first), shown(last), 1, today, (difference) =>
    oneDecimal(difference, unit),
  );
}

/** The change of a body metric in the member's unit. */
export function bodyChangeText(
  metric: BodyMetric,
  change: { first: Dated; last: Dated },
  units: Units,
  today: string,
): string {
  const shown = (d: Dated): Dated => ({ ...d, value: metricFigure(metric, d.value, units).value });
  const unit: MeasureUnit | null = metricFigure(metric, change.first.value, units).unit;
  // The digits each unit is shown with: two for a weight, one for a length or a percentage.
  const digits = metric === 'weight' ? 2 : 1;
  return changeText(shown(change.first), shown(change.last), digits, today, (difference) =>
    unit === null ? metricText(metric, difference, units) : formatMeasure(difference, unit),
  );
}

/** The first and the latest measured day of the last `days` days; null with fewer than two. */
export function bodyChangeOver(
  entries: readonly BodyRecord[],
  metric: BodyMetric,
  today: string,
  days: number,
): { first: Dated; last: Dated } | null {
  const from = addDays(today, 1 - days);
  return firstAndLast(
    bodyDailyValues(entries, metric)
      .filter((d) => d.localDate >= from && d.localDate <= today)
      .map((d) => ({ date: d.localDate, value: d.value })),
  );
}

/** The heaviest week of a range. Weeks are not compared with each other: the first and the last may be part weeks. */
export function mostWeekText(
  weeks: readonly { week: string; volumeKgReps: number | null }[],
  unit: Units['weightUnit'],
  today: string,
): string | null {
  const most = weeks.reduce<{ week: string; volume: number } | null>(
    (best, w) =>
      w.volumeKgReps !== null && w.volumeKgReps > (best?.volume ?? 0)
        ? { week: w.week, volume: w.volumeKgReps }
        : best,
    null,
  );
  if (!most || weeks.length < 2) return null;
  return tf('chartMost', {
    value: formatLifted(most.volume, unit),
    date: formatDay(most.week, today),
  });
}
