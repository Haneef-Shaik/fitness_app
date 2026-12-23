import { z } from 'zod';
import { progressionRuleSchema } from './progression.ts';
import { addDays, localDateAt } from './calculations.ts';
import { id, localDate, name, note, timezone, type PlanDay } from './models.ts';

// MB-2 training-plan contract (PRD 4.1, 6.1-6.3). Each schema mirrors a check in
// supabase/migrations/20261206090100_mb2_plan_commands.sql, which is the authority; the client validates first so a member
// sees a field error before a round trip. Commands travel through apply_operation_v1 with baseRevision = the exercise's
// latest version, or the programme's version (0 creates).

const position = z.number().int().min(0).max(1_000_000);
const whole = (min: number, max: number) => z.number().int().min(min).max(max);

/** A custom exercise as the member writes it. The server sets the owner, the version and the archived flag. */
export const exerciseDraftSchema = z.strictObject({
  id,
  name,
  type: z.enum(['resistance', 'bodyweight', 'timed', 'distance']),
  loadBasis: z.enum(['total', 'per_hand', 'assistance', 'none']),
  multiplier: z.union([z.literal(1), z.literal(2)]),
  equipment: name,
  primaryMuscles: z.array(name).min(1),
  secondaryMuscles: z.array(name),
  instructions: note,
  aliases: z.array(name),
});
export type ExerciseDraft = z.infer<typeof exerciseDraftSchema>;

/** A prescription names an exercise version; the server stores the exercise's own snapshot, never the client's. */
export const prescriptionDraftSchema = z
  .strictObject({
    id,
    exerciseId: id,
    exerciseVersion: z.number().int().positive(),
    sets: whole(1, 50),
    repsMin: whole(1, 1000),
    repsMax: whole(1, 1000),
    loadKg: z.number().finite().min(0).max(2000).nullable(),
    durationSeconds: whole(1, 86400).nullable(),
    distanceMetres: z.number().finite().positive().max(1_000_000).nullable(),
    restSeconds: whole(0, 3600),
    supersetId: id.nullable(),
    progression: progressionRuleSchema.optional(),
  })
  .refine((p) => p.repsMin <= p.repsMax, {
    message: 'Minimum reps must not exceed maximum',
    path: ['repsMax'],
  });
export type PrescriptionDraft = z.infer<typeof prescriptionDraftSchema>;

/** Weekdays are 0 (Sunday) to 6, each at most once. */
export const weekdaysSchema = z
  .array(whole(0, 6))
  .max(7)
  .refine((days) => new Set(days).size === days.length, { message: 'Weekdays must be different' })
  .meta({ uniqueItems: true });
export const dayDraftSchema = z.strictObject({
  id,
  name,
  notes: note,
  weekdays: weekdaysSchema,
});
export type DayDraft = z.infer<typeof dayDraftSchema>;

export const exerciseSavePayloadSchema = z.strictObject({ exercise: exerciseDraftSchema });
export const exerciseArchivePayloadSchema = z.strictObject({ archived: z.boolean() });
export const programmeCreatePayloadSchema = z.strictObject({
  programme: z.strictObject({ id, name, description: note }),
});
/** At least one of the three, as the server requires. */
export const programmeUpdatePayloadSchema = z
  .strictObject({
    name: name.optional(),
    description: note.optional(),
    current: z.boolean().optional(),
  })
  .refine((u) => u.name !== undefined || u.description !== undefined || u.current !== undefined, {
    message: 'Nothing to update',
  });
export const programmeStatePayloadSchema = z.strictObject({});
/** Deleting takes no options: the server refuses it for anything already used (AP-1); archive keeps history. */
export const deletePayloadSchema = z.strictObject({});
export const dayStatePayloadSchema = z.strictObject({ dayId: id });
export const daySavePayloadSchema = z.strictObject({
  day: dayDraftSchema,
  position: position.optional(),
});
export const dayMovePayloadSchema = z.strictObject({ dayId: id, position });
export const dayRemovePayloadSchema = z.strictObject({ dayId: id });
export const prescriptionSavePayloadSchema = z.strictObject({
  dayId: id,
  prescription: prescriptionDraftSchema,
  position: position.optional(),
});
export const prescriptionMovePayloadSchema = z.strictObject({
  dayId: id,
  prescriptionId: id,
  position,
});
export const prescriptionRemovePayloadSchema = z.strictObject({ dayId: id, prescriptionId: id });

/** Every plan command kind and the payload it takes. `programme.archive` and `programme.restore` take an empty payload. */
export const planPayloadSchemas = {
  'exercise.save': exerciseSavePayloadSchema,
  'exercise.archive': exerciseArchivePayloadSchema,
  'exercise.delete': deletePayloadSchema,
  'programme.delete': deletePayloadSchema,
  'day.archive': dayStatePayloadSchema,
  'day.restore': dayStatePayloadSchema,
  'programme.create': programmeCreatePayloadSchema,
  'programme.update': programmeUpdatePayloadSchema,
  'programme.archive': programmeStatePayloadSchema,
  'programme.restore': programmeStatePayloadSchema,
  'day.save': daySavePayloadSchema,
  'day.move': dayMovePayloadSchema,
  'day.remove': dayRemovePayloadSchema,
  'prescription.save': prescriptionSavePayloadSchema,
  'prescription.move': prescriptionMovePayloadSchema,
  'prescription.remove': prescriptionRemovePayloadSchema,
} as const;
export type PlanOperationKind = keyof typeof planPayloadSchemas;
export const PLAN_OPERATION_KINDS = Object.keys(planPayloadSchemas) as PlanOperationKind[];
export const planOperationKindSchema = z.enum(
  PLAN_OPERATION_KINDS as [PlanOperationKind, ...PlanOperationKind[]],
);

