import { z } from 'zod';
import { epley, setVolume } from './calculations.ts';
import { CANONICAL_DECIMAL } from './encoding.ts';
import {
  e1rmFormulaSchema,
  type E1rmFormula,
  type Exercise,
  type PerformedSet,
  type WorkoutSession,
} from './models.ts';

// Training history and analytics (PRD 8.1 and 8.2, MB-4). Everything here is derived on read from the sessions the member holds,
// so a deleted or edited set changes records and summaries the next time they are read: nothing is cached that could go stale
// (PRD 8.1, AC17). The SQL twins in supabase/migrations/20261213090000_mb4_training_history.sql follow the same rules, and the
// shared fixture packages/domain/fixtures/ac03-training.v1.json checks both (003 §4.13).

/** The e1RM formula given to every new set (PRD 8.2 and 24: a later formula is a new version; v1 history keeps v1). */
export const E1RM_FORMULA = 'epley.v2' as const;
/**
 * A workout that was opened and left with nothing in it: no exercise, so no set either, and no planned day it counts toward.
 * There is nothing to resume, so no screen offers it, and the next start takes its place (PRD 7.1).
 */
export const isEmptyWorkout = (
  session: Pick<WorkoutSession, 'status' | 'instances' | 'occurrenceId'>,
): boolean =>
  session.status === 'in_progress' &&
  session.instances.length === 0 &&
  session.occurrenceId === null;
/** Set types that count toward volume, records and frequency; warm-ups do not (PRD 8.2). */
const COUNTED_SET_TYPES: ReadonlySet<PerformedSet['type']> = new Set([
  'working',
  'drop',
  'failure',
]);
/** Loads compare exactly at micro-kilogram scale (6 places, the scale of every derived value), never as rounded doubles. */
const MICRO = 1_000_000;
const micro = (kg: number) => Math.round(kg * MICRO);
const codeUnit = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const instant = (iso: string) => {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) throw new Error('Invalid time');
  return ms;
};

export interface RecordSet {
  sessionId: string;
  setId: string;
  performedAt: string;
}
export interface ExerciseRecords {
  exerciseId: string;
  exerciseVersion: number;
  loadBasis: Exercise['loadBasis'];
  name: string;
  /** The formula version of the set that holds the e1RM record; with no estimate, the newest among the sets. */
  e1rmFormula: E1rmFormula;
  /** Highest eligible external load; an equal load later is not a new record. */
  maxLoad: (RecordSet & { loadKg: number }) | null;
  /** Highest Epley e1RM at this exercise version and load basis. */
  e1rm: (RecordSet & { e1rmKg: number }) | null;
  /** Highest external-load volume of this exercise version in one completed session. */
  volume: { volumeKgReps: number; sessionId: string; startedAt: string } | null;
  /** Highest reps at each canonical load; `loadKg` null is an unloaded set. Sorted by load, unloaded first. */
  repsAtLoad: (RecordSet & { loadKg: number | null; reps: number })[];
}
export interface TrainingTally {
  /** Frequency: distinct completed sessions with a counted set. */
  sessions: number;
  workingSets: number;
  /** External-load volume in kg·reps; null when no counted set has one, never an invented 0. */
  volumeKgReps: number | null;
}
export interface TrainingSummary extends TrainingTally {
  exercises: (TrainingTally & { exerciseId: string; exerciseVersion: number; name: string })[];
  /** Equal allocation of volume across primary muscles; working sets count once per primary muscle (non-additive). */
  muscles: (TrainingTally & { muscle: string })[];
}
export interface PreviousQuery {
  /** The current workout's start: the previous occurrence starts strictly before it. */
  before: string;
  /** The current draft, never returned even if it qualified. */
  excludeSessionId?: string | null;
  /** Plan-day lineage. */
  dayId?: string | null;
  /** Any version of this exercise. */
  exerciseId?: string | null;
  /** A primary muscle of a performed exercise, compared without case. */
  muscle?: string | null;
}

interface Fact {
  session: WorkoutSession;
  set: PerformedSet;
  exercise: Exercise;
}
const exerciseKey = (e: Exercise) => `${e.id}\u0000${e.version}`;
/** Each live set of a completed, non-deleted session with its snapshotted exercise; `counted` keeps working, drop and failure sets. */
function facts(sessions: readonly WorkoutSession[], counted: boolean): Fact[] {
  return sessions
    .filter((s) => s.status === 'completed' && !s.deletedAt)
    .flatMap((session) =>
      session.sets.flatMap((set) => {
        const exercise = session.instances.find((i) => i.id === set.instanceId)?.exercise;
        if (!exercise || set.deletedAt || (counted && !COUNTED_SET_TYPES.has(set.type))) return [];
        return [{ session, set, exercise }];
      }),
    );
}
const externalLoad = (e: Exercise) =>
  (e.type === 'resistance' || e.type === 'bodyweight') && e.loadBasis !== 'assistance';
