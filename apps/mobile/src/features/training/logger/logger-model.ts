import type { Exercise, PerformedSet, SessionInstance, WorkoutSession } from '@fitlog/domain';
import {
  formatCount,
  formatMeasureNumber,
  formatNumber,
  tf,
  unitLabel,
  weightFromKg,
  withUnit,
} from '@/lib/i18n';

/** Pure helpers for the live logger (SC-1). Every visible string goes through the catalog or a formatter. */

export type WeightUnit = 'kg' | 'lb';

const pad = (n: number) => formatNumber(n).padStart(2, formatNumber(0));

/** A running clock, `1:24` or `1:02:05`; never negative. */
export function clockText(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(s / 3600);
  const minutes = Math.floor((s % 3600) / 60);
  const seconds = s % 60;
  return hours > 0
    ? tf('loggerClockHours', {
        hours: formatNumber(hours),
        minutes: pad(minutes),
        seconds: pad(seconds),
      })
    : tf('loggerClock', { minutes: formatNumber(minutes), seconds: pad(seconds) });
}

/** A load in the member's unit without the unit, for the big figure. */
export function loadFigure(kg: number | null, unit: WeightUnit): string {
  return formatMeasureNumber(kg === null ? null : weightFromKg(kg, unit), unit);
}

export function loadText(kg: number, unit: WeightUnit): string {
  return withUnit(loadFigure(kg, unit), unit);
}

/** One set in words: `80 kg × 8`, `12 reps`, `45 s`, `400 m · 90 s`. */
export function setValueText(set: PerformedSet, exercise: Exercise, unit: WeightUnit): string {
  if (exercise.type === 'timed' || exercise.type === 'distance') {
    const time = withUnit(formatMeasureNumber(set.durationSeconds, 's'), 's');
    return exercise.type === 'distance' && set.distanceMetres !== null
      ? `${withUnit(formatMeasureNumber(set.distanceMetres, 'm'), 'm')} · ${time}`
      : time;
  }
  if (set.reps === null) return formatMeasureNumber(null, 'kg');
  if (set.loadKg === null || (exercise.type === 'bodyweight' && set.loadKg === 0))
    return formatCount('repCount', set.reps);
  return tf('loggerSetValue', { load: loadText(set.loadKg, unit), reps: formatNumber(set.reps) });
}

export function unitName(unit: WeightUnit): string {
  return unitLabel(unit);
}

export interface Prefill {
  loadKg: number | null;
  reps: number | null;
  durationSeconds: number | null;
  distanceMetres: number | null;
}

type Field = keyof Prefill;

/**
 * PRD 7.2 prefill, field by field: the explicit prescription (or the AP-3 target taken for it), then the matching set of the previous
 * session (same position), then the preceding set of this workout, then empty. A prefill is only a
 * suggestion; nothing is performed until Log set.
 */
export function prefillFor(
  instance: SessionInstance,
  liveSets: readonly PerformedSet[],
  prior: { sets: readonly PerformedSet[] } | null,
): Prefill {
  const p = instance.prescription;
  // AP-3: a target the member has taken stands in for the plan's numbers. One only proposed changes nothing.
  const taken =
    instance.progression?.decision === 'accepted' ? instance.progression.proposed : null;
  const planned: Prefill = {
    loadKg: taken?.loadKg ?? p?.loadKg ?? null,
    reps: taken?.reps ?? p?.repsMin ?? null,
    durationSeconds: taken?.durationSeconds ?? p?.durationSeconds ?? null,
    distanceMetres: p?.distanceMetres ?? null,
  };
  const matching = prior?.sets[liveSets.length] ?? null;
  const preceding = liveSets.at(-1) ?? null;
  const pick = (field: Field) => planned[field] ?? matching?.[field] ?? preceding?.[field] ?? null;
  return {
    loadKg: pick('loadKg'),
    reps: pick('reps'),
    durationSeconds: pick('durationSeconds'),
    distanceMetres: pick('distanceMetres'),
  };
}

export type SyncLine = 'review' | 'offline' | 'syncing' | 'durable' | 'pending' | 'synced';

/**
 * What the logger says about this workout's sync (PRD 19.3: pending, durable, synced or rejected). A
 * review comes first; "offline" only while something still waits; "durable" right after a commit.
 * Never "saved to cloud" for a local write (PRD 20.1).
 */
export function syncLine(
  workout: WorkoutSession,
  state: { offline: boolean; syncing: boolean; justSaved: boolean; review: boolean },
): SyncLine {
  if (state.review || workout.syncState === 'conflict') return 'review';
  if (workout.syncState === 'synced') return 'synced';
  if (state.offline) return 'offline';
  if (state.justSaved) return 'durable';
  return state.syncing ? 'syncing' : 'pending';
}

/**
 * The length of the rest the last set started, in seconds (the durable deadline less when that set was performed). It does
 * not read the clock, so a screen that reads the clock only now and then can still show it right. Null with no live set
 * or no rest.
 */
export function restTotal(workout: WorkoutSession): number | null {
  if (!workout.restDeadline) return null;
  const last = workout.sets
    .filter((s) => !s.deletedAt)
    .reduce<PerformedSet | null>(
      (latest, s) =>
        !latest || Date.parse(s.performedAt) > Date.parse(latest.performedAt) ? s : latest,
      null,
    );
  return last
    ? Math.round((Date.parse(workout.restDeadline) - Date.parse(last.performedAt)) / 1000)
    : null;
}

/** Seconds of rest left and the rest the last commit started, from the durable deadline. Null when not resting. */
export function restState(
  workout: WorkoutSession,
  nowMs: number,
): { remaining: number; total: number } | null {
  if (!workout.restDeadline) return null;
  const remaining = Math.ceil((Date.parse(workout.restDeadline) - nowMs) / 1000);
  if (!(remaining > 0)) return null;
  return { remaining, total: Math.max(restTotal(workout) ?? remaining, remaining) };
}

/** An instance's live sets in the order they were performed (a sync can return them in any order). */
export const liveSetsOf = (workout: WorkoutSession, instanceId: string) =>
  workout.sets
    .filter((s) => s.instanceId === instanceId && !s.deletedAt)
    .sort(
      (a, b) =>
        Date.parse(a.performedAt) - Date.parse(b.performedAt) ||
        (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    );

/**
 * Sets done against sets planned: each instance counts its plan or, beyond it, what was logged. A skipped exercise (also
 * one swapped out) plans nothing more, but what was performed on it stays counted.
 */
export function setProgress(workout: WorkoutSession): { done: number; total: number } {
  return workout.instances.reduce(
    (sum, i) => {
      const done = liveSetsOf(workout, i.id).length;
      const planned = i.skipped ? 0 : (i.prescription?.sets ?? 0);
      return { done: sum.done + done, total: sum.total + Math.max(done, planned) };
    },
    { done: 0, total: 0 },
  );
}

/** The next exercise after `index` that is not skipped. */
export function upNext(
  workout: WorkoutSession,
  index: number,
): { index: number; name: string; sets: number | null } | null {
  const found = workout.instances.findIndex((i, n) => n > index && !i.skipped);
  const next = found >= 0 ? workout.instances[found] : undefined;
  return next
    ? { index: found, name: next.exercise.name, sets: next.prescription?.sets ?? null }
    : null;
}
