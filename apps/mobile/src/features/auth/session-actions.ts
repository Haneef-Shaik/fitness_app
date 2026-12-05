import { createEligibilityDrafts } from '@/data/onboarding';
import { supabase } from '@/lib/supabase';
import { deviceStore } from './device-store';
import { createFirstRun } from './first-run';

export const eligibilityDrafts = createEligibilityDrafts(deviceStore);
export const firstRun = createFirstRun(deviceStore);

/**
 * Signs out and forgets what this device kept for the account: the unfinished eligibility draft (it holds a date of
 * birth) and the first-run position. A failed sign-out still clears them, then reports the failure to the caller.
 */
export async function signOutAndForget(userId: string): Promise<void> {
  await Promise.allSettled([eligibilityDrafts.clear(userId), firstRun.clear(userId)]);
  const result = await supabase?.auth.signOut();
  if (result?.error) throw result.error;
}
