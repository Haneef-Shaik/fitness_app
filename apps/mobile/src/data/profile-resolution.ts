import { isServerRefusal } from './session-outcome';
import type { Profile } from './types';

/**
 * The profile a workspace opens with. The backend is asked first; when it cannot be reached the profile saved on this
 * device for this account opens the workspace, so logging works with the backend down (AC32 member part, PRD 20.1).
 * A saved profile of another account is never used, and with nothing saved the failure is the answer. A saved profile also
 * opens the workspace when the backend has not answered after `timeoutMs`. It never outranks the server: an answer that
 * takes the sign-in back (revoked, banned, deleted) is thrown, so the account is refused instead of opened (D17).
 */
export async function resolveProfile(
  userId: string,
  load: () => Promise<Profile | null>,
  saved: Profile | undefined,
  timeoutMs = PROFILE_WAIT_MS,
): Promise<Profile | null> {
  const usable = saved && saved.id === userId ? saved : undefined;
  try {
    return usable ? await within(load(), timeoutMs) : await load();
  } catch (error) {
    if (!usable || isServerRefusal(error)) throw error;
    return usable;
  }
}

/** On a network that neither answers nor refuses (gym wifi without internet) a saved profile must not wait for the OS timeout. */
export const PROFILE_WAIT_MS = 3000;
function within<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('The backend did not answer in time')), ms);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}