/** AP-1: a day archived in a programme (the optional flag is false or absent on every other day). */
export const isArchivedDay = (day: Pick<PlanDay, 'id' | 'archived'>): boolean =>
  day.archived === true;

/** Result of a plan command: the entity and its new revision. */
export const planOutcomeSchema = z.strictObject({ id, revision: z.number().int().positive() });

/** search_exercises_v1 arguments. Search text is at most 100 characters; archived items are listed only when asked for. */
export const exerciseSearchSchema = z.strictObject({
  query: z.string().max(100).optional(),
  archived: z.enum(['exclude', 'include', 'only']).default('exclude'),
  equipment: z.string().max(100).optional(),
  muscle: z.string().max(100).optional(),
  scope: z.enum(['all', 'mine', 'catalogue']).default('all'),
  limit: whole(1, 200).default(50),
});
export type ExerciseSearch = z.infer<typeof exerciseSearchSchema>;

/** A row of schedule_v1(). `status` is the effective status: a pending occurrence in the past that nothing holds reads missed. */
export const occurrenceViewSchema = z.strictObject({
  id,
  programmeId: id,
  dayId: id,
  date: localDate,
  timezone,
  status: z.enum(['pending', 'completed', 'missed', 'cancelled']),
  sessionId: id.nullable(),
  revision: z.number().int().positive(),
  completedLate: z.boolean(),
  sessionLocalDate: localDate.nullable(),
  programmeName: name,
  dayName: name.nullable(),
  dayRemoved: z.boolean(),
});
export type OccurrenceView = z.infer<typeof occurrenceViewSchema>;
/** A row of occurrence_options_v1(): what a workout may count toward. */
export const occurrenceOptionSchema = occurrenceViewSchema.extend({
  offer: z.enum(['today', 'missed']),
});
export type OccurrenceOption = z.infer<typeof occurrenceOptionSchema>;
/** schedule_v1 covers at most this many days between its two dates. */
export const SCHEDULE_MAX_SPAN_DAYS = 400;

// ---------------------------------------------------------------- occurrence rules (PRD 6.3, AC38)
// The same rules as the database: private.guard_*, session.create, session.finish, session.delete and occurrence_options_v1.
// packages/domain/fixtures/ac38-occurrences.v1.json runs against these functions in TypeScript and against the real commands.

/** A workout may count toward an occurrence up to this many calendar days after its date. */
export const LATE_WINDOW_DAYS = 7;
/** A session may not start more than this many minutes ahead of the clock. */
export const START_SKEW_MINUTES = 5;

export type OccurrenceStatus = OccurrenceView['status'];
export interface OccurrenceState {
  date: string;
  timezone: string;
  status: OccurrenceStatus;
  sessionId: string | null;
}

/** Pending reads as missed once its date has passed and no workout holds it. */
export function effectiveStatus(o: OccurrenceState, today: string): OccurrenceStatus {
  return o.status === 'pending' && o.sessionId === null && o.date < today ? 'missed' : o.status;
}

/** What deleting or discarding the linked session leaves: cancelled stays cancelled; due today or later is pending, else missed. */
export function statusAfterRelease(o: OccurrenceState, today: string): OccurrenceStatus {
  return o.status === 'cancelled' ? 'cancelled' : o.date < today ? 'missed' : 'pending';
}

/** Completed on a later date than planned. Only the session's own start date in the occurrence's zone decides. */
export function completedLate(o: OccurrenceState, sessionLocalDate: string | null): boolean {
  return o.status === 'completed' && sessionLocalDate !== null && sessionLocalDate > o.date;
}

/** False when the start is more than START_SKEW_MINUTES after `now`: a clock edit must not pick an occurrence. */
export function startIsNotInFuture(startedAt: string, now: string): boolean {
  return Date.parse(startedAt) <= Date.parse(now) + START_SKEW_MINUTES * 60_000;
}

/**
 * True when a session started at `startedAt` may take this occurrence: it is not cancelled or completed, nothing else
 * holds it (or `sessionId` already does), and the start date in the occurrence's own zone is its date or up to seven days after.
 */
export function mayCount(o: OccurrenceState, startedAt: string, sessionId: string): boolean {
  const date = localDateAt(startedAt, o.timezone);
  return (
    o.status !== 'cancelled' &&
    (o.sessionId === null || o.sessionId === sessionId) &&
    (o.status !== 'completed' || o.sessionId === sessionId) &&
    date >= o.date &&
    date <= addDays(o.date, LATE_WINDOW_DAYS)
  );
}

/** The occurrences a workout started at `at` may count toward, newest first: today's and missed ones, never held or cancelled. */
export function offerFor<T extends OccurrenceState>(
  occurrences: readonly T[],
  at: string,
): (T & { offer: 'today' | 'missed' })[] {
  return occurrences
    .filter(
      (o) =>
        (o.status === 'pending' || o.status === 'missed') &&
        o.sessionId === null &&
        mayCount(o, at, '') &&
        o.date <= localDateAt(at, o.timezone),
    )
    .map((o) => ({
      ...o,
      offer: o.date === localDateAt(at, o.timezone) ? ('today' as const) : ('missed' as const),
    }))
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}
