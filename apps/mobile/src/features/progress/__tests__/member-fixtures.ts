/** Synthetic member records for the Today, Progress, body, goal and analytics screen tests (SC-3). */
import type {
  BodyEntry,
  Exercise,
  Goal,
  Occurrence,
  PerformedSet,
  Programme,
  WorkoutSession,
} from '@fitlog/domain';
import { emptyMemberData, type MemberData } from '@/data/types';

export const OWNER = '00000000-0000-4000-8000-0000000000aa';
export const ZONE = 'Asia/Kolkata';
/** Saturday 5 December 2026 in India: tests fix the clock to 06:00 UTC that day. */
export const TODAY = '2026-12-05';
export const NOW = '2026-12-05T06:00:00Z';
let counter = 500;
export const nextId = () => `00000000-0000-4000-8000-${String(++counter).padStart(12, '0')}`;

export function exercise(over: Partial<Exercise> = {}): Exercise {
  return {
    id: '20000000-0000-4000-8000-000000000001',
    version: 1,
    name: 'Bench press',
    type: 'resistance',
    loadBasis: 'total',
    multiplier: 1,
    equipment: 'Barbell',
    primaryMuscles: ['Chest', 'Triceps'],
    secondaryMuscles: [],
    instructions: '',
    aliases: [],
    ownerId: null,
    archived: false,
    ...over,
  };
}

export function set(
  instanceId: string,
  reps: number,
  loadKg: number | null,
  over: Partial<PerformedSet> = {},
): PerformedSet {
  return {
    id: nextId(),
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
    performedAt: NOW,
    revision: 1,
    deletedAt: null,
    ...over,
  };
}

/** A completed session of one exercise; `sets` are [reps, load] pairs, a third element 'warmup' marks a warm-up. */
export function session(
  localDate: string,
  sets: readonly (readonly [number, number | null, ('warmup' | 'working')?])[],
  over: Partial<WorkoutSession> & { exercise?: Exercise } = {},
): WorkoutSession {
  const { exercise: ex = exercise(), ...rest } = over;
  const instanceId = nextId();
  const startedAt = `${localDate}T04:00:00Z`;
  return {
    id: nextId(),
    ownerId: OWNER,
    name: 'Push day',
    programmeId: null,
    dayId: null,
    occurrenceId: null,
    startedAt,
    endedAt: `${localDate}T05:00:00Z`,
    timezone: ZONE,
    localDate,
    status: 'completed',
    revision: 1,
    instances: [{ id: instanceId, exercise: ex, prescription: null, skipped: false }],
    sets: sets.map(([reps, load, type]) =>
      set(instanceId, reps, load, {
        type: type ?? 'working',
        performedAt: `${localDate}T04:30:00Z`,
      }),
    ),
    notes: '',
    pauses: [],
    restDeadline: null,
    deletedAt: null,
    syncState: 'synced',
    ...rest,
  };
}

export function body(
  localDate: string,
  weightKg: number | null,
  over: Partial<BodyEntry> = {},
): BodyEntry {
  return {
    id: nextId(),
    ownerId: OWNER,
    measuredAt: `${localDate}T02:00:00Z`,
    localDate,
    timezone: ZONE,
    weightKg,
    bodyFat: null,
    measurements: {},
    notes: '',
    deletedAt: null,
    revision: 1,
    source: null,
    externalId: null,
    sourceApp: null,
    ...over,
  };
}

export function goal(over: Partial<Goal> = {}): Goal {
  return {
    id: nextId(),
    name: 'Reach 75 kg',
    type: 'loss',
    metric: 'weight',
    exerciseId: null,
    exerciseVersion: null,
    loadBasis: null,
    fixedLoadKg: null,
    baseline: 80,
    baselineSetId: null,
    baselineCutoff: '2026-11-01T00:00:00Z',
    startDate: '2026-11-01',
    deadline: null,
    target: 75,
    rangeMin: null,
    rangeMax: null,
    status: 'active',
    notes: '',
    revision: 1,
    deletedAt: null,
    ...over,
  };
}

export function programme(over: Partial<Programme> = {}): Programme {
  return {
    id: '30000000-0000-4000-8000-000000000001',
    name: 'Push pull legs',
    description: '',
    version: 1,
    days: [
      {
        id: '30000000-0000-4000-8000-000000000011',
        name: 'Push day',
        notes: '',
        weekdays: [5],
        exercises: [],
      },
    ],
    archived: false,
    current: true,
    createdAt: NOW,
    updatedAt: NOW,
    ...over,
  };
}

export function occurrence(date: string, over: Partial<Occurrence> = {}): Occurrence {
  return {
    id: nextId(),
    programmeId: '30000000-0000-4000-8000-000000000001',
    dayId: '30000000-0000-4000-8000-000000000011',
    date,
    timezone: ZONE,
    status: 'pending',
    sessionId: null,
    revision: 1,
    ...over,
  };
}

export interface FixtureOptions {
  data?: Partial<MemberData>;
  offline?: boolean;
  drafts?: Record<string, unknown>;
  weeklyGoal?: number;
  /** When the server's copy was last loaded (the store's `lastLoadedAt`); null by default. */
  lastLoadedAt?: string | null;
  /** The store's storage error (a refresh whose copy could not be kept); null by default. */
  error?: string | null;
  /** Sync stopped on an expired sign-in (the store's `authPaused`); false by default. */
  authPaused?: boolean;
  timezone?: string;
}
/** A last successful load an hour and a half before the tests' fixed clock (11:00 in India). */
export const LOADED_AT = '2026-12-05T05:30:00.000Z';

/** The shape useMember() returns, with jest mocks for every store call a screen makes. */
export function memberFixture(over: FixtureOptions = {}) {
  return {
    profile: {
      id: OWNER,
      displayName: 'Asha',
      timezone: over.timezone ?? ZONE,
      locale: 'en' as const,
      weightUnit: 'kg' as 'kg' | 'lb',
      lengthUnit: 'cm' as const,
      weeklyGoal: over.weeklyGoal ?? 4,
    },
    data: { ...emptyMemberData(), ...over.data },
    offline: over.offline ?? false,
    lastLoadedAt: over.lastLoadedAt ?? null,
    syncing: false,
    authPaused: over.authPaused ?? false,
    error: over.error ?? null,
    drafts: over.drafts ?? {},
    operations: [],
    store: {
      onlineWrite: jest.fn(async (work: () => Promise<void>) => work()),
      onlineDelete: jest.fn(async (work: () => Promise<void>) => work()),
      sync: jest.fn(async () => {}),
      saveDraft: jest.fn(async () => {}),
      startWorkout: jest.fn(async () => 'started-session'),
    },
  };
}
export type MemberFixture = ReturnType<typeof memberFixture>;
