import { t, type CopyKey } from '@/lib/i18n';
import {
  isArchivedDay,
  type Exercise,
  type PlanDay,
  type Prescription,
  type Programme,
  progressionRuleSchema,
} from '@fitlog/domain';

/** C-03 to C-07: programme edits as pure functions: every one returns a new programme (PRD 6.2). */

export const weekdayLabelKeys = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;

/** The days of the week in words, Monday first ("Mon, Wed"); empty when none is chosen. */
export const weekdayText = (weekdays: readonly number[]): string =>
  [...weekdays]
    .sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7))
    .map((w) => t(weekdayLabelKeys[w]!))
    .join(', ');

const mapDay = (p: Programme, dayId: string, change: (d: PlanDay) => PlanDay): Programme => ({
  ...p,
  days: p.days.map((d) => (d.id === dayId ? change(d) : d)),
});

export const addDay = (p: Programme, id: string, name = ''): Programme => ({
  ...p,
  days: [...p.days, { id, name, notes: '', exercises: [], weekdays: [] }],
});
export const removeDay = (p: Programme, dayId: string): Programme => ({
  ...p,
  days: p.days.filter((d) => d.id !== dayId),
});
export const updateDay = (
  p: Programme,
  dayId: string,
  patch: Partial<Pick<PlanDay, 'name' | 'notes' | 'weekdays'>>,
): Programme => mapDay(p, dayId, (d) => ({ ...d, ...patch }));

function moved<T extends { id: string }>(items: readonly T[], id: string, by: -1 | 1): T[] {
  const from = items.findIndex((x) => x.id === id);
  const to = from + by;
  if (from < 0 || to < 0 || to >= items.length) return [...items];
  const next = [...items];
  [next[from], next[to]] = [next[to]!, next[from]!];
  return next;
}
/** Moves a day one place among the days that are shown: an archived day is stepped over, not swapped with. */
export function moveDay(p: Programme, dayId: string, by: -1 | 1): Programme {
  const shown = p.days.filter((d) => !isArchivedDay(d));
  const from = shown.findIndex((d) => d.id === dayId);
  const mate = shown[from + by];
  if (from < 0 || !mate) return { ...p, days: [...p.days] };
  const days = [...p.days];
  const a = days.findIndex((d) => d.id === dayId);
  const b = days.findIndex((d) => d.id === mate.id);
  [days[a], days[b]] = [days[b]!, days[a]!];
  return { ...p, days };
}

export function addExercise(
  p: Programme,
  dayId: string,
  id: string,
  exercise: Exercise,
): Programme {
  const prescription: Prescription = {
    id,
    exercise,
    sets: 3,
    repsMin: 8,
    repsMax: 12,
    loadKg: null,
    durationSeconds: null,
    distanceMetres: null,
    restSeconds: 90,
    supersetId: null,
  };
  return mapDay(p, dayId, (d) => ({ ...d, exercises: [...d.exercises, prescription] }));
}
export const removePrescription = (p: Programme, dayId: string, id: string): Programme =>
  mapDay(p, dayId, (d) => ({ ...d, exercises: d.exercises.filter((e) => e.id !== id) }));
export const updatePrescription = (
  p: Programme,
  dayId: string,
  id: string,
  patch: Partial<Prescription>,
): Programme =>
  mapDay(p, dayId, (d) => ({
    ...d,
    exercises: d.exercises.map((e) => (e.id === id ? { ...e, ...patch } : e)),
  }));
export const movePrescription = (p: Programme, dayId: string, id: string, by: -1 | 1): Programme =>
  mapDay(p, dayId, (d) => ({ ...d, exercises: moved(d.exercises, id, by) }));
export const duplicatePrescription = (
  p: Programme,
  dayId: string,
  id: string,
  newId: string,
): Programme =>
  mapDay(p, dayId, (d) => {
    const at = d.exercises.findIndex((e) => e.id === id);
    if (at < 0) return d;
    const copy = { ...d.exercises[at]!, id: newId, supersetId: null };
    return {
      ...d,
      exercises: [...d.exercises.slice(0, at + 1), copy, ...d.exercises.slice(at + 1)],
    };
  });

