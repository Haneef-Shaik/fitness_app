import {
  epley,
  trainingRecords,
  type Exercise,
  type ExerciseRecords,
  type PerformedSet,
  type WorkoutSession,
} from '@fitlog/domain';

/**
 * Live personal records (PRD 8.2, docs/22 E-11). A set is compared with the member's completed history
 * plus the sets logged earlier in this workout, using the MB-4 record rules (`trainingRecords`): equality
 * is never a new record, warm-ups and assisted work never count. The result is provisional until the
 * workout is completed. Only a heavier load or a better e1RM celebrates; a first performance and a rep
 * record are quiet labels. The screen calls this once, for the set it just committed, so a later edit of
 * an old set can never replay a celebration.
 */
export type LiveRecordKind = 'maxLoad' | 'e1rm' | 'reps' | 'first';

export interface RecordSetValue {
  loadKg: number | null;
  reps: number | null;
  e1rmKg: number | null;
}

export interface LiveRecord {
  setId: string;
  kind: LiveRecordKind;
  celebrate: boolean;
  provisional: boolean;
  exerciseName: string;
  loadKg: number | null;
  reps: number | null;
  e1rmKg: number | null;
  /** The e1RM gain over the record it beats; only ever positive, null when there is no gain to show. */
  e1rmDeltaKg: number | null;
  /** Before as a share of now, in the measure the record is about (load for maxLoad, e1RM for e1rm), for the bars. */
  beforeShare: number;
  before: RecordSetValue | null;
}

const MICRO = 1_000_000;
const micro = (kg: number) => Math.round(kg * MICRO);
const COUNTED: ReadonlySet<PerformedSet['type']> = new Set(['working', 'drop', 'failure']);

const instant = (s: PerformedSet) => Date.parse(s.performedAt);
const earlier = (a: PerformedSet, b: PerformedSet) =>
  instant(a) < instant(b) || (instant(a) === instant(b) && a.id < b.id);

const sameVersion = (a: Exercise, b: Exercise) => a.id === b.id && a.version === b.version;

/**
 * The sessions that did this exercise version. Records are worked out per exercise version, so these give the same records
 * for it as the whole history does; the rest of a heavy member's history (every other exercise) is never scanned. That scan
 * was about 55 ms of JS on the reference phone each time the logger asked, in front of the next press (SC-1.perf).
 */
export function sessionsWithExercise(
  sessions: readonly WorkoutSession[],
  exercise: Exercise,
): WorkoutSession[] {
  return sessions.filter((s) => s.instances.some((i) => sameVersion(i.exercise, exercise)));
}

/** The completed history this set is measured against: other sessions, plus this workout's earlier sets. */
function baseline(
  sessions: readonly WorkoutSession[],
  workout: WorkoutSession,
  target: PerformedSet,
  exercise: Exercise,
): WorkoutSession[] {
  const before: WorkoutSession = {
    ...workout,
    status: 'completed',
    deletedAt: null,
    sets: workout.sets.filter((s) => s.id !== target.id && earlier(s, target)),
  };
  return [...sessionsWithExercise(sessions, exercise).filter((s) => s.id !== workout.id), before];
}

function valueOf(sessions: readonly WorkoutSession[], setId: string): RecordSetValue | null {
  for (const s of sessions) {
    const found = s.sets.find((x) => x.id === setId);
    const exercise = found && s.instances.find((i) => i.id === found.instanceId)?.exercise;
    if (found && exercise)
      return { loadKg: found.loadKg, reps: found.reps, e1rmKg: epley(found, exercise) };
  }
  return null;
}

type Beat = { kind: LiveRecordKind; holderSetId: string | null };

function beaten(records: ExerciseRecords | undefined, set: PerformedSet, e1rm: number | null) {
  if (!records) return { kind: 'first', holderSetId: null } satisfies Beat;
  const load = set.loadKg;
  if (load !== null && load > 0 && e1rm !== null) {
    if (!records.maxLoad || micro(load) > micro(records.maxLoad.loadKg))
      return { kind: 'maxLoad', holderSetId: records.maxLoad?.setId ?? null } satisfies Beat;
  }
  if (e1rm !== null && (!records.e1rm || micro(e1rm) > micro(records.e1rm.e1rmKg)))
    return { kind: 'e1rm', holderSetId: records.e1rm?.setId ?? null } satisfies Beat;
  const atLoad = records.repsAtLoad.find((r) =>
    r.loadKg === null || load === null ? r.loadKg === load : micro(r.loadKg) === micro(load),
  );
  if (atLoad && set.reps !== null && set.reps > atLoad.reps)
    return { kind: 'reps', holderSetId: atLoad.setId } satisfies Beat;
  return null;
}

export function liveRecord(
  sessions: readonly WorkoutSession[],
  workout: WorkoutSession,
  setId: string,
): LiveRecord | null {
  const set = workout.sets.find((s) => s.id === setId && !s.deletedAt);
  const exercise = set && workout.instances.find((i) => i.id === set.instanceId)?.exercise;
  if (!set || !exercise || !COUNTED.has(set.type) || set.reps === null) return null;
  if (exercise.loadBasis === 'assistance') return null;
  if (exercise.type !== 'resistance' && exercise.type !== 'bodyweight') return null;
  const history = baseline(sessions, workout, set, exercise);
  const records = trainingRecords(history).find(
    (r) => r.exerciseId === exercise.id && r.exerciseVersion === exercise.version,
  );
  const e1rm = epley(set, exercise);
  const beat = beaten(records, set, e1rm);
  if (!beat) return null;
  const before = beat.holderSetId ? valueOf(history, beat.holderSetId) : null;
  return {
    setId: set.id,
    kind: beat.kind,
    celebrate: beat.kind === 'maxLoad' || beat.kind === 'e1rm',
    provisional: workout.status !== 'completed',
    exerciseName: exercise.name,
    loadKg: set.loadKg,
    reps: set.reps,
    e1rmKg: e1rm,
    e1rmDeltaKg:
      e1rm !== null && before?.e1rmKg != null && e1rm > before.e1rmKg ? e1rm - before.e1rmKg : null,
    beforeShare: shareOf(beat.kind, before, set.loadKg, e1rm),
    before,
  };
}

function shareOf(
  kind: LiveRecord['kind'],
  before: LiveRecord['before'],
  loadKg: number | null,
  e1rm: number | null,
): number {
  if (!before) return 0;
  const [then, now] =
    kind === 'maxLoad'
      ? [before.loadKg, loadKg]
      : kind === 'e1rm'
        ? [before.e1rmKg, e1rm]
        : [null, null];
  return then != null && now != null && now > 0 ? then / now : 0;
}

/** Names of the exercises whose load, e1RM or volume record this completed workout holds (E-08 Records). */
export function completedRecords(
  sessions: readonly WorkoutSession[],
  workout: WorkoutSession,
): string[] {
  if (workout.status !== 'completed' || workout.deletedAt) return [];
  // Only the exercises this workout did can hold a record with its id, and each exercise's records come from its own
  // sessions, so the rest of the history (every other exercise) is not scanned.
  const done = workout.instances.map((i) => i.exercise);
  const all = [
    ...sessions.filter(
      (s) =>
        s.id !== workout.id &&
        done.some((e) => s.instances.some((i) => sameVersion(i.exercise, e))),
    ),
    workout,
  ];
  return trainingRecords(all)
    .filter(
      (r) =>
        r.maxLoad?.sessionId === workout.id ||
        r.e1rm?.sessionId === workout.id ||
        r.volume?.sessionId === workout.id,
    )
    .map((r) => r.name);
}
