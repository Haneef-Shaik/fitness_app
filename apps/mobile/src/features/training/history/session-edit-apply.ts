import type { WorkoutSession } from '@fitlog/domain';
import type { MemberStore } from '@/data/member-store';
import { changesOf, type Draft } from './session-edit-model';

export class InvalidDraftError extends Error {
  constructor() {
    super('Some sets cannot be saved');
    this.name = 'InvalidDraftError';
  }
}

type Writes = Pick<MemberStore, 'editSet' | 'deleteSet' | 'getSnapshot'>;

/**
 * Saves F-04's draft as the same set commands the app already has: one `set.delete` per removed set and one `set.edit` per changed
 * one, never a time. It reads the workout again each time it runs, so a Try again after a partial save sends only what is left, and
 * it refuses a workout that is not finished: a past edit never reaches a live workout (AP-2, PRD 8.1).
 */
export async function saveDraft(
  store: Writes,
  workoutId: string,
  draft: Draft,
  unit: 'kg' | 'lb',
): Promise<{ edited: number; removed: number }> {
  const workout: WorkoutSession | undefined = store
    .getSnapshot()
    .data.sessions.find((s) => s.id === workoutId);
  if (!workout || workout.status !== 'completed' || workout.deletedAt !== null)
    throw new Error('Completed workout required');
  const changes = changesOf(workout, draft, unit);
  if (changes.invalid.length > 0) throw new InvalidDraftError();
  for (const setId of changes.removals) await store.deleteSet(workoutId, setId);
  for (const set of changes.edits) await store.editSet(workoutId, set);
  return { edited: changes.edits.length, removed: changes.removals.length };
}