/** Groups an exercise with the one after it (A1, B1, A2, B2), or takes it out of its group (PRD 7.3). */
export function setSuperset(
  p: Programme,
  dayId: string,
  id: string,
  on: boolean,
  groupId: string,
): Programme {
  return mapDay(p, dayId, (d) => {
    const at = d.exercises.findIndex((e) => e.id === id);
    const mate = d.exercises[at + 1];
    if (at < 0) return d;
    if (!on) {
      const group = d.exercises[at]!.supersetId;
      return {
        ...d,
        exercises: d.exercises.map((e) =>
          group !== null && e.supersetId === group && (e.id === id || e.id === mate?.id)
            ? { ...e, supersetId: null }
            : e,
        ),
      };
    }
    if (!mate) return d;
    const shared = d.exercises[at]!.supersetId ?? groupId;
    return {
      ...d,
      exercises: d.exercises.map((e) =>
        e.id === id || e.id === mate.id ? { ...e, supersetId: shared } : e,
      ),
    };
  });
}

/** The first reason a prescription breaks PRD 6.2's ranges, as a copy key; null when it is fine. Unset load is allowed. */
export function prescriptionProblem(e: Prescription): CopyKey | null {
  const whole = (v: number, min: number, max: number) =>
    Number.isInteger(v) && v >= min && v <= max;
  if (!whole(e.sets, 1, 50)) return 'trainRxSets';
  if (!whole(e.repsMin, 1, 1000) || !whole(e.repsMax, 1, 1000)) return 'trainRxReps';
  if (e.repsMin > e.repsMax) return 'trainRxRepsOrder';
  if (!whole(e.restSeconds, 0, 3600)) return 'trainRxRest';
  if (e.loadKg !== null && !(Number.isFinite(e.loadKg) && e.loadKg >= 0 && e.loadKg <= 2000))
    return 'trainRxLoad';
  if (e.durationSeconds !== null && !whole(e.durationSeconds, 1, 86_400)) return 'trainRxDuration';
  if (
    e.distanceMetres !== null &&
    !(Number.isFinite(e.distanceMetres) && e.distanceMetres > 0 && e.distanceMetres <= 1_000_000)
  )
    return 'trainRxDistance';
  if (e.progression) {
    const rule = progressionRuleSchema.safeParse(e.progression);
    // A longest hold under the planned one would tell the member to hold for less than the plan asks.
    const cap = e.progression.maxSeconds;
    if (!rule.success || (cap !== null && e.durationSeconds !== null && cap < e.durationSeconds))
      return 'trainRxRule';
  }
  return null;
}

/** Scheduling needs at least one exercise; a plan without one is still saved, as a draft (PRD 6.2). */
export const isSchedulable = (p: Programme) => activeDays(p).some((d) => d.exercises.length > 0);

/** AP-1: the days that are offered and scheduled. An archived day stays in the programme but is left out of both. */
export const activeDays = (p: Programme): PlanDay[] => p.days.filter((d) => !isArchivedDay(d));

/**
 * AP-1: a copy of one day right after it, with fresh ids (a superset keeps its grouping under a fresh group id), no weekdays so
 * it does not double up the original's recurrence, and never archived. An unknown day returns the programme as it was.
 */
export function duplicateDay(
  p: Programme,
  dayId: string,
  uuid: () => string,
  name: string,
): Programme {
  const at = p.days.findIndex((d) => d.id === dayId);
  if (at < 0) return p;
  const source = p.days[at]!;
  const groups = new Map<string, string>();
  const group = (id: string | null) =>
    id === null ? null : (groups.get(id) ?? groups.set(id, uuid()).get(id)!);
  const { archived: _archived, ...rest } = source;
  const copy: PlanDay = {
    ...rest,
    id: uuid(),
    name,
    weekdays: [],
    exercises: source.exercises.map((e) => ({ ...e, id: uuid(), supersetId: group(e.supersetId) })),
  };
  return { ...p, days: [...p.days.slice(0, at + 1), copy, ...p.days.slice(at + 1)] };
}

/** A deep copy with fresh ids that is not current and not archived (PRD 6.2). */
export function duplicateProgramme(p: Programme, uuid: () => string, suffix: string): Programme {
  return {
    ...p,
    id: uuid(),
    name: `${p.name} ${suffix}`.trim(),
    current: false,
    archived: false,
    version: 1,
    days: p.days.map((d) => ({
      ...d,
      id: uuid(),
      exercises: d.exercises.map((e) => ({ ...e, id: uuid() })),
    })),
  };
}
