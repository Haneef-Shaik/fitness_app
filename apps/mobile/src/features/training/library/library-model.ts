import type { Exercise, SessionInstance, WorkoutSession } from '@fitlog/domain';

/** The newest version of each exercise: history keeps older versions, the library shows the current one (PRD 6.1). */
export function latestVersions(exercises: readonly Exercise[]): Exercise[] {
  const latest = new Map<string, Exercise>();
  for (const e of exercises) {
    const seen = latest.get(e.id);
    if (!seen || e.version > seen.version) latest.set(e.id, e);
  }
  return [...latest.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export interface LibraryFilter {
  search: string;
  equipment: readonly string[];
  muscles: readonly string[];
  showArchived: boolean;
}
export const noFilter: LibraryFilter = {
  search: '',
  equipment: [],
  muscles: [],
  showArchived: false,
};

/** Case-insensitive name or alias search; filters combine with AND, values inside one filter with OR (PRD 6.1). */
export function filterExercises(all: readonly Exercise[], f: LibraryFilter): Exercise[] {
  const q = f.search.trim().toLocaleLowerCase();
  return all.filter(
    (e) =>
      (f.showArchived || !e.archived) &&
      (q === '' || [e.name, ...e.aliases].some((v) => v.toLocaleLowerCase().includes(q))) &&
      (!f.equipment.length || f.equipment.includes(e.equipment)) &&
      (!f.muscles.length || e.primaryMuscles.some((m) => f.muscles.includes(m))),
  );
}
export const isFiltering = (f: LibraryFilter) =>
  f.search.trim() !== '' || f.equipment.length > 0 || f.muscles.length > 0;

/**
 * Swap (PRD 7.1): performed sets stay under the old exercise, which is then skipped for the rest of the workout, and a new
 * instance follows it for later work. An exercise with nothing performed is simply replaced.
 */
export function swapInstance(
  session: WorkoutSession,
  instanceId: string,
  exercise: Exercise,
  newId: string,
): WorkoutSession {
  const at = session.instances.findIndex((i) => i.id === instanceId);
  if (at < 0) return session;
  const old = session.instances[at]!;
  const performed = session.sets.some((s) => s.instanceId === instanceId && !s.deletedAt);
  const fresh: SessionInstance = { id: newId, exercise, prescription: null, skipped: false };
  const instances = performed
    ? [
        ...session.instances.slice(0, at),
        { ...old, skipped: true },
        fresh,
        ...session.instances.slice(at + 1),
      ]
    : [...session.instances.slice(0, at), fresh, ...session.instances.slice(at + 1)];
  return { ...session, instances };
}

export function addInstance(
  session: WorkoutSession,
  exercise: Exercise,
  newId: string,
): WorkoutSession {
  return {
    ...session,
    instances: [...session.instances, { id: newId, exercise, prescription: null, skipped: false }],
  };
}
