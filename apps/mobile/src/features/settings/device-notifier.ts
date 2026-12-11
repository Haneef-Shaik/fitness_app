import * as Notifications from 'expo-notifications';
import * as Linking from 'expo-linking';
import type { ScheduledReminder } from '@fitlog/domain';
import type { ReminderNotifier } from '@/data/reminders';
import { t } from '@/lib/i18n';
import type { NativeOutcome, OsStatus, PermissionGateway } from '@/states/permission-primer';

/**
 * The device side of MB-7's reminder port (PRD 19.3): local notifications through expo-notifications. Nothing here
 * asks for a push token or talks to a server. Each notification carries generic copy only (no health detail on the
 * lock screen) and opens Today.
 */
export const REMINDER_CHANNEL = 'workout-reminders';
const WORKOUT_REMINDER = 'workout_reminder';

/** The part of expo-notifications this file uses, so tests can hand in a fake. */
export interface NotificationsApi {
  getAllScheduledNotificationsAsync(): Promise<
    readonly { identifier: string; content: { data: unknown } }[]
  >;
  cancelScheduledNotificationAsync(id: string): Promise<void>;
  scheduleNotificationAsync(request: Notifications.NotificationRequestInput): Promise<string>;
  setNotificationChannelAsync(
    id: string,
    channel: Notifications.NotificationChannelInput,
  ): Promise<unknown>;
  getPermissionsAsync(): Promise<{ status: string; canAskAgain: boolean }>;
  requestPermissionsAsync(): Promise<{ status: string; canAskAgain: boolean }>;
}

const expoApi = Notifications as unknown as NotificationsApi;

function asReminder(item: {
  identifier: string;
  content: { data: unknown };
}): ScheduledReminder | null {
  const data = item.content.data;
  if (typeof data !== 'object' || data === null) return null;
  const { kind, at } = data as { kind?: unknown; at?: unknown };
  if (kind !== WORKOUT_REMINDER || typeof at !== 'string') return null;
  return { id: item.identifier, at, kind };
}

/**
 * Lists only workout reminders. MB-7's reconcile cancels any listed item it did not plan, so listing a rest-timer or
 * any other notification here would cancel it (MB-7 finding L9).
 */
export function deviceNotifier(api: NotificationsApi = expoApi): ReminderNotifier {
  return {
    async list() {
      const all = await api.getAllScheduledNotificationsAsync();
      return all.map(asReminder).filter((r): r is ScheduledReminder => r !== null);
    },
    async cancel(id) {
      await api.cancelScheduledNotificationAsync(id);
    },
    async schedule(request) {
      await api.setNotificationChannelAsync(REMINDER_CHANNEL, {
        name: t('setReminderChannel'),
        importance: Notifications.AndroidImportance.DEFAULT,
        lockscreenVisibility: Notifications.AndroidNotificationVisibility.PRIVATE,
      });
      return api.scheduleNotificationAsync({
        content: {
          title: t('setReminderTitle'),
          body: t('setReminderBody'),
          data: { kind: request.kind, at: request.at, destination: request.destination },
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: new Date(request.at),
          channelId: REMINDER_CHANNEL,
        },
      });
    },
  };
}

/**
 * The notification permission for S3's primer (L-06). A denial the system will still ask about again reads as
 * undetermined, so the primer may run once; a denial it will not ask about again is denied, and only the manual
 * route to the system settings is offered.
 */
export function notificationGateway(api: NotificationsApi = expoApi): PermissionGateway {
  return {
    async check(): Promise<OsStatus> {
      const { status, canAskAgain } = await api.getPermissionsAsync();
      if (status === 'granted') return 'granted';
      return canAskAgain ? 'undetermined' : 'denied';
    },
    async request(): Promise<NativeOutcome> {
      const { status, canAskAgain } = await api.requestPermissionsAsync();
      if (status === 'granted') return 'granted';
      return canAskAgain ? 'denied' : 'blocked';
    },
    async openSettings() {
      await Linking.openSettings();
    },
  };
}
