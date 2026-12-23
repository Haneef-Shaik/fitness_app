import type { Prescription, SessionInstance, WorkoutSession } from '@fitlog/domain';

/** E-02 and E-13: edits to the exercises of a workout being logged, as new values. A live edit never changes the source plan (PRD 7.2). */

const mapInstance = (
  s: WorkoutSession,
  id: string,
  change: (i: SessionInstance) => SessionInstance,
): WorkoutSession => ({
  ...s,
  instances: s.instances.map((i) => (i.id === id ? change(i) : i)),
});

export const skipInstance = (s: WorkoutSession, id: string, skipped: boolean): WorkoutSession =>
  mapInstance(s, id, (i) => ({ ...i, skipped }));

export function moveInstance(s: WorkoutSession, id: string, by: -1 | 1): WorkoutSession {
  const from = s.instances.findIndex((i) => i.id === id);
  const to = from + by;
  if (from < 0 || to < 0 || to >= s.instances.length) return s;
  const instances = [...s.instances];
  [instances[from], instances[to]] = [instances[to]!, instances[from]!];
  return { ...s, instances };
}

export const hasPerformed = (s: WorkoutSession, id: string) =>
  s.sets.some((x) => x.instanceId === id && !x.deletedAt);

/** Removes an exercise nothing was performed on; null when it has performed sets (those are skipped, never dropped). */
export function removeInstance(s: WorkoutSession, id: string): WorkoutSession | null {
  if (hasPerformed(s, id)) return null;
  return { ...s, instances: s.instances.filter((i) => i.id !== id) };
}

/** True when this exercise and the next share a superset. */
export function withNext(s: WorkoutSession, id: string): boolean {
  const at = s.instances.findIndex((i) => i.id === id);
  const a = s.instances[at]?.prescription?.supersetId ?? null;
  const b = s.instances[at + 1]?.prescription?.supersetId ?? null;
  return a !== null && a === b;
}

const planFor = (i: SessionInstance, supersetId: string | null): Prescription => ({
  // Anything else the plan says, such as a progression rule, stays with the exercise.
  ...i.prescription,
  id: i.prescription?.id ?? `${i.id}`,
  exercise: i.exercise,
  sets: i.prescription?.sets ?? 3,
  repsMin: i.prescription?.repsMin ?? 1,
  repsMax: i.prescription?.repsMax ?? 1000,
  loadKg: i.prescription?.loadKg ?? null,
  durationSeconds: i.prescription?.durationSeconds ?? null,
  distanceMetres: i.prescription?.distanceMetres ?? null,
  restSeconds: i.prescription?.restSeconds ?? 90,
  supersetId,
});

/**
 * Groups an exercise with the next one (A1, B1, A2, B2) or takes the pair apart (PRD 7.3). An exercise added on the
 * spot has no prescription, so one is made just to carry the group; it plans nothing the member did not choose
 * (open-ended reps, no load).
 */
export function superset(
  s: WorkoutSession,
  id: string,
  on: boolean,
  groupId: string,
): WorkoutSession {
  const at = s.instances.findIndex((i) => i.id === id);
  const mate = s.instances[at + 1];
  if (at < 0 || !mate) return s;
  const shared = s.instances[at]!.prescription?.supersetId ?? groupId;
  return {
    ...s,
    instances: s.instances.map((i) =>
      i.id === id || i.id === mate.id
        ? on
          ? { ...i, prescription: planFor(i, shared) }
          : i.prescription
            ? { ...i, prescription: { ...i.prescription, supersetId: null } }
            : i
        : i,
    ),
  };
}

/**
 * The position of the exercise the member was on after the list changed (moved, removed or swapped), found by its id, not by
 * its old position; when it is gone, the nearest one that is left.
 */
export function indexAfter(before: WorkoutSession, after: WorkoutSession, index: number): number {
  const id = before.instances[index]?.id;
  const at = after.instances.findIndex((i) => i.id === id);
  if (at >= 0) return at;
  return Math.max(0, Math.min(index, after.instances.length - 1));
}
