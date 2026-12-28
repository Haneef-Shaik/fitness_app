import {
  addDays,
  setVolume,
  weekStart,
  type Exercise,
  type Prescription,
  type SessionInstance,
  type WorkoutSession,
} from '@fitlog/domain';

/** F-01 to F-07: what the history, filter, calendar, compare and repeat screens show, as plain data (PRD 8.1). */

const instant = (iso: string) => Date.parse(iso);
const codeUnit = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Completed, undeleted sessions, newest first; identical starts resolve by the greater id (PRD 8.1). */
export function completedSessions(sessions: readonly WorkoutSession[]): WorkoutSession[] {
  return sessions
    .filter((s) => s.status === 'completed' && !s.deletedAt)
    .sort((a, b) => instant(b.startedAt) - instant(a.startedAt) || codeUnit(b.id, a.id));
}

export interface HistoryWeek {
  /** The Monday the week starts on. */
  readonly start: string;
  readonly when: 'this' | 'last' | 'earlier';
  readonly sessions: readonly WorkoutSession[];
}

/** Workouts, already newest first, as Monday-first weeks counted from the one `today` is in. */
export function historyWeeks(sessions: readonly WorkoutSession[], today: string): HistoryWeek[] {
  const current = weekStart(today);
  const weeks = new Map<string, WorkoutSession[]>();
  for (const s of sessions) {
    const start = weekStart(s.localDate);
    weeks.set(start, [...(weeks.get(start) ?? []), s]);
  }
  return [...weeks].map(([start, held]) => ({
    start,
    when: start === current ? 'this' : start === addDays(current, -7) ? 'last' : 'earlier',
    sessions: held,
  }));
}

export interface HistoryFilter {
  from: string | null;
  to: string | null;
  dayIds: readonly string[];
  exerciseIds: readonly string[];
  muscles: readonly string[];
  includeSecondary: boolean;
}
export const emptyFilter: HistoryFilter = {
  from: null,
  to: null,
  dayIds: [],
  exerciseIds: [],
  muscles: [],
  includeSecondary: false,
};
export const isFiltered = (f: HistoryFilter) =>
  f.from !== null ||
  f.to !== null ||
  f.dayIds.length > 0 ||
  f.exerciseIds.length > 0 ||
  f.muscles.length > 0;

const lower = (value: string) => value.trim().toLowerCase();

function hasMuscle(session: WorkoutSession, muscles: readonly string[], secondary: boolean) {
  const wanted = new Set(muscles.map(lower));
  return session.instances.some((i) =>
    [...i.exercise.primaryMuscles, ...(secondary ? i.exercise.secondaryMuscles : [])].some((m) =>
      wanted.has(lower(m)),
    ),
  );
}

/** Inclusive dates; OR within one filter, AND across filters. Muscles use the session's own snapshot of the exercise. */
export function filterSessions(
  sessions: readonly WorkoutSession[],
  f: HistoryFilter,
): WorkoutSession[] {
  return sessions.filter(
    (s) =>
      (f.from === null || s.localDate >= f.from) &&
      (f.to === null || s.localDate <= f.to) &&
      (!f.dayIds.length || (s.dayId !== null && f.dayIds.includes(s.dayId))) &&
      (!f.exerciseIds.length || s.instances.some((i) => f.exerciseIds.includes(i.exercise.id))) &&
      (!f.muscles.length || hasMuscle(s, f.muscles, f.includeSecondary)),
  );
}

export interface FilterOptions {
  days: { id: string; name: string }[];
  exercises: { id: string; name: string }[];
  muscles: string[];
}
/** The choices the filter sheet offers: only what the member's own sessions contain. */
export function filterOptions(sessions: readonly WorkoutSession[]): FilterOptions {
  const days = new Map<string, string>();
  const exercises = new Map<string, string>();
  const muscles = new Set<string>();
  for (const s of sessions) {
    if (s.dayId) days.set(s.dayId, s.name);
    for (const i of s.instances) {
      exercises.set(i.exercise.id, i.exercise.name);
      i.exercise.primaryMuscles.forEach((m) => muscles.add(m));
    }
  }
  const byName = (a: { name: string }, b: { name: string }) => codeUnit(a.name, b.name);
  return {
    days: [...days].map(([id, name]) => ({ id, name })).sort(byName),
    exercises: [...exercises].map(([id, name]) => ({ id, name })).sort(byName),
    muscles: [...muscles].sort(codeUnit),
  };
}