/** Earlier achievement first, so an equal value never replaces the holder. */
const earlierSet = (a: Fact, b: Fact) =>
  instant(a.set.performedAt) - instant(b.set.performedAt) || codeUnit(a.set.id, b.set.id);
const holder = (f: Fact): RecordSet => ({
  sessionId: f.session.id,
  setId: f.set.id,
  performedAt: f.set.performedAt,
});
/** The fact with the greatest key; on an equal key the earliest one. */
function best(list: Fact[], key: (f: Fact) => number | null): Fact | null {
  let top: Fact | null = null;
  let topKey = 0;
  for (const f of [...list].sort(earlierSet)) {
    const k = key(f);
    if (k !== null && (top === null || k > topKey)) {
      top = f;
      topKey = k;
    }
  }
  return top;
}

function exerciseRecords(list: Fact[]): ExerciseRecords | null {
  const { exercise } = list[0]!;
  const maxLoad = best(list, (f) =>
    externalLoad(f.exercise) && f.set.loadKg !== null && f.set.loadKg > 0
      ? micro(f.set.loadKg)
      : null,
  );
  // load x (30 + reps) orders e1RMs exactly; the division by 30 would not.
  const e1rm = best(list, (f) =>
    epley(f.set, f.exercise) === null ? null : micro(f.set.loadKg!) * (30 + f.set.reps!),
  );
  const loads = new Map<string, Fact[]>();
  for (const f of list) {
    if (!externalLoad(f.exercise) || f.set.reps === null) continue;
    const k = f.set.loadKg === null ? '' : String(micro(f.set.loadKg));
    loads.set(k, [...(loads.get(k) ?? []), f]);
  }
  const repsAtLoad = [...loads.values()]
    .map((group) => best(group, (f) => f.set.reps)!)
    .map((f) => ({ ...holder(f), loadKg: f.set.loadKg, reps: f.set.reps! }))
    .sort((a, b) =>
      a.loadKg === null ? -1 : b.loadKg === null ? 1 : micro(a.loadKg) - micro(b.loadKg),
    );
  const volume = sessionVolumes(list).reduce<ReturnType<typeof sessionVolumes>[number] | null>(
    (top, v) => (top === null || v.micro > top.micro ? v : top),
    null,
  );
  if (!maxLoad && !e1rm && !volume && !repsAtLoad.length) return null;
  return {
    exerciseId: exercise.id,
    exerciseVersion: exercise.version,
    loadBasis: exercise.loadBasis,
    name: exercise.name,
    e1rmFormula: e1rm
      ? (e1rm.set.e1rmFormula ?? 'epley.v1')
      : list.some((f) => f.set.e1rmFormula === 'epley.v2')
        ? 'epley.v2'
        : 'epley.v1',
    maxLoad: maxLoad && { ...holder(maxLoad), loadKg: maxLoad.set.loadKg! },
    e1rm: e1rm && { ...holder(e1rm), e1rmKg: epley(e1rm.set, e1rm.exercise)! },
    volume: volume && {
      volumeKgReps: volume.value,
      sessionId: volume.session.id,
      startedAt: volume.session.startedAt,
    },
    repsAtLoad,
  };
}
/** One exercise version's volume per session, oldest session first (start, then id), sessions with no kg volume left out. */
function sessionVolumes(list: Fact[]) {
  const bySession = new Map<string, { session: WorkoutSession; value: number; micro: number }>();
  for (const f of list) {
    const v = setVolume(f.set, f.exercise);
    if (v === null) continue;
    const prior = bySession.get(f.session.id) ?? { session: f.session, value: 0, micro: 0 };
    bySession.set(f.session.id, {
      session: f.session,
      value: prior.value + v,
      micro: prior.micro + micro(f.set.loadKg!) * f.set.reps! * f.exercise.multiplier,
    });
  }
  return [...bySession.values()].sort(
    (a, b) =>
      instant(a.session.startedAt) - instant(b.session.startedAt) ||
      codeUnit(a.session.id, b.session.id),
  );
}
const groupBy = <T>(list: readonly T[], key: (item: T) => string) => {
  const groups = new Map<string, T[]>();
  for (const item of list) groups.set(key(item), [...(groups.get(key(item)) ?? []), item]);
  return groups;
};
const byExercise = (
  a: { exerciseId: string; exerciseVersion: number },
  b: { exerciseId: string; exerciseVersion: number },
) => codeUnit(a.exerciseId, b.exerciseId) || a.exerciseVersion - b.exerciseVersion;

