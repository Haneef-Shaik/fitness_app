import { addDays, localDateAt, weekStart } from './calculations.ts';
import type { BodyEntry, Exercise, PerformedSet, WorkoutSession } from './models.ts';

// Body trends and goal progress (PRD 11.1, 11.2; AC19, AC42; MB-6). Everything is derived on read from the member's records,
// so an edited or deleted entry or set changes the result the next time it is read. The SQL twins in
// supabase/migrations/20261214090000_mb6_body_goals.sql follow the same rules, and the shared fixture
// packages/domain/fixtures/body-goals.v1.json checks both (003 §4.13).

/** Values compare exactly at the scale of every derived value (6 places), never as raw doubles. */
const micro = (value: number) => Math.round(value * 1_000_000);
const codeUnit = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const instant = (iso: string) => {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) throw new Error('Invalid time');
  return ms;
};

/** `weight` (kg), `bodyFat` (%) or a named measurement such as `measurement:waist`. */
export type BodyMetric = 'weight' | 'bodyFat' | `measurement:${string}`;
export type BodyRecord = Pick<
  BodyEntry,
  'id' | 'measuredAt' | 'localDate' | 'weightKg' | 'bodyFat' | 'measurements' | 'deletedAt'
>;
export interface DailyValue {
  localDate: string;
  value: number;
  entryId: string;
  measuredAt: string;
}
export interface Span {
  value: number;
  /** The number of measured days in the span: missing days are never filled in. */
  count: number;
  from: string;
  to: string;
}

function metricValue(entry: BodyRecord, metric: BodyMetric): number | null {
  if (metric === 'weight') return entry.weightKg;
  if (metric === 'bodyFat') return entry.bodyFat;
  const key = metric.slice('measurement:'.length);
  return Object.hasOwn(entry.measurements, key) ? (entry.measurements[key] ?? null) : null;
}

/**
 * One value per local day: the latest live entry that has the metric, by measured instant, then the greater id. An entry
 * without the metric (body fat only, a note) never displaces it. Sorted by date.
 */
export function bodyDailyValues(entries: readonly BodyRecord[], metric: BodyMetric): DailyValue[] {
  const days = new Map<string, DailyValue>();
  for (const entry of entries) {
    const value = metricValue(entry, metric);
    if (entry.deletedAt !== null || value === null) continue;
    const old = days.get(entry.localDate);
    const later =
      !old ||
      instant(entry.measuredAt) > instant(old.measuredAt) ||
      (instant(entry.measuredAt) === instant(old.measuredAt) &&
        codeUnit(entry.id, old.entryId) > 0);
    if (later)
      days.set(entry.localDate, {
        localDate: entry.localDate,
        value,
        entryId: entry.id,
        measuredAt: entry.measuredAt,
      });
  }
  return [...days.values()].sort((a, b) => codeUnit(a.localDate, b.localDate));
}

/** The latest daily value of the metric and its date; null when it was never measured. */
export function bodyLatest(entries: readonly BodyRecord[], metric: BodyMetric): DailyValue | null {
  return bodyDailyValues(entries, metric).at(-1) ?? null;
}

function spanMean(
  entries: readonly BodyRecord[],
  metric: BodyMetric,
  from: string,
  to: string,
): Span | null {
  const values = bodyDailyValues(entries, metric).filter(
    (d) => d.localDate >= from && d.localDate <= to,
  );
  if (!values.length) return null;
  return {
    value: values.reduce((sum, d) => sum + d.value, 0) / values.length,
    count: values.length,
    from,
    to,
  };
}

/** The seven-day mean on `date`: the daily values that exist from date − 6 to date, with their count. */
export function bodyMovingAverage(
  entries: readonly BodyRecord[],
  metric: BodyMetric,
  date: string,
): Span | null {
  return spanMean(entries, metric, addDays(date, -6), date);
}

/** The mean of the daily values in the local Monday-to-Sunday week that holds `date`, with their count. */
export function bodyWeekMean(
  entries: readonly BodyRecord[],
  metric: BodyMetric,
  date: string,
): Span | null {
  const from = weekStart(date);
  return spanMean(entries, metric, from, addDays(from, 6));
}

/** clamp((current − baseline) / (target − baseline), 0, 1); equal target and baseline is already met. */
function ratio(baseline: number, target: number, current: number) {
  const raw = micro(target) === micro(baseline) ? 1 : (current - baseline) / (target - baseline);
  return { progress: Math.max(0, Math.min(1, raw)), reached: raw >= 1 };
}

export interface NumericGoalInput {
  type: 'loss' | 'gain' | 'maintenance';
  baseline: number;
  target: number;
  rangeMin: number | null;
  rangeMax: number | null;
}
export type NumericGoalStatus =
  | { state: 'not_measured' }
  | { state: 'progress'; current: DailyValue; progress: number; reached: boolean }
  | { state: 'in_range' | 'outside_range'; current: DailyValue };

/** A body goal against the latest value of its metric (PRD 11.2). No value is Not measured, never 0 %. */
export function numericGoalStatus(
  goal: NumericGoalInput,
  current: DailyValue | null,
): NumericGoalStatus {
  if (current === null) return { state: 'not_measured' };
  if (goal.type === 'maintenance') {
    const low = goal.rangeMin ?? goal.target;
    const high = goal.rangeMax ?? goal.target;
    const inside = micro(current.value) >= micro(low) && micro(current.value) <= micro(high);
    return { state: inside ? 'in_range' : 'outside_range', current };
  }
  return { state: 'progress', current, ...ratio(goal.baseline, goal.target, current.value) };
}

