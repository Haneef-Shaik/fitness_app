import {
  bodyLatest,
  numericGoalStatus,
  strengthFacts,
  strengthGoalStatus,
  type BodyRecord,
  type Goal,
  type TodayGoalProgress,
  type WorkoutSession,
} from '@fitlog/domain';
import type { CopyKey } from '@/lib/i18n';

// Goals (J-01…J-04; PRD 11.2, AC19, AC42). Progress comes only from the MB-6 rules that Today uses too: numericGoalStatus
// on the latest daily weight, strengthGoalStatus on the strength facts. A strength goal is built from a set the member did
// (or a reference value), for one exercise version and load basis; assisted exercises are not offered.

/** A goal's progress on `today`, exactly as Today computes it (packages/domain today.ts). */
export function goalProgressFor(
  goal: Goal,
  records: { body: readonly BodyRecord[]; sessions: readonly WorkoutSession[] },
  today: string,
): TodayGoalProgress {
  if (goal.type === 'custom') return { state: 'manual' };
  if (goal.type !== 'strength')
    return numericGoalStatus({ ...goal, type: goal.type }, bodyLatest(records.body, 'weight'));
  const { exerciseId, exerciseVersion, loadBasis, metric } = goal;
  if (
    exerciseId === null ||
    exerciseVersion === null ||
    loadBasis === null ||
    !(metric === 'max_load' || metric === 'e1rm' || metric === 'reps')
  )
    return { state: 'baseline_needs_review' };
  return strengthGoalStatus(
    { ...goal, metric, exerciseId, exerciseVersion, loadBasis },
    strengthFacts(records.sessions),
    today,
  );
}

export const GOAL_STATUSES = ['active', 'paused', 'completed'] as const;
export function goalGroups(goals: readonly Goal[]) {
  return GOAL_STATUSES.map((status) => ({
    status,
    goals: goals.filter((g) => g.deletedAt === null && g.status === status),
  })).filter((group) => group.goals.length > 0);
}

export interface StrengthOption {
  exerciseId: string;
  exerciseVersion: number;
  loadBasis: 'total' | 'per_hand' | 'none';
  name: string;
  type: 'resistance' | 'bodyweight';
}
export type StrengthMetric = 'max_load' | 'e1rm' | 'reps';
export interface BaselineCandidate {
  setId: string;
  performedAt: string;
  localDate: string;
  reps: number;
  loadKg: number | null;
  value: number;
}

const COUNTED = new Set(['working', 'drop', 'failure']);
const live = (sessions: readonly WorkoutSession[]) =>
  sessions.filter((s) => s.status === 'completed' && s.deletedAt === null);

/** Each exercise version and load basis with a completed eligible set; assistance is unsupported (PRD 11.2). */
export function strengthOptions(sessions: readonly WorkoutSession[]): StrengthOption[] {
  const found = new Map<string, StrengthOption>();
  for (const s of live(sessions))
    for (const set of s.sets) {
      const ex = s.instances.find((i) => i.id === set.instanceId)?.exercise;
      if (!ex || set.deletedAt !== null || !COUNTED.has(set.type)) continue;
      if (ex.loadBasis === 'assistance' || !(ex.type === 'resistance' || ex.type === 'bodyweight'))
        continue;
      const key = `${ex.id}\u0000${ex.version}\u0000${ex.loadBasis}`;
      if (!found.has(key))
        found.set(key, {
          exerciseId: ex.id,
          exerciseVersion: ex.version,
          loadBasis: ex.loadBasis,
          name: ex.name,
          type: ex.type,
        });
    }
  return [...found.values()].sort(
    (a, b) => a.name.localeCompare(b.name) || a.exerciseVersion - b.exerciseVersion,
  );
}

/** The metric's value for one set, by the same rule as packages/domain strengthGoalStatus; null if it does not qualify. */
function metricOf(
  metric: StrengthMetric,
  option: StrengthOption,
  reps: number,
  loadKg: number | null,
  fixedLoadKg: number | null,
) {
  if (metric === 'max_load') return loadKg !== null && loadKg > 0 ? loadKg : null;
  if (metric === 'e1rm')
    return option.type === 'resistance' && reps <= 30 && loadKg !== null && loadKg > 0
      ? (loadKg * (30 + reps)) / 30
      : null;
  return fixedLoadKg !== null && Math.round((loadKg ?? 0) * 1e6) === Math.round(fixedLoadKg * 1e6)
    ? reps
    : null;
}

