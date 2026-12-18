import {
  performedSetSchema,
  sessionSummary,
  trainingRecords,
  validateSetForExercise,
  type Exercise,
  type PerformedSet,
  type WorkoutSession,
} from '@fitlog/domain';
import { KG_PER_LB, weightFromKg } from '@/lib/i18n';

/**
 * F-04 as plain data (AP-2, PRD 8.1): the draft of a finished workout's sets, what saving it changes, and what that recomputes.
 * A draft never carries a time: the start, end and pauses are not here, so a set edit cannot move them. Only `correctWorkoutTimes`
 * does that, and only when the member asks for it.
 */
export interface DraftRow {
  reps: string;
  load: string;
  removed: boolean;
}
export type Draft = Readonly<Record<string, DraftRow>>;
type Unit = 'kg' | 'lb';

export interface Changes {
  /** The whole set with its new values; the store raises its revision. */
  edits: PerformedSet[];
  removals: string[];
  /** Sets whose typed values cannot be saved; nothing is sent for them. */
  invalid: string[];
}

const round = (value: number, digits: number) => Math.round(value * 10 ** digits) / 10 ** digits;
const WHOLE = /^\d+$/;
const DECIMAL = /^\d+([.,]\d+)?$/;
/** A typed number, or null when empty. Anything that is not plain digits (an exponent, hex, a sign) is NaN, so it is flagged, never read as a number. */
const typed = (value: string, pattern: RegExp) => {
  const text = value.trim();
  if (text === '') return null;
  return pattern.test(text) ? Number(text.replace(',', '.')) : Number.NaN;
};

/** Reps and load can be typed here for resistance and bodyweight work; timed and distance work is edited on its own screen. */
export const isLifting = (exercise: Exercise) =>
  exercise.type === 'resistance' || exercise.type === 'bodyweight';

const byTime = (a: PerformedSet, b: PerformedSet) =>
  Date.parse(a.performedAt) - Date.parse(b.performedAt) || (a.id < b.id ? -1 : 1);

/** A workout's sets that are still there, in the order they were done. */
export function editableSets(workout: WorkoutSession, instanceId?: string): PerformedSet[] {
  return workout.sets
    .filter((s) => !s.deletedAt && (instanceId === undefined || s.instanceId === instanceId))
    .sort(byTime);
}

const shownLoad = (set: PerformedSet, unit: Unit) =>
  set.loadKg === null ? '' : String(round(weightFromKg(set.loadKg, unit), 2));

export function startDraft(workout: WorkoutSession, unit: Unit): Draft {
  return Object.fromEntries(
    editableSets(workout).map((s) => [
      s.id,
      { reps: s.reps === null ? '' : String(s.reps), load: shownLoad(s, unit), removed: false },
    ]),
  );
}

/** The draft as the member sees it: what they touched laid over the workout as it is now, so an untouched row follows a sync. */
export function mergeDraft(
  base: Draft,
  touched: Readonly<Record<string, Partial<DraftRow>>>,
): Draft {
  return Object.fromEntries(
    Object.entries(base).map(([id, row]) => [id, touched[id] ? { ...row, ...touched[id] } : row]),
  );
}

export function setRow(draft: Draft, setId: string, patch: Partial<DraftRow>): Draft {
  const row = draft[setId];
  return row ? { ...draft, [setId]: { ...row, ...patch } } : draft;
}

/** What saving would do. An untouched field keeps the stored kilograms, so the two-place text in pounds never drifts them. */
export function changesOf(workout: WorkoutSession, draft: Draft, unit: Unit): Changes {
  const changes: Changes = { edits: [], removals: [], invalid: [] };
  for (const set of editableSets(workout)) {
    const row = draft[set.id];
    const instance = workout.instances.find((i) => i.id === set.instanceId);
    if (!row || !instance) continue;
    if (row.removed) {
      changes.removals.push(set.id);
      continue;
    }
    if (!isLifting(instance.exercise)) continue;
    const reps = typed(row.reps, WHOLE);
    const load = typed(row.load, DECIMAL);
    const stored = shownLoad(set, unit);
    const sameLoad = load === (stored === '' ? null : Number(stored));
    const next: PerformedSet = {
      ...set,
      reps,
      loadKg: sameLoad
        ? set.loadKg
        : load === null
          ? null
          : round(unit === 'lb' ? load * KG_PER_LB : load, 6),
    };
    if (next.reps === set.reps && next.loadKg === set.loadKg) continue;
    try {
      performedSetSchema.parse(next);
      validateSetForExercise(next, instance.exercise);
      changes.edits.push(next);
    } catch {
      changes.invalid.push(set.id);
    }
  }
  return changes;
}

export interface Outcome {
  volume: { before: number | null; after: number | null };
  workingSets: { before: number; after: number };
  /** Each exercise of the workout with its best e1RM across the whole history, before and after the save. */
  records: { name: string; before: number | null; after: number | null; moved: boolean }[];
}

const bestE1rm = (sessions: readonly WorkoutSession[]) =>
  new Map(trainingRecords(sessions).map((r) => [`${r.exerciseId}:${r.exerciseVersion}`, r]));

/** What the save recomputed (AC17): the workout's volume and set count, and each of its exercises' best e1RM. */
export function outcomeOf(
  before: readonly WorkoutSession[],
  after: readonly WorkoutSession[],
  workoutId: string,
): Outcome {
  const was = before.find((s) => s.id === workoutId);
  const now = after.find((s) => s.id === workoutId);
  if (!was || !now) throw new Error('Workout not found');
  const oldRecords = bestE1rm(before);
  const newRecords = bestE1rm(after);
  const seen = new Set<string>();
  const records: Outcome['records'] = [];
  for (const instance of was.instances) {
    const key = `${instance.exercise.id}:${instance.exercise.version}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const a = oldRecords.get(key)?.e1rm?.e1rmKg ?? null;
    const b = newRecords.get(key)?.e1rm?.e1rmKg ?? null;
    if (a === null && b === null) continue;
    records.push({
      name: instance.exercise.name,
      before: a,
      after: b,
      moved: a === null || b === null ? a !== b : Math.abs(a - b) > 1e-9,
    });
  }
  const was1 = sessionSummary(was);
  const now1 = sessionSummary(now);
  return {
    volume: { before: was1.volume, after: now1.volume },
    workingSets: { before: was1.workingSets, after: now1.workingSets },
    records,
  };
}
