import { eligibilityDrafts, firstRun } from '@/features/auth/session-actions';
import { clearHealthSettings } from '@/features/health/settings-store';
import { deviceNotifier } from './device-notifier';
import { widgetPublisher } from '@/features/widgets/publish';
import { clearExportFiles } from './export-bundle';

export interface ForgetDeps {
  readonly clearEligibilityDraft: (userId: string) => Promise<void>;
  readonly clearFirstRun: (userId: string) => Promise<void>;
  readonly cancelReminders: () => Promise<void>;
  readonly clearExportFiles: () => Promise<void>;
  readonly clearWidgets: () => Promise<void>;
  readonly clearHealthSettings: (userId: string) => Promise<void>;
}

/** Cancels every workout reminder this app scheduled on the phone (only those: the notifier lists nothing else). */
export async function cancelWorkoutReminders(notifier = deviceNotifier()): Promise<void> {
  const scheduled = await notifier.list();
  await Promise.all(scheduled.map((item) => notifier.cancel(item.id)));
}

const deviceDeps: ForgetDeps = {
  clearEligibilityDraft: (userId) => eligibilityDrafts.clear(userId),
  clearFirstRun: (userId) => firstRun.clear(userId),
  cancelReminders: () => cancelWorkoutReminders(),
  clearExportFiles,
  clearWidgets: () => widgetPublisher.clear(),
  clearHealthSettings,
};

/**
 * After a deletion request (or before a sign-out), this phone forgets the account: the unfinished eligibility draft (it
 * holds a date of birth), the first-run position, the scheduled workout reminders, any export zip left in the cache,
 * the figures on the home-screen widgets and the weight sync choice (AP-10).
 * The member cache is cleared by the store itself. Each part is attempted even if another fails, and a failure is
 * reported to the caller.
 */
export async function forgetAccountOnDevice(
  userId: string,
  deps: ForgetDeps = deviceDeps,
): Promise<void> {
  const results = await Promise.allSettled([
    deps.clearEligibilityDraft(userId),
    deps.clearFirstRun(userId),
    deps.cancelReminders(),
    deps.clearExportFiles(),
    deps.clearWidgets(),
    deps.clearHealthSettings(userId),
  ]);
  const failed = results.find((r): r is PromiseRejectedResult => r.status === 'rejected');
  if (failed) throw failed.reason;
}
