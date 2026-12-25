import type { Exercise, ExerciseRecords, SessionInstance, WorkoutSession } from '@fitlog/domain';

/** The newest version of each exercise: history keeps older versions, the library shows the current one (PRD 6.1). */
export function latestVersions(exercises: readonly Exercise[]): Exercise[] {
  const latest = new Map<string, Exercise>();
  for (const e of exercises) {
    const seen = latest.get(e.id);
    if (!seen || e.version > seen.version) latest.set(e.id, e);
  }
  return [...latest.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** The records of the version on screen, or of the newest version that has any: each version keeps its own (PRD 8.2). */
export function recordOf(
  records: readonly ExerciseRecords[],
  exercise: Exercise,
): ExerciseRecords | undefined {
  const own = records
    .filter((r) => r.exerciseId === exercise.id)
    .sort((a, b) => b.exerciseVersion - a.exerciseVersion);
  return own.find((r) => r.exerciseVersion === exercise.version) ?? own[0];
}

/**
 * The body parts of the library's one row of chips (D-01), and the muscle names each covers, in lower case: the
 * catalogue's, the custom exercise editor's, and the part names that imports and older records store. Hips count as legs,
 * so the row stays short. A full-body exercise is found under All.
 */
export const REGIONS = [
  { id: 'chest', muscles: ['chest'] },
  { id: 'back', muscles: ['back', 'lats', 'upper back', 'traps', 'lower back'] },
  {
    id: 'legs',
    muscles: [
      'legs',
      'quads',
      'quadriceps',
      'hamstrings',
      'calves',
      'hips',
      'glutes',
      'outer hips',
      'inner thighs',
      'hip flexors',
      'posterior chain',
    ],
  },
  {
    id: 'shoulders',
    muscles: ['shoulders', 'front delts', 'side delts', 'rear delts', 'rotator cuff'],
  },
  { id: 'arms', muscles: ['arms', 'biceps', 'triceps', 'forearms'] },
  { id: 'core', muscles: ['core', 'abs', 'obliques'] },
] as const;
export type RegionId = (typeof REGIONS)[number]['id'];

/** A stored muscle name as the lists above write it: names come from the catalogue, the editor and imports. */
export const muscleKey = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase();

export const inRegion = (e: Exercise, region: RegionId) => {
  const names: readonly string[] = REGIONS.find((r) => r.id === region)!.muscles;
  return e.primaryMuscles.some((m) => names.includes(muscleKey(m)));
};

export interface LibraryFilter {
  search: string;
  region: RegionId | null;
  equipment: readonly string[];
  muscles: readonly string[];
  showArchived: boolean;
}
export const noFilter: LibraryFilter = {
  search: '',
  region: null,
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
      (f.region === null || inRegion(e, f.region)) &&
      (!f.equipment.length || f.equipment.includes(e.equipment)) &&
      (!f.muscles.length || e.primaryMuscles.some((m) => f.muscles.includes(m))),
  );
}
export const isFiltering = (f: LibraryFilter) =>
  f.search.trim() !== '' || f.region !== null || f.equipment.length > 0 || f.muscles.length > 0;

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

/** How many of the member's own exercises the library opens with. */
export const MAX_RECENT_EXERCISES = 8;

/**
 * The exercises this member logged last, newest first, each once and as the library shows it now. Only a logged set counts:
 * an exercise that was planned and skipped was not done. `leaveOut` holds the ids already in the workout being added to.
 */
export function recentExercises(
  sessions: readonly WorkoutSession[],
  library: readonly Exercise[],
  leaveOut: ReadonlySet<string> = new Set(),
  limit = MAX_RECENT_EXERCISES,
): Exercise[] {
  const lastDone = new Map<string, number>();
  for (const session of sessions) {
    if (session.deletedAt || session.status === 'discarded') continue;
    const ids = new Map(session.instances.map((i) => [i.id, i.exercise.id]));
    for (const set of session.sets) {
      const id = ids.get(set.instanceId);
      if (set.deletedAt || !id) continue;
      lastDone.set(id, Math.max(lastDone.get(id) ?? 0, Date.parse(set.performedAt)));
    }
  }
  return library
    .filter((e) => !e.archived && lastDone.has(e.id) && !leaveOut.has(e.id))
    .sort((a, b) => lastDone.get(b.id)! - lastDone.get(a.id)!)
    .slice(0, limit);
}
