import {
  planWorkoutReminders,
  reconcileReminders,
  reminderSettings,
  type Preferences,
  type ReminderKind,
  type ScheduledReminder,
} from '@fitlog/domain';

// MB-7 (PRD 19.3): workout reminders are local notifications on the member's chosen days and time. They carry generic
// copy (no health detail on the lock screen) and open Today. There is no "missed workout" reminder.
//
// The device notification service sits behind ReminderNotifier. expo-notifications is not installed yet, so the app
// has no device adapter; memoryNotifier is the in-memory stand-in the tests use. The screen goal that adds the
// reminder settings (S5) supplies the device adapter and calls syncWorkoutReminders after each preference change.

export const REMINDER_HORIZON_DAYS = 14;

export interface ReminderRequest {
  readonly at: string;
  readonly kind: ReminderKind;
  readonly copyKey: 'reminder.workout';
  readonly destination: 'today';
}
export interface ReminderNotifier {
  list(): Promise<readonly ScheduledReminder[]>;
  cancel(id: string): Promise<void>;
  schedule(request: ReminderRequest): Promise<string>;
}

/**
 * Brings the device's reminders in line with the preferences. Cancels run first and one at a time, so a failure stops
 * the sync before anything new is scheduled and a reminder never fires twice.
 */
export async function syncWorkoutReminders(
  notifier: ReminderNotifier,
  prefs: Pick<Preferences, 'notifications' | 'reminderDays' | 'reminderTime'>,
  timeZone: string,
  now: Date,
  horizonDays = REMINDER_HORIZON_DAYS,
): Promise<{ cancelled: number; scheduled: number }> {
  const planned = planWorkoutReminders(reminderSettings(prefs, timeZone), now, horizonDays);
  const change = reconcileReminders(await notifier.list(), planned);
  for (const id of change.cancel) await notifier.cancel(id);
  for (const reminder of change.schedule)
    await notifier.schedule({
      at: reminder.at,
      kind: reminder.kind,
      copyKey: 'reminder.workout',
      destination: 'today',
    });
  return { cancelled: change.cancel.length, scheduled: change.schedule.length };
}

/** An in-memory notifier: what a device would hold, for tests and for builds without a notification service. */
export function memoryNotifier(
  initial: readonly ScheduledReminder[] = [],
): ReminderNotifier & { requests(): readonly ReminderRequest[] } {
  let pending: readonly ScheduledReminder[] = [...initial];
  let made: readonly ReminderRequest[] = [];
  let next = 0;
  return {
    list: async () => [...pending].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0)),
    cancel: async (id) => {
      pending = pending.filter((r) => r.id !== id);
    },
    schedule: async (request) => {
      next += 1;
      const id = `local-${next}`;
      pending = [...pending, { id, at: request.at, kind: request.kind }];
      made = [...made, request];
      return id;
    },
    requests: () => made,
  };
}
