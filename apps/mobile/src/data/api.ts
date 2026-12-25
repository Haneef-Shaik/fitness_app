import {
  bodyEntrySchema,
  exerciseSchema,
  foodSchema,
  goalSchema,
  historyImportSchema,
  importPreviewSchema,
  mealItemSchema,
  occurrenceSchema,
  programmeSchema,
  sessionSchema,
  targetSchema,
  type BodyEntry,
  type Goal,
  type HistoryImport,
  type ImportPreview,
  type Operation,
} from '@fitlog/domain';
import { foodName } from './food-names';
import { loggedPortion } from './logged-portion';
import * as Crypto from 'expo-crypto';
import {
  bodyDeleteOperation,
  bodySaveOperation,
  goalDeleteOperation,
  goalSaveOperation,
} from './body-goal-commands';
import { loadFavourites, loadRecipes } from './food-reads';
import { requireBackend } from '@/lib/supabase';
import type { Database, Json } from './database.types';
import type { MemberData, Profile } from './types';

type Table = keyof Database['public']['Tables'];
async function rows<T extends Table>(table: T) {
  const all: Database['public']['Tables'][T]['Row'][] = [];
  for (let offset = 0; ; offset += 500) {
    const query = requireBackend()
      .from(table)
      .select('*')
      .order('id')
      .range(offset, offset + 499);
    if (table === 'exercises') query.order('version');
    const { data, error } = await query;
    if (error) throw error;
    const page = data as unknown as Database['public']['Tables'][T]['Row'][];
    all.push(...page);
    if (page.length < 500) return all;
  }
}
export async function loadProfile(): Promise<Profile | null> {
  const backend = requireBackend();
  // The session's user is known on the device, so the account check and the profile read go out together (one round trip on a
  // cold start). The check still decides: its failure is thrown, no user is no profile, and another user than the session's is none.
  const {
    data: { session },
    error: sessionError,
  } = await backend.auth.getSession();
  if (sessionError) throw sessionError;
  if (!session) return null;
  const read = (async () =>
    backend.from('profiles').select('*').eq('id', session.user.id).maybeSingle())();
  read.catch(() => undefined);
  const {
    data: { user },
    error: authError,
  } = await backend.auth.getUser();
  if (authError) throw authError;
  if (!user || user.id !== session.user.id) return null;
  const { data, error } = await read;
  if (error) throw error;
  return data
    ? {
        id: data.id,
        displayName: data.display_name,
        timezone: data.timezone,
        locale: data.locale as 'en' | 'hi',
        weightUnit: data.weight_unit as 'kg' | 'lb',
        lengthUnit: data.length_unit as 'cm' | 'in',
        weeklyGoal: data.weekly_goal,
      }
    : null;
}
/** The user of the session the backend client would use for the next request; null when signed out. */
export async function currentUserId(): Promise<string | null> {
  const { data, error } = await requireBackend().auth.getSession();
  if (error) throw error;
  return data.session?.user.id ?? null;
}
export async function loadMemberData(): Promise<MemberData> {
  const refresh = await requireBackend().rpc('refresh_schedules_v1');
  if (refresh.error) throw refresh.error;
  const [
    exercises,
    programmes,
    sessions,
    sets,
    foods,
    meals,
    targets,
    body,
    goals,
    occurrences,
    recipes,
    favourites,
  ] = await Promise.all([
    rows('exercises'),
    rows('programmes'),
    rows('workout_sessions'),
    rows('performed_sets'),
    rows('foods'),
    rows('meal_items'),
    rows('nutrition_targets'),
    rows('body_entries'),
    rows('goals'),
    rows('schedule_occurrences'),
    loadRecipes(),
    loadFavourites(),
  ]);
  return {
    exercises: exercises.map((e) =>
      exerciseSchema.parse({
        id: e.id,
        version: e.version,
        name: e.name,
        type: e.logging_type,
        loadBasis: e.load_basis,
        multiplier: e.multiplier,
        equipment: e.equipment,
        primaryMuscles: e.primary_muscles,
        secondaryMuscles: e.secondary_muscles,
        instructions: e.instructions,
        aliases: e.aliases,
        ownerId: e.owner_id,
        archived: e.archived,
      }),
    ),
    programmes: programmes.map((p) =>
      programmeSchema.parse({ ...p, createdAt: p.created_at, updatedAt: p.updated_at }),
    ),
    sessions: sessions.map((s) =>
      sessionSchema.parse({
        ...s,
        ownerId: s.owner_id,
        programmeId: s.programme_id,
        dayId: s.day_id,
        occurrenceId: s.occurrence_id,
        startedAt: s.started_at,
        endedAt: s.ended_at,
        localDate: s.local_date,
        restDeadline: null,
        deletedAt: s.deleted_at,
        syncState: 'synced',
        sets: sets
          .filter((set) => set.session_id === s.id)
          .map((set) => ({
            id: set.id,
            mutationId: set.mutation_id,
            instanceId: set.instance_id,
            reps: set.reps,
            loadKg: set.load_kg,
            durationSeconds: set.duration_seconds,
            distanceMetres: set.distance_metres,
            rpe: set.rpe,
            rir: set.rir,
            type: set.set_type,
            notes: set.notes,
            performedAt: set.performed_at,
            revision: set.revision,
            deletedAt: set.deleted_at,
            e1rmFormula: set.e1rm_formula,
          })),
      }),
    ),
    foods: foods.map((f) =>
      foodSchema.parse({
        ...f,
        name: foodName(f.name, f.owner_id),
        ownerId: f.owner_id,
        referenceQuantity: f.reference_quantity,
        referenceUnit: f.reference_unit,
        sourceVersion: f.source_version,
      }),
    ),
    meals: meals.map((m) => ({
      ...mealItemSchema.parse({
        ...m,
        ownerId: m.owner_id,
        foodId: m.food_id,
        consumedAt: m.consumed_at,
        localDate: m.local_date,
        deletedAt: m.deleted_at,
        nutrients: { kcal: m.kcal, protein: m.protein, carbs: m.carbs, fat: m.fat, fibre: m.fibre },
      }),
      portion: loggedPortion(m.portion),
    })),
    targets: targets.map((t) => targetSchema.parse({ ...t, effectiveDate: t.effective_date })),
    body: body.map((b) =>
      bodyEntrySchema.parse({
        ...b,
        ownerId: b.owner_id,
        measuredAt: b.measured_at,
        localDate: b.local_date,
        weightKg: b.weight_kg,
        bodyFat: b.body_fat,
        deletedAt: b.deleted_at,
        externalId: b.external_id,
        sourceApp: b.source_app,
      }),
    ),
    // A deleted goal is kept on the server for its history but is not one of the member's goals (MB-6).
    goals: goals
      .filter((g) => g.deleted_at === null)
      .map((g) =>
        goalSchema.parse({
          ...g,
          type: g.goal_type,
          baselineSetId: g.baseline_set_id,
          deletedAt: g.deleted_at,
          exerciseId: g.exercise_id,
          exerciseVersion: g.exercise_version,
          loadBasis: g.load_basis,
          fixedLoadKg: g.fixed_load_kg,
          baselineCutoff: g.baseline_cutoff,
          startDate: g.start_date,
          rangeMin: g.range_min,
          rangeMax: g.range_max,
        }),
      ),
    occurrences: occurrences.map((o) =>
      occurrenceSchema.parse({
        ...o,
        programmeId: o.programme_id,
        dayId: o.day_id,
        date: o.local_date,
        sessionId: o.session_id,
        originalDate: o.original_date,
      }),
    ),
    recipes,
    favourites,
  };
}
/** AP-5: moves one planned workout to another date; the programme's weekly plan is not changed. */
export async function rescheduleOccurrence(id: string, revision: number, date: string) {
  const { error } = await requireBackend().rpc('reschedule_occurrence_v1', {
    p_id: id,
    p_revision: revision,
    p_date: date,
  });
  if (error) throw error;
}
/**
 * AP-5: what a history file's items would do (`apply` false), or do it (`apply` true). One transaction on the server,
 * and safe to send again: what an earlier import saved comes back as already imported.
 */
