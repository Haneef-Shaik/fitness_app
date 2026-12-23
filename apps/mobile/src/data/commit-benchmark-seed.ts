import type {
  Exercise,
  Food,
  Goal,
  MealItem,
  PerformedSet,
  PlanDay,
  Prescription,
  Programme,
  WorkoutSession,
} from '@fitlog/domain';
import { emptyMemberData, type MemberData } from './types';

/**
 * A heavy but plausible member for the MB-3 commit benchmark: the size of the data decides how long one durable
 * commit takes, because the cache rewrites the member's rows with every commit. Deterministic, so two runs on two
 * devices measure the same history.
 */
export interface HistorySize {
  exercises: number;
  foods: number;
  completedSessions: number;
  setsPerSession: number;
  meals: number;
  bodyEntries: number;
}
/** What the app ships (238 exercises, 500 foods) plus about two years of regular training. */
export const REALISTIC_HISTORY: HistorySize = {
  exercises: 238,
  foods: 500,
  completedSessions: 120,
  setsPerSession: 18,
  meals: 600,
  bodyEntries: 90,
};

const MUSCLES = ['Chest', 'Back', 'Quads', 'Hamstrings', 'Shoulders', 'Biceps', 'Triceps', 'Core'];
const EQUIPMENT = ['Barbell', 'Dumbbell', 'Cable', 'Machine', 'Bodyweight', 'Kettlebell'];
const INSTRUCTIONS =
  'Set up with a stable base, brace the core, move through the full range under control and return to the start without bouncing. Keep the wrists neutral and breathe out on the effort.';

/** A UUID derived from a namespace and a number, so the same seed gives the same ids. */
export const seedId = (space: number, n: number) =>
  `${String(space).padStart(8, '0')}-0000-4000-8000-${String(n).padStart(12, '0')}`;

const SPACE = { exercise: 1, food: 2, session: 3, instance: 4, set: 5, meal: 6, body: 7, plan: 8 };
const DAY_MS = 86_400_000;
const START = Date.UTC(2024, 8, 1, 6, 0, 0);

export function seedExercises(count: number): Exercise[] {
  return Array.from({ length: count }, (_, i) => ({
    id: seedId(SPACE.exercise, i + 1),
    version: 1,
    name: `Exercise ${i + 1}`,
    type: 'resistance' as const,
    loadBasis: 'total' as const,
    multiplier: 1 as const,
    equipment: EQUIPMENT[i % EQUIPMENT.length] ?? 'Barbell',
    primaryMuscles: [MUSCLES[i % MUSCLES.length] ?? 'Chest'],
    secondaryMuscles: [MUSCLES[(i + 3) % MUSCLES.length] ?? 'Core'],
    instructions: INSTRUCTIONS,
    aliases: [`Alias ${i + 1}`],
    ownerId: null,
    archived: false,
  }));
}

function seedFoods(count: number): Food[] {
  return Array.from({ length: count }, (_, i) => ({
    id: seedId(SPACE.food, i + 1),
    version: 1,
    name: `Food ${i + 1}`,
    aliases: [`Food alias ${i + 1}`],
    brand: '',
    referenceQuantity: 100,
    referenceUnit: 'g' as const,
    nutrients: { kcal: 120 + (i % 200), protein: 5 + (i % 30), carbs: 20, fat: 4, fibre: 2 },
    servings: [{ name: 'katori', quantity: 150, unit: 'g' as const }],
    source: 'Seed',
    sourceVersion: '1',
    ownerId: null,
    archived: false,
  }));
}

const prescription = (exercise: Exercise, n: number): Prescription => ({
  id: seedId(SPACE.plan, 1000 + n),
  exercise,
  sets: 3,
  repsMin: 6,
  repsMax: 10,
  loadKg: 40,
  durationSeconds: null,
  distanceMetres: null,
  restSeconds: 90,
  supersetId: null,
});

/** Four days of six exercises each, like a typical upper/lower split. */
export function seedProgramme(exercises: Exercise[]): Programme {
  const days: PlanDay[] = [0, 1, 2, 3].map((d) => ({
    id: seedId(SPACE.plan, d + 1),
    name: `Day ${d + 1}`,
    notes: '',
    weekdays: [d + 1],
    exercises: Array.from({ length: 6 }, (_, k) =>
      prescription(exercises[(d * 6 + k) % exercises.length] as Exercise, d * 6 + k),
    ),
  }));
  const at = new Date(START).toISOString();
  return {
    id: seedId(SPACE.plan, 99),
    name: 'Benchmark split',
    description: '',
    version: 1,
    days,
    archived: false,
    current: true,
    createdAt: at,
    updatedAt: at,
  };
}

