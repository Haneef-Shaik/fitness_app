import { z } from 'zod';
import { localDateAt } from './calculations.ts';
import { instantAtLocalTime } from './dates.ts';
import type { ImportedMeal, ImportedSet, ImportedWorkout, ImportRowError } from './imports.ts';
import { nutrientsSchema, timezone, type Exercise } from './models.ts';

// AP-5 (PRD 24.1): from what a file says to what is sent. The member sees and can change the exercise each name stands
// for, the unit and the time zone before anything is saved; the server previews and then applies the same request.

/** Each batch is well inside the server's time limit for one request. */
const BATCH_SETS = 500;
const BATCH_MEALS = 400;
/** What the phone's clock may be ahead of the server's. */
const CLOCK_SKEW_MS = 60_000;

const short = z.string().min(1).max(100);
const instant = z.iso.datetime({ offset: true });
const exerciseType = z.enum(['resistance', 'bodyweight', 'timed', 'distance']);
export type ImportExerciseType = z.infer<typeof exerciseType>;

const importSetSchema = z.strictObject({
  reps: z.number().int().min(1).max(1000).nullable(),
  loadKg: z.number().min(0).max(2000).nullable(),
  durationSeconds: z.number().int().min(1).max(86400).nullable(),
  distanceMetres: z.number().positive().max(1_000_000).nullable(),
  rpe: z.number().min(0).max(10).multipleOf(0.5).nullable(),
  type: z.enum(['warmup', 'working', 'drop', 'failure']),
  notes: z.string().max(2000),
});
/** The body of import_history_v1. `replaceRevision` is set only for a changed record the member chose to replace. */
export const historyImportSchema = z.strictObject({
  source: z.enum(['fitnotes', 'strong', 'hevy', 'food_csv']),
  exercises: z.array(
    z.strictObject({
      ref: short,
      exerciseId: z.uuid().nullable(),
      create: z
        .strictObject({
          type: exerciseType,
          loadBasis: z.enum(['total', 'none']),
          primaryMuscles: z.array(short).min(1),
        })
        .nullable(),
    }),
  ),
  workouts: z.array(
    z.strictObject({
      key: z.string().min(1).max(300),
      name: short,
      startedAt: instant,
      endedAt: instant,
      timezone,
      notes: z.string().max(2000),
      replaceRevision: z.number().int().positive().nullable(),
      exercises: z
        .array(z.strictObject({ ref: short, sets: z.array(importSetSchema).min(1) }))
        .min(1),
    }),
  ),
  meals: z.array(
    z.strictObject({
      key: z.string().min(1).max(500),
      label: short,
      category: short,
      quantity: z.number().positive().max(100_000),
      unit: short,
      consumedAt: instant,
      timezone,
      nutrients: nutrientsSchema,
      replaceRevision: z.number().int().positive().nullable(),
    }),
  ),
});
export type HistoryImport = z.infer<typeof historyImportSchema>;

const currentSet = z.object({
  name: z.string(),
  reps: z.number().nullable(),
  loadKg: z.number().nullable(),
  durationSeconds: z.number().nullable(),
  distanceMetres: z.number().nullable(),
});
/**
 * What the server says of each item: `new`; `same` or `changed` against an earlier import of the same record; `deleted`
 * when the member removed that record since; `overlap` when another record sits at the same moment.
 */
export const importPreviewSchema = z.object({
  items: z.array(
    z.object({
      key: z.string(),
      state: z.enum(['new', 'same', 'changed', 'deleted', 'overlap']),
      revision: z.number().int().nullable(),
      current: z
        .object({
          sets: z.array(currentSet).nullable(),
          meal: z
            .object({ quantity: z.number(), unit: z.string() })
            .extend(nutrientsSchema.shape)
            .nullable(),
        })
        .nullable(),
    }),
  ),
  created: z.number().int(),
  replaced: z.number().int(),
  skipped: z.number().int(),
  exercisesCreated: z.number().int(),
});
export type ImportPreview = z.infer<typeof importPreviewSchema>;
export type ImportState = ImportPreview['items'][number]['state'];

export type ExerciseChoice =
  | { kind: 'existing'; exerciseId: string }
  | { kind: 'create'; type: ImportExerciseType }
  | { kind: 'skip' };
export type ExerciseChoices = Readonly<Record<string, ExerciseChoice>>;