export async function importHistory(
  request: HistoryImport,
  apply: boolean,
): Promise<ImportPreview> {
  const { data, error } = await requireBackend().rpc('import_history_v1', {
    p_import: historyImportSchema.parse(request) as unknown as Json,
    p_apply: apply,
  });
  if (error) throw error;
  return importPreviewSchema.parse(data);
}
export async function scheduleProgramme(
  id: string,
  version: number,
  effective: string,
  timezone: string,
) {
  const { error } = await requireBackend().rpc('schedule_programme_v1', {
    p_id: id,
    p_version: version,
    p_effective: effective,
    p_timezone: timezone,
  });
  if (error) throw error;
}
export async function sendOperation(operation: Operation) {
  const { data, error } = await requireBackend().rpc('apply_operation_v1', {
    p_operation: JSON.parse(JSON.stringify(operation)) as Json,
  });
  if (error) throw error;
  return data;
}
interface CommandOptions {
  /** Keep the id with the draft so a retry after a lost reply is replayed, not applied twice. */
  operationId?: string;
}
/** Creates a body entry (base 0) or edits the revision it was made from, as the body.save command (MB-6). */
export async function saveBody(
  entry: BodyEntry,
  {
    baseRevision = 0,
    operationId = Crypto.randomUUID(),
  }: CommandOptions & { baseRevision?: number } = {},
) {
  await sendOperation(bodySaveOperation(entry, operationId, baseRevision));
}
/** Deletes the body entry at the revision the member saw; the entry and its history stay for recovery. */
export async function deleteBody(
  entry: Pick<BodyEntry, 'id' | 'ownerId' | 'revision'>,
  { operationId = Crypto.randomUUID() }: CommandOptions = {},
) {
  await sendOperation(bodyDeleteOperation(entry.ownerId, entry.id, entry.revision, operationId));
}
/** Creates a goal (base 0) or edits the revision it was made from, as the goal.save command (MB-6). */
export async function saveGoal(
  goal: Goal,
  ownerId: string,
  {
    baseRevision = 0,
    operationId = Crypto.randomUUID(),
  }: CommandOptions & { baseRevision?: number } = {},
) {
  await sendOperation(goalSaveOperation(goal, ownerId, operationId, baseRevision));
}
/** Deletes the goal at the revision the member saw; its measurements are untouched. */
export async function deleteGoal(
  goal: Pick<Goal, 'id' | 'revision'>,
  ownerId: string,
  { operationId = Crypto.randomUUID() }: CommandOptions = {},
) {
  await sendOperation(goalDeleteOperation(ownerId, goal.id, goal.revision, operationId));
}
