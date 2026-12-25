import { addDays, trainingRecords, type WorkoutSession } from '@fitlog/domain';
import { progressionSeries } from './analytics-model';
import { firstAndLast } from './body-model';
import type { StrengthOption } from './goal-model';

/** The days the change of a lift is measured over, ending today. */
export const LIFT_PERIOD_DAYS = 90;
/** The lifts Progress lists before the rest are one tap away. */
export const MAIN_LIFTS = 5;

interface DayBest {
  readonly date: string;
  readonly value: number;
}
export interface LiftProgress {
  readonly key: string;
  readonly name: string;
  /** What the figures are: the estimated max, or the load when no set of the lift has an estimate. */
  readonly metric: 'e1rm' | 'load';
  /** The record held now, in kg. */
  readonly best: number;
  /** The days in the period with a figure for this lift. */
  readonly days: number;
  /** The best of the first and of the latest of those days; null with fewer than two. */
  readonly change: { readonly first: DayBest; readonly last: DayBest } | null;
}

export const liftKey = (o: Pick<StrengthOption, 'exerciseId' | 'exerciseVersion' | 'loadBasis'>) =>
  `${o.exerciseId}:${o.exerciseVersion}:${o.loadBasis}`;

/**
 * Each lift with a record: the record, and how the latest day compares with the first in the last 90 days. The first and the
 * latest day are compared, not the first and the record, so a lift that went down says so. Both ends use one metric. The
 * lifts trained on most days come first, then the ones trained last.
 */
export function liftProgress(sessions: readonly WorkoutSession[], today: string): LiftProgress[] {
  const range = { from: addDays(today, 1 - LIFT_PERIOD_DAYS), to: today };
  const lifts = trainingRecords(sessions).flatMap((record) => {
    const metric = record.e1rm ? ('e1rm' as const) : ('load' as const);
    const best = record.e1rm?.e1rmKg ?? record.maxLoad?.loadKg;
    if (!best || record.loadBasis === 'assistance') return [];
    const option = {
      exerciseId: record.exerciseId,
      exerciseVersion: record.exerciseVersion,
      loadBasis: record.loadBasis,
    };
    const days = progressionSeries(sessions, option, range).days.flatMap((d) =>
      d[metric] === null ? [] : [{ date: d.date, value: d[metric] }],
    );
    return [
      {
        key: liftKey(option),
        name: record.name,
        metric,
        best,
        days: days.length,
        latest: days.at(-1)?.date ?? '',
        change: firstAndLast(days),
      },
    ];
  });
  return lifts
    .sort(
      (a, b) => b.days - a.days || b.latest.localeCompare(a.latest) || a.name.localeCompare(b.name),
    )
    .map(({ latest: _latest, ...lift }) => lift);
}