/** One performed set with its session and its snapshotted exercise, as both the app and the SQL read build them. */
export interface StrengthFact {
  sessionId: string;
  sessionStatus: WorkoutSession['status'];
  sessionDeleted: boolean;
  /** The session's time zone: a set's local date is its performed instant there. */
  timezone: string;
  setId: string;
  setType: PerformedSet['type'];
  setDeleted: boolean;
  reps: number | null;
  loadKg: number | null;
  performedAt: string;
  exerciseId: string;
  exerciseVersion: number;
  loggingType: Exercise['type'];
  loadBasis: Exercise['loadBasis'];
}
export interface StrengthGoalInput {
  metric: 'max_load' | 'e1rm' | 'reps';
  exerciseId: string;
  exerciseVersion: number;
  loadBasis: 'total' | 'per_hand' | 'none';
  /** Reps goals only: the exact canonical load; 0 only for an unloaded bodyweight exercise. */
  fixedLoadKg: number | null;
  baseline: number;
  /** The set the baseline was taken from; null for a user-entered reference value. */
  baselineSetId: string | null;
  baselineCutoff: string;
  startDate: string;
  deadline: string | null;
  target: number;
}
export interface StrengthMeasure {
  value: number;
  setId: string;
  performedAt: string;
}
export type StrengthGoalStatus =
  | { state: 'baseline_needs_review' }
  | { state: 'baseline_only'; outsideWindow: StrengthMeasure | null }
  | {
      state: 'progress';
      current: StrengthMeasure;
      progress: number;
      reached: boolean;
      outsideWindow: StrengthMeasure | null;
    };

const COUNTED: ReadonlySet<PerformedSet['type']> = new Set(['working', 'drop', 'failure']);

/** The goal's metric for one set, or null when the set does not qualify for this goal at all (any date). */
function strengthValue(goal: StrengthGoalInput, f: StrengthFact): number | null {
  if (
    f.sessionStatus !== 'completed' ||
    f.sessionDeleted ||
    f.setDeleted ||
    !COUNTED.has(f.setType) ||
    f.exerciseId !== goal.exerciseId ||
    f.exerciseVersion !== goal.exerciseVersion ||
    f.loadBasis !== goal.loadBasis ||
    !(f.loggingType === 'resistance' || f.loggingType === 'bodyweight') ||
    f.reps === null
  )
    return null;
  if (goal.metric === 'max_load') return f.loadKg !== null && f.loadKg > 0 ? f.loadKg : null;
  if (goal.metric === 'e1rm')
    return f.loggingType === 'resistance' && f.reps <= 30 && f.loadKg !== null && f.loadKg > 0
      ? (f.loadKg * (30 + f.reps)) / 30
      : null;
  return goal.fixedLoadKg !== null && micro(f.loadKg ?? 0) === micro(goal.fixedLoadKg)
    ? f.reps
    : null;
}

/** The best measure: the highest value; an equal value later is not better (the earliest set keeps it). */
function best(list: StrengthMeasure[]): StrengthMeasure | null {
  return list.reduce<StrengthMeasure | null>((top, m) => {
    if (!top) return m;
    if (micro(m.value) !== micro(top.value)) return micro(m.value) > micro(top.value) ? m : top;
    const order = instant(m.performedAt) - instant(top.performedAt) || codeUnit(m.setId, top.setId);
    return order < 0 ? m : top;
  }, null);
}

/**
 * A strength goal (PRD 11.2, AC42). Only sets of the goal's exercise version and load basis, performed strictly after the
 * baseline cutoff, from the start date to the deadline (or today) count. Later sets are outside the window and never reach
 * the goal. A baseline set that is gone or changed suspends numeric progress.
 */
export function strengthGoalStatus(
  goal: StrengthGoalInput,
  facts: readonly StrengthFact[],
  today: string,
): StrengthGoalStatus {
  if (goal.baselineSetId !== null) {
    const source = facts.find((f) => f.setId === goal.baselineSetId);
    const value = source ? strengthValue(goal, source) : null;
    if (value === null || micro(value) !== micro(goal.baseline))
      return { state: 'baseline_needs_review' };
  }
  const end = goal.deadline ?? today;
  const cutoff = instant(goal.baselineCutoff);
  const inside: StrengthMeasure[] = [];
  const outside: StrengthMeasure[] = [];
  for (const f of facts) {
    const value = strengthValue(goal, f);
    if (value === null || instant(f.performedAt) <= cutoff) continue;
    const day = localDateAt(f.performedAt, f.timezone);
    const measure = { value, setId: f.setId, performedAt: f.performedAt };
    if (day >= goal.startDate && day <= end) inside.push(measure);
    else if (goal.deadline !== null && day > goal.deadline) outside.push(measure);
  }
  const current = best(inside);
  const outsideWindow = best(outside);
  if (!current) return { state: 'baseline_only', outsideWindow };
  return {
    state: 'progress',
    current,
    ...ratio(goal.baseline, goal.target, current.value),
    outsideWindow,
  };
}

/** The strength facts of the sessions the app holds: one per performed set, with its snapshotted exercise. */
export function strengthFacts(sessions: readonly WorkoutSession[]): StrengthFact[] {
  return sessions.flatMap((s) =>
    s.sets.flatMap((set) => {
      const exercise = s.instances.find((i) => i.id === set.instanceId)?.exercise;
      if (!exercise) return [];
      return [
        {
          sessionId: s.id,
          sessionStatus: s.status,
          sessionDeleted: s.deletedAt !== null,
          timezone: s.timezone,
          setId: set.id,
          setType: set.type,
          setDeleted: set.deletedAt !== null,
          reps: set.reps,
          loadKg: set.loadKg,
          performedAt: set.performedAt,
          exerciseId: exercise.id,
          exerciseVersion: exercise.version,
          loggingType: exercise.type,
          loadBasis: exercise.loadBasis,
        },
      ];
    }),
  );
}
