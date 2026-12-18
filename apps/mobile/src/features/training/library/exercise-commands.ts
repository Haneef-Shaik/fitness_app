import {
  exerciseDraftSchema,
  operationSchema,
  type Exercise,
  type Operation,
} from '@fitlog/domain';
import { sendOperation } from '@/data/api';

// D-03: a custom exercise is written only as the server's exercise.save and exercise.archive commands (MB-2), through
// apply_operation_v1. The server sets the owner, the version and the archived flag; an edit names the version it was made
// from, so a change made elsewhere is refused (40001), never overwritten. Old sessions keep their own snapshot (AC15).

function operationOf(
  kind: 'exercise.save' | 'exercise.archive',
  ownerId: string,
  operationId: string,
  entityId: string,
  baseRevision: number,
  payload: Record<string, unknown>,
  createdAt: string,
): Operation {
  return operationSchema.parse({
    id: operationId,
    ownerId,
    entityId,
    kind,
    baseRevision,
    payload,
    createdAt,
    dependencies: [],
    attempts: 0,
    status: 'pending',
    error: null,
  });
}

export function exerciseSaveOperation(
  e: Exercise,
  ownerId: string,
  operationId: string,
  baseRevision: number,
  createdAt = new Date().toISOString(),
): Operation {
  const exercise = exerciseDraftSchema.parse({
    id: e.id,
    name: e.name,
    type: e.type,
    loadBasis: e.loadBasis,
    multiplier: e.multiplier,
    equipment: e.equipment,
    primaryMuscles: e.primaryMuscles,
    secondaryMuscles: e.secondaryMuscles,
    instructions: e.instructions,
    aliases: e.aliases,
  });
  return operationOf(
    'exercise.save',
    ownerId,
    operationId,
    e.id,
    baseRevision,
    { exercise },
    createdAt,
  );
}

export function exerciseArchiveOperation(
  id: string,
  ownerId: string,
  operationId: string,
  baseRevision: number,
  archived: boolean,
  createdAt = new Date().toISOString(),
): Operation {
  return operationOf(
    'exercise.archive',
    ownerId,
    operationId,
    id,
    baseRevision,
    { archived },
    createdAt,
  );
}

interface Options {
  operationId: string;
}
/** Creates (base 0) or edits the version the member saw as a new version. */
export async function saveExercise(
  exercise: Exercise,
  ownerId: string,
  { baseRevision, operationId }: Options & { baseRevision: number },
) {
  await sendOperation(exerciseSaveOperation(exercise, ownerId, operationId, baseRevision));
}
/** Archives or restores every version of an own exercise; history and old sessions are untouched. */
export async function archiveExercise(
  exercise: Pick<Exercise, 'id' | 'version'>,
  ownerId: string,
  archived: boolean,
  { operationId }: Options,
) {
  await sendOperation(
    exerciseArchiveOperation(exercise.id, ownerId, operationId, exercise.version, archived),
  );
}
