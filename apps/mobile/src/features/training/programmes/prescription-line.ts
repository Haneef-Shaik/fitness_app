import type { Prescription } from '@fitlog/domain';
import { formatCount, formatMeasure, tf } from '@/lib/i18n';

/**
 * One line for a planned exercise, in what the exercise is measured by: "3 × 8 reps · rest 90 s" (a range when the
 * minimum and maximum differ), "3 × 30 s · rest 60 s" for a hold, "3 holds" when the plan sets no time, and the
 * distance for a run or a row.
 */
export function prescriptionLine(e: Prescription): string {
  const rest = formatMeasure(e.restSeconds, 's');
  const sets = String(e.sets);
  const { type } = e.exercise;
  if (type === 'distance' && e.distanceMetres !== null)
    return tf('planDistanceLine', { sets, distance: formatMeasure(e.distanceMetres, 'm'), rest });
  if (type === 'timed' || type === 'distance') {
    if (e.durationSeconds !== null)
      return tf('planHoldLine', { sets, time: formatMeasure(e.durationSeconds, 's'), rest });
    const count = type === 'timed' ? 'holdCount' : 'setCount';
    return tf('planOpenLine', { sets: formatCount(count, e.sets), rest });
  }
  return e.repsMin === e.repsMax
    ? tf('trainEditExerciseLineOne', { sets, reps: String(e.repsMin), rest })
    : tf('trainEditExerciseLine', {
        sets,
        min: String(e.repsMin),
        max: String(e.repsMax),
        rest,
      });
}
