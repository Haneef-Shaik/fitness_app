import { z } from 'zod';
import { micronutrientsSchema } from './micronutrients.ts';
import { progressionRuleSchema, progressionStateSchema } from './progression.ts';

export const id = z.uuid();
export const name = z.string().trim().min(1).max(100);
export const note = z.string().max(2000);
export const finite = z.number().finite();
export const localDate = z.iso.date();
export const timestamp = z.iso.datetime({ offset: true });
export const timezone = z.string().refine((value) => {
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}, 'Invalid time zone');

export const exerciseSchema = z.object({
  id,
  version: z.number().int().positive(),
  name,
  type: z.enum(['resistance', 'bodyweight', 'timed', 'distance']),
  loadBasis: z.enum(['total', 'per_hand', 'assistance', 'none']),
  multiplier: z.union([z.literal(1), z.literal(2)]),
  equipment: name,
  primaryMuscles: z.array(name).min(1),
  secondaryMuscles: z.array(name),
  instructions: note,
  aliases: z.array(name),
  ownerId: id.nullable(),
  archived: z.boolean(),
});
export type Exercise = z.infer<typeof exerciseSchema>;

export const prescriptionSchema = z
  .object({
    id,
    exercise: exerciseSchema,
    sets: z.number().int().min(1).max(50),
    repsMin: z.number().int().min(1).max(1000),
    repsMax: z.number().int().min(1).max(1000),
    loadKg: finite.min(0).max(2000).nullable(),
    durationSeconds: z.number().int().min(1).max(86400).nullable(),
    distanceMetres: finite.positive().max(1_000_000).nullable(),
    restSeconds: z.number().int().min(0).max(3600),
    supersetId: id.nullable(),
    /** AP-3: the member's opt-in progression rule for this exercise of the plan. */
    progression: progressionRuleSchema.optional(),
  })
  .refine((p) => p.repsMin <= p.repsMax, {
    message: 'Minimum reps must not exceed maximum',
    path: ['repsMax'],
  });
export type Prescription = z.infer<typeof prescriptionSchema>;
export const planDaySchema = z.object({
  id,
  name,
  notes: note,
  exercises: z.array(prescriptionSchema),
  weekdays: z.array(z.number().int().min(0).max(6)),
  /** AP-1: an archived day is kept in the programme but is not offered to start and is not scheduled. */
  archived: z.boolean().optional(),
});
export type PlanDay = z.infer<typeof planDaySchema>;
export const programmeSchema = z.object({
  id,
  name,
  description: note,
  version: z.number().int().positive(),
  days: z.array(planDaySchema),
  archived: z.boolean(),
  current: z.boolean(),
  createdAt: timestamp,
  updatedAt: timestamp,
});
export type Programme = z.infer<typeof programmeSchema>;

/**
 * PRD 8.2 and 24: v1 estimates a one-rep maximum from 1-30 reps, v2 from 1-12. A set keeps the version it was logged under, so
 * history keeps the estimate it had. A set with none is v1 (logged before v2).
 */
