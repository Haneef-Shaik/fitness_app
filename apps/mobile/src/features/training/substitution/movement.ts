import type { Exercise } from '@fitlog/domain';
import { MOVEMENT_BY_ID, type Movement } from './movements.generated';

export type { Movement };

/**
 * The movement pattern of an exercise: known for the launch catalogue, null for any other (a member's own exercise
 * records none), and never guessed from its name or muscles.
 */
export const movementOf = (exercise: Exercise): Movement | null =>
  MOVEMENT_BY_ID[exercise.id] ?? null;
