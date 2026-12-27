import type { Exercise, PerformedSet, SessionInstance, WorkoutSession } from '@fitlog/domain';
import {
  formatCount,
  formatMeasureNumber,
  formatNumber,
  tf,
  unitLabel,
  formatWeight,
  weightFromKg,
  withUnit,
} from '@/lib/i18n';
import { openingIndex } from '../session/follow-swap';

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

/** An estimated one-rep max in the member's unit, to one decimal: it is an estimate, so more would mislead. */
export const estimatedMaxText = (kg: number | null, unit: WeightUnit): string =>
  kg === null
    ? formatWeight(null, unit)
    : withUnit(formatNumber(weightFromKg(kg, unit), { maximumFractionDigits: 1 }), unit);

/** One set in words: `80 kg × 8`, `12 reps`, `45 s`, `400 m · 90 s`. */
export function setValueText(
  set: Pick<PerformedSet, 'reps' | 'loadKg' | 'durationSeconds' | 'distanceMetres'>,
  exercise: Exercise,
  unit: WeightUnit,
): string {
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

/** Closer than this is the same number: a weight kept in kg and shown in pounds comes back a hair off. */
const SAME_NUMBER = 0.01;

/**
 * PRD 7.2 prefill, field by field: the explicit prescription (or the AP-3 target taken for it), then the matching set of the previous
 * session (same position), then the preceding set of this workout, then empty. A number the member changed
 * in the newest working set is kept for the next one, so a new weight is entered once and not at every set; reps or time below
 * the plan's are not. A prefill is only a suggestion; nothing is performed until Log set.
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
  const suggested = (field: Field, position: number) =>
    planned[field] ?? prior?.sets[position]?.[field] ?? liveSets[position - 1]?.[field] ?? null;
  const last = liveSets.findLastIndex((s) => s.type === 'working' || s.type === 'failure');
  const pick = (field: Field) => {
    const lifted = liveSets[last]?.[field] ?? null;
    const asked = suggested(field, last);
    const changed = lifted !== null && (asked === null || Math.abs(lifted - asked) >= SAME_NUMBER);
    // Falling short of the plan's reps or time does not lower what the next set aims for.
    const short = field !== 'loadKg' && lifted !== null && lifted < (planned[field] ?? 0);
    return changed && !short ? lifted : suggested(field, liveSets.length);
  };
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

/** The sets that use up a plan: every one but the warm-ups, which come on top of it. */
export const setsTowardPlan = (workout: WorkoutSession, instanceId: string) =>
  liveSetsOf(workout, instanceId).filter((s) => s.type !== 'warmup').length;

/** The exercises a workout really trained: those with a set logged beyond its warm-ups. */
export const trainedIn = (workout: WorkoutSession): SessionInstance[] =>
  workout.instances.filter((i) => setsTowardPlan(workout, i.id) > 0);

/**
 * Sets done against sets planned: each instance counts its plan or, beyond it, what was logged, with its warm-ups on top. A
 * skipped exercise (also one swapped out) plans nothing more, but what was performed on it stays counted.
 */
export function setProgress(workout: WorkoutSession): { done: number; total: number } {
  return workout.instances.reduce(
    (sum, i) => {
      const done = liveSetsOf(workout, i.id).length;
      const planned = i.skipped ? 0 : (i.prescription?.sets ?? 0);
      const toward = setsTowardPlan(workout, i.id);
      return {
        done: sum.done + done,
        total: sum.total + done - toward + Math.max(toward, planned),
      };
    },
    { done: 0, total: 0 },
  );
}

/** Every planned set of the exercise is logged. Work with no plan has no end, so it is never "done". */
export function exerciseDone(workout: WorkoutSession, instance: SessionInstance): boolean {
  const planned = instance.skipped ? 0 : (instance.prescription?.sets ?? 0);
  return planned > 0 && setsTowardPlan(workout, instance.id) >= planned;
}

/** Something is left to do on it: planned sets, or an extra with no plan that has not been started. */
const hasWorkLeft = (workout: WorkoutSession, item: SessionInstance) =>
  !item.skipped &&
  ((item.prescription?.sets ?? 0) > 0
    ? !exerciseDone(workout, item)
    : liveSetsOf(workout, item.id).length === 0);

/** Where to go once an exercise is done: the next one with work left, or an earlier one that was passed over. */
export function nextToDo(
  workout: WorkoutSession,
  index: number,
): { index: number; name: string } | null {
  const order = workout.instances.map((_, n) => n);
  const found = [...order.slice(index + 1), ...order.slice(0, index)].find((n) => {
    const item = workout.instances[n]!;
    if (!hasWorkLeft(workout, item)) return false;
    // Going back is only for planned work: an earlier extra has no number that says it is unfinished.
    return n > index || (item.prescription?.sets ?? 0) > 0;
  });
  return found === undefined
    ? null
    : { index: found, name: workout.instances[found]!.exercise.name };
}

/** Where to go when a rest is over: on from the exercise just logged once it is done; null to stay. */
export function afterRest(workout: WorkoutSession, index: number): number | null {
  const current = workout.instances[index];
  if (!current || newestSet(workout)?.instanceId !== current.id) return null;
  return exerciseDone(workout, current) ? (nextToDo(workout, index)?.index ?? null) : null;
}

/** A plan that leaves the reps open (a superset made while training) names no number to aim for. */
const isOpenRange = (p: { repsMin: number; repsMax: number }) => p.repsMin <= 1 && p.repsMax >= 100;

/** What the plan asks of each set, in one quiet line; null when it asks for nothing in particular. */
export function aimText(instance: SessionInstance): string | null {
  const plan = instance.prescription;
  if (!plan) return null;
  const { type } = instance.exercise;
  if (type === 'distance' && plan.distanceMetres !== null)
    return tf('loggerAim', {
      value: withUnit(formatMeasureNumber(plan.distanceMetres, 'm'), 'm'),
    });
  if (type === 'timed' || type === 'distance')
    return plan.durationSeconds === null
      ? null
      : tf('loggerAimHold', {
          time: withUnit(formatMeasureNumber(plan.durationSeconds, 's'), 's'),
        });
  if (isOpenRange(plan)) return null;
  return plan.repsMin === plan.repsMax
    ? tf('loggerAim', { value: formatCount('repCount', plan.repsMin) })
    : tf('loggerAimRange', { min: formatNumber(plan.repsMin), max: formatNumber(plan.repsMax) });
}

const newestSet = (workout: WorkoutSession) =>
  workout.sets.reduce<PerformedSet | null>(
    (last, s) =>
      s.deletedAt || (last && Date.parse(last.performedAt) >= Date.parse(s.performedAt)) ? last : s,
    null,
  );

/**
 * Where a workout opens, so coming back to it (a locked phone, a closed app) goes on where the member was: the exercise of
 * the newest set, its superset partner whose turn it is (`turnAfter`), or the one to do next when that exercise is done or
 * was swapped out.
 */
export function resumeIndex(
  workout: WorkoutSession | undefined,
  turnAfter: (instanceId: string) => string | null = () => null,
): number {
  if (!workout) return 0;
  const newest = newestSet(workout);
  const at = workout.instances.findIndex((i) => i.id === newest?.instanceId);
  if (!newest || at < 0) return openingIndex(workout.instances);
  const current = workout.instances[at]!;
  if (current.skipped) return nextToDo(workout, at)?.index ?? openingIndex(workout.instances);
  const turn = newest.type === 'warmup' ? null : turnAfter(newest.instanceId);
  const partner = workout.instances.findIndex((i) => i.id === turn);
  if (partner >= 0) return partner;
  return exerciseDone(workout, current) ? (nextToDo(workout, at)?.index ?? at) : at;
}

/** The next exercise after `index` with work left. */
export function upNext(
  workout: WorkoutSession,
  index: number,
): { index: number; name: string; sets: number | null } | null {
  const found = workout.instances.findIndex((i, n) => n > index && hasWorkLeft(workout, i));
  const next = found >= 0 ? workout.instances[found] : undefined;
  return next
    ? { index: found, name: next.exercise.name, sets: next.prescription?.sets ?? null }
    : null;
}