export interface CalendarCell {
  date: string;
  inMonth: boolean;
  sessions: number;
}
const DAY_MS = 86_400_000;
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** A month as Monday-first weeks, padded with the neighbouring months' days; counts sessions on their own local date. */
export function monthGrid(sessions: readonly WorkoutSession[], month: string): CalendarCell[][] {
  const first = Date.parse(`${month}-01T00:00:00Z`);
  const lead = (new Date(first).getUTCDay() + 6) % 7;
  const next = new Date(first);
  next.setUTCMonth(next.getUTCMonth() + 1);
  const last = next.getTime() - DAY_MS;
  const trail = 6 - ((new Date(last).getUTCDay() + 6) % 7);
  const counts = new Map<string, number>();
  for (const s of sessions) counts.set(s.localDate, (counts.get(s.localDate) ?? 0) + 1);
  const weeks: CalendarCell[][] = [];
  let week: CalendarCell[] = [];
  for (let ms = first - lead * DAY_MS; ms <= last + trail * DAY_MS; ms += DAY_MS) {
    const date = iso(ms);
    week.push({ date, inMonth: date.startsWith(month), sessions: counts.get(date) ?? 0 });
    if (week.length === 7) {
      weeks.push(week);
      week = [];
    }
  }
  return weeks;
}

