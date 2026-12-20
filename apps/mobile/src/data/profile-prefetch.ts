import { loadProfile } from './api';
import { createEarlyRead, freshAfterFailure } from './early-read';
import type { Profile } from './types';

/**
 * The member's profile, asked as soon as the sign-in is known (QA-3.cold). The workspace needs it to open and used to ask only after
 * the account check had answered, one round trip later; asked beside the check, the wait is shared. The answer is the same read the
 * workspace makes (`loadProfile`), handed over once, for the same member, and not when old (`early-read.ts`). It decides nothing:
 * the account check still gates the workspace, and a refusal in the read reaches the workspace as the refusal it is.
 */
const early = createEarlyRead<Profile | null>();

export function prefetchProfile(userId: string): void {
  early.begin(userId, loadProfile);
}

/** The early read for this member if there is one, otherwise a fresh read. */
export function loadProfileEarly(userId: string): Promise<Profile | null> {
  const taken = early.take(userId);
  return taken ? freshAfterFailure(taken, loadProfile) : loadProfile();
}

export function discardProfile(): void {
  early.discard();
}