const plain = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** An exact name or alias; "Bench Press (Barbell)" also counts as "Barbell bench press". Nothing looser. */
export function matchExercise(name: string, exercises: readonly Exercise[]): Exercise | null {
  const moved = /^(.*)\(([^()]+)\)\s*$/.exec(name);
  const wanted = [plain(name), ...(moved ? [plain(`${moved[2]} ${moved[1]}`)] : [])];
  const live = exercises.filter((e) => !e.archived);
  for (const candidate of wanted) {
    const found = live.find((e) => [e.name, ...e.aliases].some((n) => plain(n) === candidate));
    if (found) return found;
  }
  return null;
}

export interface ImportName {
  name: string;
  category: string;
  sets: ImportedSet[];
}
/** Each exercise name in the file, once, with all of its sets. */
export function importNames(workouts: readonly ImportedWorkout[]): ImportName[] {
  const names = new Map<string, ImportName>();
  for (const e of workouts.flatMap((w) => w.exercises)) {
    const held = names.get(e.name);
    names.set(e.name, {
      name: e.name,
      category: held?.category || e.category,
      sets: [...(held?.sets ?? []), ...e.sets],
    });
  }
  return [...names.values()];
}

function inferType(sets: readonly ImportedSet[]): ImportExerciseType {
  if (sets.some((s) => s.reps !== null))
    return sets.some((s) => (s.loadKg ?? 0) > 0) ? 'resistance' : 'bodyweight';
  return sets.some((s) => s.distanceMetres !== null) ? 'distance' : 'timed';
}

export function defaultChoices(
  names: readonly ImportName[],
  exercises: readonly Exercise[],
): ExerciseChoices {
  return Object.fromEntries(
    names.map(({ name, sets }) => {
      const found = matchExercise(name, exercises);
      return [
        name,
        found
          ? ({ kind: 'existing', exerciseId: found.id } as const)
          : ({ kind: 'create', type: inferType(sets) } as const),
      ];
    }),
  );
}

/** The set as sent, or null when it lacks what its exercise's type needs (validateSetForExercise). */
function fitted(set: ImportedSet, type: ImportExerciseType) {
  const { row: _row, ...values } = set;
  if ((type === 'resistance' || type === 'bodyweight') && values.reps === null) return null;
  if ((type === 'timed' || type === 'distance') && values.durationSeconds === null) return null;
  if (type === 'distance' && values.distanceMetres === null) return null;
  return type === 'resistance' && values.loadKg === null ? { ...values, loadKg: 0 } : values;
}

/** A wall time in a zone, or null when the zone never showed it (a clock-forward gap). */
function placed(date: string, time: string, zone: string): string | null {
  const [hour, minute, second] = time.split(':').map(Number);
  try {
    const at = Date.parse(instantAtLocalTime(date, zone, hour, minute));
    return new Date(at + second! * 1000).toISOString();
  } catch {
    return null;
  }
}

export interface WorkoutImportOptions {
  choices: ExerciseChoices;
  zone: string;
  /** The name for a workout whose format has none. */
  fallbackName: string;
  /** The present, to leave out what the file dates ahead of it. */
  now?: number;
}

export function buildWorkoutImport(
  source: HistoryImport['source'],
  workouts: readonly ImportedWorkout[],
  exercises: readonly Exercise[],
  { choices, zone, fallbackName, now = Date.now() }: WorkoutImportOptions,
): { payload: HistoryImport; errors: ImportRowError[] } {
  const names = new Map(importNames(workouts).map((n) => [n.name, n]));
  const typeOf = (name: string): ImportExerciseType | null => {
    const choice = choices[name];
    if (!choice || choice.kind === 'skip') return null;
    if (choice.kind === 'create') return choice.type;
    return exercises.find((e) => e.id === choice.exerciseId)?.type ?? null;
  };
  const errors: ImportRowError[] = [];
  // FitNotes states no time of day, so today's noon may still be ahead. The server knows its records by date.
  const present = new Date(Math.floor(now / 1000) * 1000 - CLOCK_SKEW_MS).toISOString();
  const notAhead = (date: string, at: string) =>
    source === 'fitnotes' && Date.parse(at) > now && date <= localDateAt(new Date(now), zone)
      ? present
      : at;
  const sent = workouts.flatMap((w) => {
    const wall = placed(w.date, w.time, zone);
    const startedAt = wall && notAhead(w.date, wall);
    if (!startedAt || Date.parse(startedAt) > now) {
      const code = startedAt ? 'futureDate' : 'timeDoesNotExist';
      errors.push({ row: w.exercises[0]!.sets[0]!.row, code });
      return [];
    }
    const kept = w.exercises.flatMap((e) => {
      const type = typeOf(e.name);
      if (!type) return [];
      const sets = e.sets.flatMap((s) => {
        const out = fitted(s, type);
        if (!out) errors.push({ row: s.row, code: 'doesNotFit' });
        return out ? [out] : [];
      });
      return sets.length ? [{ ref: e.name, sets }] : [];
    });
    if (!kept.length) return [];
    return [
      {
        key: w.key,
        name: w.name || fallbackName,
        startedAt,
        endedAt: new Date(Date.parse(startedAt) + (w.durationSeconds ?? 0) * 1000).toISOString(),
        timezone: zone,
        notes: w.notes,
        replaceRevision: null,
        exercises: kept,
      },
    ];
  });
  const used = [...new Set(sent.flatMap((w) => w.exercises.map((e) => e.ref)))];
  return {
    payload: {
      source,
      exercises: used.map((ref) => {
        const choice = choices[ref]!;
        if (choice.kind === 'existing') return { ref, exerciseId: choice.exerciseId, create: null };
        const type = typeOf(ref)!;
        return {
          ref,
          exerciseId: null,
          create: {
            type,
            loadBasis: type === 'resistance' ? ('total' as const) : ('none' as const),
            primaryMuscles: [names.get(ref)!.category.toLowerCase() || 'other'],
          },
        };
      }),
      workouts: sent,
      meals: [],
    },
    errors,
  };
}