/** Sets the member may choose as the baseline, newest first, each with the goal metric's value. */
export function baselineCandidates(
  sessions: readonly WorkoutSession[],
  option: StrengthOption,
  metric: StrengthMetric,
  fixedLoadKg: number | null,
): BaselineCandidate[] {
  const out: BaselineCandidate[] = [];
  for (const s of live(sessions))
    for (const set of s.sets) {
      const ex = s.instances.find((i) => i.id === set.instanceId)?.exercise;
      if (!ex || set.deletedAt !== null || !COUNTED.has(set.type) || set.reps === null) continue;
      if (
        ex.id !== option.exerciseId ||
        ex.version !== option.exerciseVersion ||
        ex.loadBasis !== option.loadBasis
      )
        continue;
      const value = metricOf(metric, option, set.reps, set.loadKg, fixedLoadKg);
      if (value !== null)
        out.push({
          setId: set.id,
          performedAt: set.performedAt,
          localDate: s.localDate,
          reps: set.reps,
          loadKg: set.loadKg,
          value,
        });
    }
  return out.sort((a, b) => Date.parse(b.performedAt) - Date.parse(a.performedAt));
}

export interface GoalDraftFields {
  name: string;
  baseline: string;
  target: string;
  rangeMin: string;
  rangeMax: string;
  deadline: string;
}
export type GoalCheck =
  | {
      ok: true;
      baseline: number;
      target: number;
      rangeMin: number | null;
      rangeMax: number | null;
      deadline: string | null;
    }
  | { ok: false; error: CopyKey };

/** A number as typed (a comma works as the decimal point); null when it is not one. */
export const typedNumber = (text: string) => {
  const t = text.trim().replace(',', '.');
  const n = /^\d+(\.\d+)?$/.test(t) ? Number(t) : null;
  return n !== null && Number.isFinite(n) ? n : null;
};
const isDate = (value: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) &&
  new Date(`${value}T00:00:00Z`).toISOString().startsWith(value);

/**
 * A numeric goal's fields, checked (PRD 11.2): positive values, a maintenance range low ≤ high, start ≤ target date. The first
 * problem is the first on the form; the name is last there, and is filled in from the target.
 */
export function validateGoalDraft(
  type: Goal['type'],
  d: GoalDraftFields,
  today: string,
): GoalCheck {
  const baseline = typedNumber(d.baseline);
  const target = typedNumber(d.target);
  if (type !== 'custom' && (baseline === null || baseline <= 0))
    return { ok: false, error: 'goalErrBaseline' };
  let rangeMin: number | null = null;
  let rangeMax: number | null = null;
  if (type === 'maintenance') {
    rangeMin = typedNumber(d.rangeMin);
    rangeMax = typedNumber(d.rangeMax);
    if (rangeMin === null || rangeMax === null || rangeMin <= 0 || rangeMin > rangeMax)
      return { ok: false, error: 'goalErrRange' };
  } else if (type !== 'custom' && (target === null || target <= 0))
    return { ok: false, error: 'goalErrTarget' };
  // A target on the wrong side of the start would read as already reached.
  if (
    baseline !== null &&
    target !== null &&
    ((type === 'loss' && target >= baseline) || (type === 'gain' && target <= baseline))
  )
    return { ok: false, error: type === 'loss' ? 'goalErrLossTarget' : 'goalErrGainTarget' };
  const deadline = d.deadline.trim() || null;
  if (deadline !== null && (!isDate(deadline) || deadline < today))
    return { ok: false, error: 'goalErrDeadline' };
  if (!d.name.trim() || d.name.trim().length > 100) return { ok: false, error: 'goalErrName' };
  const fallback = type === 'maintenance' ? ((rangeMin ?? 0) + (rangeMax ?? 0)) / 2 : 0;
  return {
    ok: true,
    baseline: baseline ?? 0,
    target: target ?? fallback,
    rangeMin,
    rangeMax,
    deadline,
  };
}
