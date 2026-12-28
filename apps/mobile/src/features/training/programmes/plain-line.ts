import type { Prescription } from '@fitlog/domain';
import { formatCount, formatMeasure, formatNumber, t, tf } from '@/lib/i18n';

const MINUTE = 60;

/** "45 sec", "2 min", "2 min 30 sec". */
export function plainTime(seconds: number): string {
  const min = Math.floor(seconds / MINUTE);
  const sec = seconds % MINUTE;
  const minutes = formatMeasure(min, 'min');
  const rest = tf('measureValue', { value: formatNumber(sec), unit: t('unitSec') });
  if (min === 0) return rest;
  return sec === 0 ? minutes : `${minutes} ${rest}`;
}

const each = (sets: string, amount: string) => tf('plainEach', { sets, amount });

function work(e: Prescription): string {
  const sets = formatCount('setCount', e.sets);
  const { type } = e.exercise;
  if (type === 'timed') {
    const holds = formatCount('holdCount', e.sets);
    return e.durationSeconds === null ? holds : each(holds, plainTime(e.durationSeconds));
  }
  if (type === 'distance') {
    const amount =
      e.distanceMetres !== null
        ? formatMeasure(e.distanceMetres, 'm')
        : e.durationSeconds !== null
          ? plainTime(e.durationSeconds)
          : null;
    if (amount === null) return sets;
    // One run or ride is just that long; "1 set of" would only add words.
    return e.sets === 1 ? amount : each(sets, amount);
  }
  return each(
    sets,
    e.repsMin === e.repsMax
      ? formatCount('repCount', e.repsMin)
      : tf('plainReps', { min: formatNumber(e.repsMin), max: formatNumber(e.repsMax) }),
  );
}

/**
 * What an exercise asks for as a sentence: "3 sets of 5 to 8 reps". The rest is left out unless asked for, since the logger
 * times it by itself; the plan page and the editor are where someone looks it up.
 */
export function plainLine(e: Prescription, { rest = false }: { rest?: boolean } = {}): string {
  if (!rest || e.restSeconds === 0) return work(e);
  return tf('plainRest', { line: work(e), rest: plainTime(e.restSeconds) });
}
