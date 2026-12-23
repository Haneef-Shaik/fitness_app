import { openCache } from '@/data/cache';
import { noteRemoval } from '@/data/copy-removals';
import { afterStoreClosed, rewriteInTurn } from '@/data/store-closing';
import { createEligibilityDrafts } from '@/data/onboarding';
import { supabase } from '@/lib/supabase';
import { releasePushDevice } from '@/features/settings/push-device';
import { deviceStore } from './device-store';
import { createFirstRun } from './first-run';

export const eligibilityDrafts = createEligibilityDrafts(deviceStore);
export const firstRun = createFirstRun(deviceStore);

/**
 * Whether this device has admitted the account before, for a cold start the server cannot answer: the gate's own record, or
 * a member cache holding the profile (an account that was set up before the gate existed has only the cache). Read only
 * after a network failure, never as an answer the server gave.
 */
export async function deviceAdmits(userId: string): Promise<boolean> {
  // A refusal by the server outranks the admission marker and the cached profile alike (D17).
  if (await firstRun.wasRefused(userId).catch(() => false)) return false;
  if (await firstRun.wasAdmitted(userId).catch(() => false)) return true;
  const cache = await openCache(userId).catch(() => null);
  if (!cache) return false;
  try {
    return Boolean((await cache.read())?.drafts.__profile);
  } catch {
    return false;
  } finally {
    await cache.close().catch(() => undefined);
  }
}

/**
 * Signs out and forgets what this device kept for the account: the unfinished eligibility draft (it holds a date of
 * birth), the first-run position and its push registration (before the session goes, so the server can still be told).
 * A failed sign-out still clears them, then reports the failure to the caller.
 */
export async function signOutAndForget(userId: string): Promise<void> {
  await Promise.allSettled([
    eligibilityDrafts.clear(userId),
    firstRun.clear(userId),
    releasePushDevice(),
  ]);
  const result = await supabase?.auth.signOut();
  if (result?.error) throw result.error;
}

/** Why the server took the account back: erased is the one case in which what this phone still holds for it must go. */
export interface ForgetOptions {
  /** The server confirmed the account was erased (AC30): its unsent sets are deleted too, never parked. */
  readonly erased?: boolean;
}

/**
 * The server took this account back (deleted, disabled or revoked): this device stops admitting it and drops what it kept
 * for it, the member cache with its private data first among them (D17). The refusal is written before anything is cleared;
 * every clearing step is tried, and the first failure is reported after the rest ran.
 *
 * Sets logged on this phone and not yet synced are never wiped by a refusal (OD19-D17, docs/23 section 9 rule 6): they are
 * parked in the account's own encrypted store, hidden from every screen and never sent, and come back to the outbox only if
 * the same account is admitted again. Only an account the server confirms erased loses them.
 */
export async function forgetAccount(userId: string, options: ForgetOptions = {}): Promise<void> {
  // Saves already under way for this account write nothing from here on (G19.cold).
  noteRemoval(userId);
  // The refusal is written first and alone: a failure to write it must not keep the rest from running.
  const marked = await Promise.allSettled([firstRun.markRefused(userId)]);
  const steps = await Promise.allSettled([
    afterStoreClosed(userId).then(() =>
      rewriteInTurn(userId, () =>
        options.erased ? clearMemberCache(userId) : parkMemberCache(userId),
      ),
    ),
    eligibilityDrafts.clear(userId),
    firstRun.unmarkAdmitted(userId),
    firstRun.unmarkStaffSkip(userId),
  ]);
  const failed = [...marked, ...steps].find(
    (step): step is PromiseRejectedResult => step.status === 'rejected',
  );
  if (failed) throw failed.reason;
}

async function clearMemberCache(userId: string): Promise<void> {
  const cache = await openCache(userId);
  try {
    await cache.clear();
  } finally {
    await cache.close().catch(() => undefined);
  }
}

async function parkMemberCache(userId: string): Promise<void> {
  const cache = await openCache(userId);
  try {
    await cache.park();
  } finally {
    await cache.close().catch(() => undefined);
  }
}
