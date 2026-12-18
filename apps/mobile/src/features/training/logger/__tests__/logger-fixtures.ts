import type {
  Exercise,
  PerformedSet,
  Prescription,
  SessionInstance,
  WorkoutSession,
} from '@fitlog/domain';

export const OWNER = '00000000-0000-4000-8000-000000000001';

let counter = 100;
/** A fresh valid UUID each call, so fixtures never share ids by accident. */
export const nextId = () => `00000000-0000-4000-8000-${String(counter++).padStart(12, '0')}`;

export function exercise(overrides: Partial<Exercise> = {}): Exercise {
  return {
    id: '00000000-0000-4000-8000-00000000e001',
    version: 1,
    name: 'Bench press',
    type: 'resistance',
    loadBasis: 'total',
    multiplier: 1,
    equipment: 'Barbell',
    primaryMuscles: ['Chest'],
    secondaryMuscles: ['Triceps'],
    instructions: '',
    aliases: [],
    ownerId: null,
    archived: false,
    ...overrides,
  } as Exercise;
}

export function prescription(ex: Exercise, overrides: Partial<Prescription> = {}): Prescription {
  return {
    id: nextId(),
    exercise: ex,
    sets: 3,
    repsMin: 8,
    repsMax: 10,
    loadKg: null,
    durationSeconds: null,
    distanceMetres: null,
    restSeconds: 120,
    supersetId: null,
    ...overrides,
  };
}

export function instance(ex: Exercise, p: Prescription | null = null): SessionInstance {
  return { id: nextId(), exercise: ex, prescription: p, skipped: false };
}

export function set(
  instanceId: string,
  loadKg: number | null,
  reps: number | null,
  performedAt: string,
  overrides: Partial<PerformedSet> = {},
): PerformedSet {
  const id = nextId();
  return {
    id,
    mutationId: nextId(),
    instanceId,
    reps,
    loadKg,
    durationSeconds: null,
    distanceMetres: null,
    rpe: null,
    rir: null,
    type: 'working',
    notes: '',
    performedAt,
    revision: 1,
    deletedAt: null,
    ...overrides,
  };
}

export function session(
  instances: SessionInstance[],
  sets: PerformedSet[],
  overrides: Partial<WorkoutSession> = {},
): WorkoutSession {
  return {
    id: nextId(),
    ownerId: OWNER,
    name: 'Push day',
    programmeId: null,
    dayId: null,
    occurrenceId: null,
    startedAt: '2026-12-01T10:00:00.000Z',
    endedAt: '2026-12-01T11:00:00.000Z',
    timezone: 'Asia/Kolkata',
    localDate: '2026-12-01',
    status: 'completed',
    revision: 3,
    instances,
    sets,
    notes: '',
    pauses: [],
    restDeadline: null,
    deletedAt: null,
    syncState: 'synced',
    ...overrides,
  } as WorkoutSession;
}