/** Current records per exercise version (PRD 8.2), recomputed from the live history every time. */
export function trainingRecords(sessions: readonly WorkoutSession[]): ExerciseRecords[] {
  return [...groupBy(facts(sessions, true), (f) => exerciseKey(f.exercise)).values()]
    .map(exerciseRecords)
    .filter((r): r is ExerciseRecords => r !== null)
    .sort(byExercise);
}

function tally(list: readonly { fact: Fact; volume: number | null }[]): TrainingTally {
  const volumes = list.map((x) => x.volume).filter((v): v is number => v !== null);
  return {
    sessions: new Set(list.map((x) => x.fact.session.id)).size,
    workingSets: list.length,
    volumeKgReps: volumes.length ? volumes.reduce((sum, v) => sum + v, 0) : null,
  };
}
/** Volume, frequency and muscle exposure for completed sessions whose local date is in [from, to] (PRD 8.2). */
export function trainingSummary(
  sessions: readonly WorkoutSession[],
  range: { from: string; to: string },
): TrainingSummary {
  const counted = facts(sessions, true)
    .filter((f) => f.session.localDate >= range.from && f.session.localDate <= range.to)
    .map((fact) => ({ fact, volume: setVolume(fact.set, fact.exercise) }));
  const exercises = [...groupBy(counted, (x) => exerciseKey(x.fact.exercise)).values()]
    .map((group) => ({
      exerciseId: group[0]!.fact.exercise.id,
      exerciseVersion: group[0]!.fact.exercise.version,
      name: group[0]!.fact.exercise.name,
      ...tally(group),
    }))
    .sort(byExercise);
  const shares = counted.flatMap((x) => {
    const muscles = [...new Set(x.fact.exercise.primaryMuscles)];
    return muscles.map((muscle) => ({
      muscle,
      fact: x.fact,
      volume: x.volume === null ? null : x.volume / muscles.length,
    }));
  });
  const muscles = [...groupBy(shares, (x) => x.muscle)]
    .map(([muscle, group]) => ({ muscle, ...tally(group) }))
    .sort((a, b) => codeUnit(a.muscle, b.muscle));
  return { ...tally(counted), exercises, muscles };
}

/**
 * The previous occurrence (PRD 8.1, AC02): the latest completed, non-deleted session that starts strictly before `before`,
 * is not the current draft, has performed work, and matches every criterion given. Identical starts resolve by the greater id.
 * Null means no earlier match, which the screen says.
 */
export function previousOccurrence(
  sessions: readonly WorkoutSession[],
  query: PreviousQuery,
): WorkoutSession | null {
  // A blank muscle is no criterion, and the server trims it the same way (nullif(btrim(p_muscle), '')).
  const muscle = query.muscle?.trim().toLowerCase() || null;
  if (!query.dayId && !query.exerciseId && !muscle)
    throw new Error('Choose a plan day, exercise or muscle');
  const before = instant(query.before);
  const performed = groupBy(facts(sessions, false), (f) => f.session.id);
  let found: WorkoutSession | null = null;
  for (const [, list] of performed) {
    const { session } = list[0]!;
    const start = instant(session.startedAt);
    if (start >= before || session.id === query.excludeSessionId) continue;
    if (query.dayId && session.dayId !== query.dayId) continue;
    if (query.exerciseId && !list.some((f) => f.exercise.id === query.exerciseId)) continue;
    if (
      muscle &&
      !list.some((f) => f.exercise.primaryMuscles.some((m) => m.toLowerCase() === muscle))
    )
      continue;
    const latest = found === null ? -Infinity : instant(found.startedAt);
    if (start > latest || (start === latest && codeUnit(session.id, found!.id) > 0))
      found = session;
  }
  return found;
}

// ---------------------------------------------------------------- explicit time correction (session.correct)
export interface TimeCorrection {
  startedAt: string;
  endedAt: string;
  /** Replaces the pauses when given; otherwise the session's pauses must fit the new times. */
  pauses?: readonly { startedAt: string; endedAt: string | null }[];
}
/** Clock skew allowed on a corrected end, as on a start (MB-2's guard_session_start). */
const FUTURE_SKEW_MS = 5 * 60_000;
/** An ISO 8601 instant, the only form the server's session.correct takes. */
const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
const parseInstant = (iso: unknown) =>
  typeof iso === 'string' && ISO_INSTANT.test(iso) ? Date.parse(iso) : Number.NaN;