export const e1rmFormulaSchema = z.enum(['epley.v1', 'epley.v2']);
export type E1rmFormula = z.infer<typeof e1rmFormulaSchema>;
export const performedSetSchema = z.object({
  id,
  mutationId: id,
  instanceId: id,
  reps: z.number().int().min(1).max(1000).nullable(),
  loadKg: finite.min(0).max(2000).nullable(),
  durationSeconds: z.number().int().min(1).max(86400).nullable(),
  distanceMetres: finite.positive().max(1_000_000).nullable(),
  rpe: finite.min(0).max(10).multipleOf(0.5).nullable(),
  rir: z.number().int().min(0).max(10).nullable(),
  type: z.enum(['warmup', 'working', 'drop', 'failure']),
  notes: note,
  performedAt: timestamp,
  revision: z.number().int().positive(),
  deletedAt: timestamp.nullable(),
  /** The e1RM formula this set is estimated with. Set once when the set is logged; absent means v1. */
  e1rmFormula: e1rmFormulaSchema.optional(),
});
export type PerformedSet = z.infer<typeof performedSetSchema>;
export const sessionInstanceSchema = z.object({
  id,
  exercise: exerciseSchema,
  prescription: prescriptionSchema.nullable(),
  skipped: z.boolean(),
  /** AP-3: what this workout was told to lift and what the member decided; never a performed set. */
  progression: progressionStateSchema.optional(),
});
export type SessionInstance = z.infer<typeof sessionInstanceSchema>;
export const sessionSchema = z.object({
  id,
  ownerId: id,
  name,
  programmeId: id.nullable(),
  dayId: id.nullable(),
  occurrenceId: id.nullable(),
  startedAt: timestamp,
  endedAt: timestamp.nullable(),
  timezone,
  localDate,
  status: z.enum(['in_progress', 'completed', 'discarded']),
  revision: z.number().int().positive(),
  instances: z.array(sessionInstanceSchema),
  sets: z.array(performedSetSchema),
  notes: note,
  pauses: z.array(z.object({ startedAt: timestamp, endedAt: timestamp.nullable() })),
  restDeadline: timestamp.nullable(),
  deletedAt: timestamp.nullable(),
  syncState: z.enum(['pending', 'synced', 'conflict']),
});
export type WorkoutSession = z.infer<typeof sessionSchema>;

export const occurrenceSchema = z.object({
  id,
  programmeId: id,
  dayId: id,
  date: localDate,
  timezone,
  status: z.enum(['pending', 'completed', 'missed', 'cancelled']),
  sessionId: id.nullable(),
  revision: z.number().int().positive(),
  /** AP-5: the date the recurrence produced this for, while the member has moved it; `date` is where it is now. */
  originalDate: localDate.nullable().optional(),
});
export type Occurrence = z.infer<typeof occurrenceSchema>;

export const nutrientsSchema = z.object({
  kcal: finite.min(0).nullable(),
  protein: finite.min(0).nullable(),
  carbs: finite.min(0).nullable(),
  fat: finite.min(0).nullable(),
  fibre: finite.min(0).nullable(),
});
export type Nutrients = z.infer<typeof nutrientsSchema>;
export const foodSchema = z.object({
  id,
  version: z.number().int().positive(),
  name,
  aliases: z.array(name),
  brand: z.string().max(100),
  referenceQuantity: finite.positive(),
  referenceUnit: z.enum(['g', 'ml', 'serving']),
  nutrients: nutrientsSchema,
  // Absent when the source states none (and on rows written before AP-12).
  micronutrients: micronutrientsSchema.optional(),
  servings: z.array(
    z.object({ name, quantity: finite.positive(), unit: z.enum(['g', 'ml', 'serving']) }),
  ),
  source: note,
  sourceVersion: name,
  ownerId: id.nullable(),
  archived: z.boolean(),
});
export type Food = z.infer<typeof foodSchema>;
export const mealItemSchema = z.object({
  id,
  ownerId: id,
  label: name,
  foodId: id.nullable(),
  quantity: finite.positive(),
  unit: name,
  nutrients: nutrientsSchema,
  micronutrients: micronutrientsSchema.optional(),
  category: name,
  consumedAt: timestamp,
  localDate,
  timezone,
  source: note,
  confirmed: z.literal(true),
  estimate: z.boolean(),
  revision: z.number().int().positive(),
  deletedAt: timestamp.nullable(),
});
export type MealItem = z.infer<typeof mealItemSchema>;
export const targetSchema = z.object({
  id,
  effectiveDate: localDate,
  kcal: finite.positive().nullable(),
  protein: finite.min(0).nullable(),
  carbs: finite.min(0).nullable(),
  fat: finite.min(0).nullable(),
  fibre: finite.min(0).nullable(),
});
export type NutritionTarget = z.infer<typeof targetSchema>;
/** Where a health weight comes from (AP-10): Health Connect on Android, Apple Health on iOS. */
export const healthSourceSchema = z.enum(['health_connect', 'apple_health']);
export type HealthSource = z.infer<typeof healthSourceSchema>;
export const bodyEntrySchema = z
  .object({
    id,
    ownerId: id,
    measuredAt: timestamp,
    localDate,
    timezone,
    weightKg: finite.positive().max(500).nullable(),
    bodyFat: finite.min(0).max(100).nullable(),
    measurements: z.record(z.string(), finite.positive().max(500)),
    notes: note,
    deletedAt: timestamp.nullable(),
    revision: z.number().int().positive(),
    /** The health app the entry was imported from (AP-10); all three are null for one typed in FitLog. */
    source: healthSourceSchema.nullable().default(null),
    /** That health store's id for the record: one entry per source and external id. */
    externalId: z.string().min(1).max(200).nullable().default(null),
    /** The package or bundle id of the app that recorded it, as the health store reports it. */
    sourceApp: z.string().max(200).nullable().default(null),
  })
  .refine(
    (e) =>
      e.weightKg !== null ||
      e.bodyFat !== null ||
      Object.keys(e.measurements).length > 0 ||
      e.notes.trim().length > 0,
    'Enter a measurement or note',
  )
  .refine(
    (e) =>
      (e.source === null) === (e.externalId === null) &&
      (e.source !== null || e.sourceApp === null),
    'An imported entry needs its source and external id',
  );