export function shiftMonth(month: string, by: number): string {
  const d = new Date(`${month}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + by);
  return d.toISOString().slice(0, 7);
}

// ---------------------------------------------------------------- compare (F-06)
export interface SetFigures {
  reps: number | null;
  loadKg: number | null;
  durationSeconds: number | null;
  distanceMetres: number | null;
}
export interface SetDelta {
  index: number;
  before: SetFigures | null;
  after: SetFigures | null;
  repsDelta: number | null;
  loadDelta: number | null;
  durationDelta: number | null;
  distanceDelta: number | null;
}
export interface ExerciseComparison {
  exercise: Exercise;
  /** 1 for the first time the exercise appears in a session, 2 for the second, and so on. */
  occurrence: number;
  status: 'both' | 'only-before' | 'only-after';
  sets: SetDelta[];
  volumeBefore: number | null;
  volumeAfter: number | null;
}
export interface SessionComparison {
  exercises: ExerciseComparison[];
  volumeBefore: number | null;
  volumeAfter: number | null;
  volumeDelta: number | null;
  /** Null when the earlier volume is zero or unknown: a percentage of nothing is unavailable (PRD 8.1). */
  volumePercent: number | null;
}

const liveSets = (s: WorkoutSession, instance: SessionInstance) =>
  s.sets
    .filter((x) => x.instanceId === instance.id && !x.deletedAt)
    .sort((a, b) => instant(a.performedAt) - instant(b.performedAt) || codeUnit(a.id, b.id));
const sameKind = (a: Exercise, b: Exercise) =>
  a.id === b.id && a.version === b.version && a.loadBasis === b.loadBasis;
const key = (e: Exercise, n: number) => `${e.id}\u0000${e.version}\u0000${e.loadBasis}\u0000${n}`;

function keyed(session: WorkoutSession) {
  const seen = new Map<string, number>();
  // Performed work counts even on a skipped exercise: a swap skips the old one after its sets were logged.
  return session.instances
    .filter((i) => !i.skipped || liveSets(session, i).length > 0)
    .map((instance) => {
      const base = `${instance.exercise.id}\u0000${instance.exercise.version}\u0000${instance.exercise.loadBasis}`;
      const n = (seen.get(base) ?? 0) + 1;
      seen.set(base, n);
      return { instance, n, k: key(instance.exercise, n) };
    })
    .filter(({ instance }) => liveSets(session, instance).length > 0);
}

function volumeOf(session: WorkoutSession, instance: SessionInstance): number | null {
  let total: number | null = null;
  for (const set of liveSets(session, instance)) {
    const v = setVolume(set, instance.exercise);
    if (v !== null) total = (total ?? 0) + v;
  }
  return total;
}
const sum = (values: (number | null)[]) =>
  values.some((v) => v !== null) ? values.reduce<number>((a, v) => a + (v ?? 0), 0) : null;
const figures = (s: SetFigures): SetFigures => ({
  reps: s.reps,
  loadKg: s.loadKg,
  durationSeconds: s.durationSeconds,
  distanceMetres: s.distanceMetres,
});
const diff = (a: number | null | undefined, b: number | null | undefined) =>
  a == null || b == null ? null : b - a;

/**
 * Aligns exercise id, version and load basis, and repeated instances by order; shows unmatched rows on either side,
 * per-set reps and load deltas and the volume change. Exercises logged on different load bases are never compared
 * with each other: each side is shown on its own (PRD 8.1).
 */
export function compareSessions(before: WorkoutSession, after: WorkoutSession): SessionComparison {
  const left = keyed(before);
  const right = keyed(after);
  const rows: ExerciseComparison[] = [];
  for (const l of left) {
    const r = right.find((x) => x.k === l.k && sameKind(x.instance.exercise, l.instance.exercise));
    const b = liveSets(before, l.instance);
    const a = r ? liveSets(after, r.instance) : [];
    const sets: SetDelta[] = Array.from({ length: Math.max(b.length, a.length) }, (_, index) => ({
      index: index + 1,
      before: b[index] ? figures(b[index]!) : null,
      after: a[index] ? figures(a[index]!) : null,
      repsDelta: diff(b[index]?.reps, a[index]?.reps),
      loadDelta: diff(b[index]?.loadKg, a[index]?.loadKg),
      durationDelta: diff(b[index]?.durationSeconds, a[index]?.durationSeconds),
      distanceDelta: diff(b[index]?.distanceMetres, a[index]?.distanceMetres),
    }));
    rows.push({
      exercise: l.instance.exercise,
      occurrence: l.n,
      status: r ? 'both' : 'only-before',
      sets,
      volumeBefore: volumeOf(before, l.instance),
      volumeAfter: r ? volumeOf(after, r.instance) : null,
    });
  }
  for (const r of right) {
    if (left.some((l) => l.k === r.k)) continue;
    rows.push({
      exercise: r.instance.exercise,
      occurrence: r.n,
      status: 'only-after',
      sets: liveSets(after, r.instance).map((s, i) => ({
        index: i + 1,
        before: null,
        after: figures(s),
        repsDelta: null,
        loadDelta: null,
        durationDelta: null,
        distanceDelta: null,
      })),
      volumeBefore: null,
      volumeAfter: volumeOf(after, r.instance),
    });
  }
  const volumeBefore = sum(left.map((l) => volumeOf(before, l.instance)));
  const volumeAfter = sum(right.map((r) => volumeOf(after, r.instance)));
  const volumeDelta = diff(volumeBefore, volumeAfter);
  return {
    exercises: rows,
    volumeBefore,
    volumeAfter,
    volumeDelta,
    volumePercent:
      volumeDelta === null || !volumeBefore ? null : (100 * volumeDelta) / volumeBefore,
  };
}

// ---------------------------------------------------------------- repeat (F-05)
export interface RepeatSet extends SetFigures {
  type: string;
  /** Where this figure came from: the earlier session's date and the set's place in it. */
  source: { sessionId: string; localDate: string; setNumber: number };
  deltaLoadKg: number | null;
}
export interface RepeatExercise {
  exercise: Exercise;
  prescription: Omit<Prescription, 'id'>;
  sets: RepeatSet[];
}
export interface RepeatPlan {
  name: string;
  sourceId: string;
  exercises: RepeatExercise[];
}

/** The earlier session as pending prescriptions: no performed set is created, every figure names its source (PRD 7.1, AC02). */
export function repeatPlan(previous: WorkoutSession): RepeatPlan {
  const exercises: RepeatExercise[] = [];
  for (const instance of previous.instances) {
    if (instance.skipped) continue;
    const performed = liveSets(previous, instance);
    if (!performed.length) continue;
    const sets: RepeatSet[] = performed.map((s, i) => ({
      ...figures(s),
      type: s.type,
      source: { sessionId: previous.id, localDate: previous.localDate, setNumber: i + 1 },
      deltaLoadKg: diff(performed[i - 1]?.loadKg, s.loadKg),
    }));
    const working = performed.filter((s) => s.type !== 'warmup');
    const counted = working.length ? working : performed;
    const reps = counted.flatMap((s) => (s.reps === null ? [] : [s.reps]));
    const last = counted[counted.length - 1]!;
    exercises.push({
      exercise: instance.exercise,
      sets,
      prescription: {
        exercise: instance.exercise,
        sets: Math.min(50, counted.length),
        repsMin: reps.length ? Math.min(...reps) : 1,
        repsMax: reps.length ? Math.max(...reps) : 1,
        loadKg: last.loadKg,
        durationSeconds: last.durationSeconds,
        distanceMetres: last.distanceMetres,
        restSeconds: instance.prescription?.restSeconds ?? 90,
        supersetId: null,
      },
    });
  }
  return { name: previous.name, sourceId: previous.id, exercises };
}