/**
 * The requests a confirmed selection is saved in. The server saves each whole and knows every record again, so a run cut
 * short is finished by importing the file again. A workout is never split.
 */
export function importBatches(request: HistoryImport): HistoryImport[] {
  const groups: HistoryImport['workouts'][] = [];
  let held = 0;
  for (const workout of request.workouts) {
    const sets = workout.exercises.reduce((n, e) => n + e.sets.length, 0);
    const last = groups.at(-1);
    if (last && held + sets <= BATCH_SETS) {
      groups[groups.length - 1] = [...last, workout];
      held += sets;
    } else {
      groups.push([workout]);
      held = sets;
    }
  }
  const workoutBatches = groups.map((workouts) => {
    const used = new Set(workouts.flatMap((w) => w.exercises.map((e) => e.ref)));
    const exercises = request.exercises.filter((e) => used.has(e.ref));
    return { ...request, exercises, workouts, meals: [] };
  });
  const mealBatches = Array.from(
    { length: Math.ceil(request.meals.length / BATCH_MEALS) },
    (_, i) => ({
      ...request,
      exercises: [],
      workouts: [],
      meals: request.meals.slice(i * BATCH_MEALS, (i + 1) * BATCH_MEALS),
    }),
  );
  return [...workoutBatches, ...mealBatches];
}

/** A meal may be a day ahead, as the server allows for a member in a zone ahead of it. */
const MEAL_AHEAD_MS = 86_400_000;

export function buildFoodImport(
  meals: readonly ImportedMeal[],
  now = Date.now(),
): {
  payload: HistoryImport;
  errors: ImportRowError[];
} {
  const errors: ImportRowError[] = [];
  const sent = meals.flatMap((m) => {
    const consumedAt = m.instant ?? placed(m.date, m.time, m.timezone);
    if (!consumedAt || Date.parse(consumedAt) > now + MEAL_AHEAD_MS) {
      errors.push({ row: m.row, code: consumedAt ? 'futureDate' : 'timeDoesNotExist' });
      return [];
    }
    const { key, label, category, quantity, unit, timezone: zone, nutrients } = m;
    return [
      {
        key,
        label,
        category,
        quantity,
        unit,
        consumedAt,
        timezone: zone,
        nutrients,
        replaceRevision: null,
      },
    ];
  });
  return {
    payload: { source: 'food_csv', exercises: [], workouts: [], meals: sent },
    errors,
  };
}

/** Only what the member ticked: `same` and `deleted` are never sent, and `changed` carries the revision they saw. */
export function selectImport(
  payload: HistoryImport,
  preview: ImportPreview,
  chosen: ReadonlySet<string>,
): HistoryImport {
  const items = new Map(preview.items.map((i) => [i.key, i]));
  const pick = <T extends { key: string }>(list: readonly T[]) =>
    list.flatMap((entry) => {
      const item = items.get(entry.key);
      if (!item || !chosen.has(entry.key) || item.state === 'same' || item.state === 'deleted')
        return [];
      return [{ ...entry, replaceRevision: item.state === 'changed' ? item.revision : null }];
    });
  const workouts = pick(payload.workouts);
  const used = new Set(workouts.flatMap((w) => w.exercises.map((e) => e.ref)));
  return {
    ...payload,
    exercises: payload.exercises.filter((e) => used.has(e.ref)),
    workouts,
    meals: pick(payload.meals),
  };
}
