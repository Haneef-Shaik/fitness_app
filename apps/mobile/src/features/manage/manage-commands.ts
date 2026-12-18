import {
  operationSchema,
  type Exercise,
  type Food,
  type Operation,
  type Programme,
} from '@fitlog/domain';
import { sendOperation } from '@/data/api';

// AP-1: deleting what a member owns is a server command that needs a connection (the server decides whether the item is used). It
// is refused, with SQLSTATE 23503, for anything a workout, meal, recipe, programme or goal still uses: history is never deleted,
// the member archives instead (PRD 4.3). Nothing is queued: a refusal or a lost connection changes no cache. The cache follows
// the server through store.onlineWrite, which reloads after the command.

export type DeleteKind = 'programme.delete' | 'exercise.delete' | 'food.delete';

export function deleteOperation(
  kind: DeleteKind,
  entityId: string,
  baseRevision: number,
  ownerId: string,
  operationId: string,
  createdAt = new Date().toISOString(),
): Operation {
  return operationSchema.parse({
    id: operationId,
    ownerId,
    entityId,
    kind,
    baseRevision,
    payload: {},
    createdAt,
    dependencies: [],
    attempts: 0,
    status: 'pending',
    error: null,
  });
}

interface Options {
  /** Kept with the confirmation so a retry after a lost reply is replayed by the server, never applied twice. */
  operationId: string;
}

export const deleteProgramme = (
  programme: Pick<Programme, 'id' | 'version'>,
  ownerId: string,
  { operationId }: Options,
) =>
  sendOperation(
    deleteOperation('programme.delete', programme.id, programme.version, ownerId, operationId),
  );

export const deleteExercise = (
  exercise: Pick<Exercise, 'id' | 'version'>,
  ownerId: string,
  { operationId }: Options,
) =>
  sendOperation(
    deleteOperation('exercise.delete', exercise.id, exercise.version, ownerId, operationId),
  );

export const deleteFood = (
  food: Pick<Food, 'id' | 'version'>,
  ownerId: string,
  { operationId }: Options,
) => sendOperation(deleteOperation('food.delete', food.id, food.version, ownerId, operationId));

/** The server's "this is used, archive it instead" answer (foreign_key_violation), as opposed to a failure to try again. */
export function isInUseRefusal(error: unknown): boolean {
  return (
    typeof error === 'object' && error !== null && (error as { code?: unknown }).code === '23503'
  );
}