const OCCURRENCE_LATE_DAYS = 7;
const dayInZone = (ms: number, zone: string) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(ms);
const plusDays = (date: string, days: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/**
 * Why a completed session's times cannot be corrected this way, or null when they can (PRD 8.1: changing a past session's time
 * is an explicit action). The same rules as the server's session.correct, with its messages; the server stays the authority.
 * `occurrence` is the planned occurrence the session counts toward, whose window (its day to seven days late) the start keeps.
 */
export function timeCorrectionProblem(
  session: Pick<WorkoutSession, 'status' | 'deletedAt' | 'pauses'>,
  change: TimeCorrection,
  now: string,
  occurrence?: { date: string; timezone: string } | null,
): string | null {
  if (session.status !== 'completed' || session.deletedAt) return 'Completed workout required';
  const pauses = change.pauses ?? session.pauses;
  const start = parseInstant(change.startedAt);
  const end = parseInstant(change.endedAt);
  if (
    [start, end].some(Number.isNaN) ||
    pauses.some(
      (p) =>
        Number.isNaN(parseInstant(p.startedAt)) ||
        (p.endedAt !== null && Number.isNaN(parseInstant(p.endedAt))),
    )
  )
    return 'Invalid corrected time';
  if (end <= start) return 'The end must be after the start';
  if (end > instant(now) + FUTURE_SKEW_MS)
    return 'The corrected time is in the future; check the date and time';
  const outside = (p: { startedAt: string; endedAt: string | null }) =>
    p.endedAt === null ||
    Date.parse(p.endedAt) < Date.parse(p.startedAt) ||
    Date.parse(p.startedAt) < start ||
    Date.parse(p.endedAt) > end;
  if (pauses.some(outside)) return 'Pauses must lie inside the corrected time';
  if (occurrence) {
    const day = dayInZone(start, occurrence.timezone);
    if (day < occurrence.date || day > plusDays(occurrence.date, OCCURRENCE_LATE_DAYS))
      return "The corrected start is outside the planned day's window";
  }
  return null;
}

// ---------------------------------------------------------------- wire shapes of the history reads (contract)
const wireDecimal = z.string().regex(CANONICAL_DECIMAL);
const wireId = z.uuid();
const wireInstant = z.iso.datetime({ offset: true });
const wireSet = { sessionId: wireId, setId: wireId, performedAt: wireInstant };
/** One element of `training_records_v1`: derived values are canonical decimal strings rounded to 6 places (003 §4.9). */
export const exerciseRecordsWireSchema = z.strictObject({
  exerciseId: wireId,
  exerciseVersion: z.number().int().positive(),
  loadBasis: z.enum(['total', 'per_hand', 'assistance', 'none']),
  name: z.string().min(1),
  e1rmFormula: e1rmFormulaSchema,
  maxLoad: z.strictObject({ ...wireSet, loadKg: wireDecimal }).nullable(),
  e1rm: z.strictObject({ ...wireSet, e1rmKg: wireDecimal }).nullable(),
  volume: z
    .strictObject({ volumeKgReps: wireDecimal, sessionId: wireId, startedAt: wireInstant })
    .nullable(),
  repsAtLoad: z.array(
    z.strictObject({
      ...wireSet,
      loadKg: wireDecimal.nullable(),
      reps: z.number().int().positive(),
    }),
  ),
});
const wireTally = {
  sessions: z.number().int().min(0),
  workingSets: z.number().int().min(0),
  volumeKgReps: wireDecimal.nullable(),
};
/** The result of `training_summary_v1`. `adherence` is null when nothing was due (Not scheduled). */
export const trainingSummaryWireSchema = z.strictObject({
  from: z.iso.date(),
  to: z.iso.date(),
  ...wireTally,
  exercises: z.array(
    z.strictObject({
      exerciseId: wireId,
      exerciseVersion: z.number().int().positive(),
      name: z.string().min(1),
      ...wireTally,
    }),
  ),
  muscles: z.array(z.strictObject({ muscle: z.string().min(1), ...wireTally })),
  adherence: z
    .strictObject({
      completed: z.number().int().min(0),
      due: z.number().int().positive(),
      percent: wireDecimal,
    })
    .nullable(),
});
export type ExerciseRecordsWire = z.infer<typeof exerciseRecordsWireSchema>;
export type TrainingSummaryWire = z.infer<typeof trainingSummaryWireSchema>;
