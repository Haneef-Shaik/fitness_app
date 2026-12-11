import { eligibilityDrafts, firstRun } from '@/features/auth/session-actions';

/**
 * After a deletion request, this phone forgets the account: the unfinished eligibility draft (it holds a date of birth)
 * and the first-run position. The member cache is cleared by the store itself. Each part is attempted even if another
 * fails, and a failure is reported to the caller.
 */
export async function forgetAccountOnDevice(userId: string): Promise<void> {
  const results = await Promise.allSettled([
    eligibilityDrafts.clear(userId),
    firstRun.clear(userId),
  ]);
  const failed = results.find((r): r is PromiseRejectedResult => r.status === 'rejected');
  if (failed) throw failed.reason;
}