export type BodyEntry = z.infer<typeof bodyEntrySchema>;
export const goalSchema = z
  .object({
    id,
    name,
    type: z.enum(['loss', 'gain', 'maintenance', 'strength', 'custom']),
    metric: z.enum(['weight', 'max_load', 'e1rm', 'reps', 'manual']),
    exerciseId: id.nullable(),
    exerciseVersion: z.number().int().positive().nullable(),
    loadBasis: z.enum(['total', 'per_hand', 'none']).nullable(),
    fixedLoadKg: finite.min(0).nullable(),
    baseline: finite,
    /** The performed set a strength baseline was taken from; null for a user-entered reference value (MB-6). */
    baselineSetId: id.nullable().default(null),
    baselineCutoff: timestamp,
    startDate: localDate,
    deadline: localDate.nullable(),
    target: finite,
    rangeMin: finite.nullable(),
    rangeMax: finite.nullable(),
    status: z.enum(['active', 'paused', 'completed']),
    notes: note,
    revision: z.number().int().positive(),
    deletedAt: timestamp.nullable().default(null),
  })
  .refine(
    (g) => g.deadline === null || g.deadline >= g.startDate,
    'Deadline must be on or after start date',
  );
export type Goal = z.infer<typeof goalSchema>;

export const operationSchema = z.object({
  id,
  ownerId: id,
  entityId: id,
  kind: z.enum([
    'session.create',
    'session.update',
    'session.finish',
    'session.delete',
    'session.restore',
    'session.correct',
    'session.relink',
    'set.commit',
    'set.edit',
    'set.delete',
    'set.restore',
    'programme.save',
    'programme.archive',
    'programme.create',
    'programme.update',
    'programme.restore',
    'exercise.save',
    'exercise.archive',
    'exercise.delete',
    'programme.delete',
    'day.archive',
    'day.restore',
    'day.save',
    'day.move',
    'day.remove',
    'prescription.save',
    'prescription.move',
    'prescription.remove',
    'food.save',
    'food.archive',
    'food.delete',
    'recipe.save',
    'recipe.archive',
    'meal.log',
    'meal.edit',
    'meal.delete',
    'meal.restore',
    'meal.copy',
    'favourite.set',
    'target.save',
    'body.save',
    'body.delete',
    'goal.save',
    'goal.delete',
    'photo.save',
    'photo.delete',
  ]),
  baseRevision: z.number().int().min(0),
  payload: z.record(z.string(), z.unknown()),
  createdAt: timestamp,
  dependencies: z.array(id),
  attempts: z.number().int().min(0),
  status: z.enum(['pending', 'syncing', 'synced', 'rejected', 'conflict']),
  error: z.string().nullable(),
});
export type Operation = z.infer<typeof operationSchema>;