function seedSet(session: number, n: number, instanceId: string, at: number): PerformedSet {
  const serial = session * 1000 + n;
  return {
    id: seedId(SPACE.set, serial),
    mutationId: seedId(SPACE.set, 500_000 + serial),
    instanceId,
    reps: 6 + (n % 5),
    loadKg: 40 + (n % 6) * 2.5,
    durationSeconds: null,
    distanceMetres: null,
    rpe: null,
    rir: null,
    type: 'working',
    notes: '',
    performedAt: new Date(at).toISOString(),
    revision: 1,
    deletedAt: null,
  };
}

function seedSession(
  owner: string,
  index: number,
  programme: Programme,
  size: HistorySize,
): WorkoutSession {
  const day = programme.days[index % programme.days.length] as PlanDay;
  const started = START + index * 2 * DAY_MS;
  const instances = day.exercises.map((p, k) => ({
    id: seedId(SPACE.instance, index * 10 + k),
    exercise: p.exercise,
    prescription: p,
    skipped: false,
  }));
  const sets = Array.from({ length: size.setsPerSession }, (_, n) =>
    seedSet(
      index + 1,
      n,
      (instances[n % instances.length] as { id: string }).id,
      started + n * 150_000,
    ),
  );
  return {
    id: seedId(SPACE.session, index + 1),
    ownerId: owner,
    name: day.name,
    programmeId: programme.id,
    dayId: day.id,
    occurrenceId: null,
    startedAt: new Date(started).toISOString(),
    endedAt: new Date(started + 3_600_000).toISOString(),
    timezone: 'Asia/Kolkata',
    localDate: new Date(started + 19_800_000).toISOString().slice(0, 10),
    status: 'completed',
    revision: size.setsPerSession + 3,
    instances,
    sets,
    notes: '',
    pauses: [],
    restDeadline: null,
    deletedAt: null,
    syncState: 'synced',
  };
}

function seedMeals(owner: string, count: number): MealItem[] {
  return Array.from({ length: count }, (_, i) => {
    const at = START + Math.floor(i / 3) * DAY_MS + (i % 3) * 14_400_000;
    return {
      id: seedId(SPACE.meal, i + 1),
      ownerId: owner,
      label: `Meal ${i + 1}`,
      foodId: seedId(SPACE.food, (i % 400) + 1),
      quantity: 150,
      unit: 'g',
      nutrients: { kcal: 220, protein: 12, carbs: 30, fat: 6, fibre: 3 },
      category: ['Breakfast', 'Lunch', 'Dinner'][i % 3] ?? 'Lunch',
      consumedAt: new Date(at).toISOString(),
      localDate: new Date(at + 19_800_000).toISOString().slice(0, 10),
      timezone: 'Asia/Kolkata',
      source: 'Seed',
      confirmed: true as const,
      estimate: false,
      revision: 1,
      deletedAt: null,
    };
  });
}

function seedGoal(exercise: Exercise): Goal {
  return {
    id: seedId(SPACE.plan, 500),
    name: 'Bench 100 kg',
    type: 'strength',
    metric: 'max_load',
    exerciseId: exercise.id,
    exerciseVersion: 1,
    loadBasis: 'total',
    fixedLoadKg: null,
    baseline: 60,
    baselineSetId: null,
    baselineCutoff: new Date(START).toISOString(),
    startDate: '2024-09-01',
    deadline: null,
    target: 100,
    rangeMin: null,
    rangeMax: null,
    status: 'active',
    notes: '',
    revision: 1,
    deletedAt: null,
  };
}

/** The member's data before the benchmark starts: no workout in progress, history all synced. */
export function seedMemberData(owner: string, size: HistorySize = REALISTIC_HISTORY): MemberData {
  const exercises = seedExercises(size.exercises);
  const programme = seedProgramme(exercises);
  return {
    ...emptyMemberData(),
    exercises,
    programmes: [programme],
    foods: seedFoods(size.foods),
    sessions: Array.from({ length: size.completedSessions }, (_, i) =>
      seedSession(owner, i, programme, size),
    ),
    meals: seedMeals(owner, size.meals),
    body: Array.from({ length: size.bodyEntries }, (_, i) => ({
      id: seedId(SPACE.body, i + 1),
      ownerId: owner,
      measuredAt: new Date(START + i * 7 * DAY_MS).toISOString(),
      localDate: new Date(START + i * 7 * DAY_MS + 19_800_000).toISOString().slice(0, 10),
      timezone: 'Asia/Kolkata',
      weightKg: 78 - i * 0.05,
      bodyFat: null,
      measurements: {},
      notes: '',
      deletedAt: null,
      revision: 1,
      source: null,
      externalId: null,
      sourceApp: null,
    })),
    goals: [seedGoal(exercises[0] as Exercise)],
  };
}
