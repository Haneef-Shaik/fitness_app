import type { Prescription } from '@fitlog/domain';
import { formatMeasure, tf } from '@/lib/i18n';

/** One line for a planned exercise: "3 × 8 reps · rest 90 s", or a rep range when the minimum and maximum differ. */
export const prescriptionLine = (e: Prescription): string =>
  e.repsMin === e.repsMax
    ? tf('trainEditExerciseLineOne', {
        sets: String(e.sets),
        reps: String(e.repsMin),
        rest: formatMeasure(e.restSeconds, 's'),
      })
    : tf('trainEditExerciseLine', {
        sets: String(e.sets),
        min: String(e.repsMin),
        max: String(e.repsMax),
        rest: formatMeasure(e.restSeconds, 's'),
      });
