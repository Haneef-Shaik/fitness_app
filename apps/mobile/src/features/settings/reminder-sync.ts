import { reminderSettings, type Preferences } from '@fitlog/domain';
import { syncWorkoutReminders, type ReminderNotifier } from '@/data/reminders';
import type { OsStatus } from '@/states/permission-primer';
import { loadPreferences } from './account-api';
import { deviceNotifier, notificationGateway } from './device-notifier';

export type ReminderOutcome = 'scheduled' | 'blocked' | 'off';

export interface ReminderDeps {
  readonly notifier: ReminderNotifier;
  readonly permission: { check(kind: 'notifications'): Promise<OsStatus> };
  readonly now: () => Date;
}

const deviceDeps = (): ReminderDeps => ({
  notifier: deviceNotifier(),
  permission: notificationGateway(),
  now: () => new Date(),
});

type ReminderPrefs = Pick<Preferences, 'notifications' | 'reminderDays' | 'reminderTime'>;

/**
 * Brings this phone's workout reminders in line with the preferences (PRD 19.3: they follow the chosen days, time
 * and opt-out, and are updated after each change). Turned off, the scheduled ones are cancelled whatever the
 * permission; turned on without permission, nothing is scheduled and the caller says so.
 */
export async function applyReminders(
  prefs: ReminderPrefs,
  timeZone: string,
  deps: ReminderDeps = deviceDeps(),
): Promise<ReminderOutcome> {
  if (!reminderSettings(prefs, timeZone).enabled) {
    await syncWorkoutReminders(deps.notifier, prefs, timeZone, deps.now());
    return 'off';
  }
  if ((await deps.permission.check('notifications')) !== 'granted') return 'blocked';
  await syncWorkoutReminders(deps.notifier, prefs, timeZone, deps.now());
  return 'scheduled';
}

/** After a time-zone change: the same days and time, re-planned in the new zone. */
export async function resyncReminders(
  timeZone: string,
  deps: ReminderDeps = deviceDeps(),
): Promise<ReminderOutcome> {
  return applyReminders(await loadPreferences(), timeZone, deps);
}
