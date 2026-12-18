import type { CopyKey } from '@/lib/i18n';
import type { Exercise, PlanDay, Prescription, Programme } from '@fitlog/domain';

/** C-03 to C-07: programme edits as pure functions: every one returns a new programme (PRD 6.2). */

export const weekdayLabelKeys = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;

const mapDay = (p: Programme, dayId: string, change: (d: PlanDay) => PlanDay): Programme => ({
  ...p,
  days: p.days.map((d) => (d.id === dayId ? change(d) : d)),
});

export const addDay = (p: Programme, id: string): Programme => ({
  ...p,
  days: [...p.days, { id, name: '', notes: '', exercises: [], weekdays: [] }],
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
export const moveDay = (p: Programme, dayId: string, by: -1 | 1): Programme => ({
  ...p,
  days: moved(p.days, dayId, by),
});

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
  return null;
}

/** Scheduling needs at least one exercise; a plan without one is still saved, as a draft (PRD 6.2). */
export const isSchedulable = (p: Programme) => p.days.some((d) => d.exercises.length > 0);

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
