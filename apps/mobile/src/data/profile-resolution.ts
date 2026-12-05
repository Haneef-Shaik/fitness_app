import type { Profile } from './types';

/**
 * The profile a workspace opens with. The backend is asked first; when it cannot be reached the profile saved on this
 * device for this account opens the workspace, so logging works with the backend down (AC32 member part, PRD 20.1).
 * A saved profile of another account is never used, and with nothing saved the failure is the answer.
 */
export async function resolveProfile(
  userId: string,
  load: () => Promise<Profile | null>,
  saved: Profile | undefined,
): Promise<Profile | null> {
  try {
    return await load();
  } catch (error) {
    if (!saved || saved.id !== userId) throw error;
    return saved;
  }
}
