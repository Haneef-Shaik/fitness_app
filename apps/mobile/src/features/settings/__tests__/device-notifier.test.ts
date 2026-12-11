/** SC-6: the device side of MB-7's reminder port, over expo-notifications, and the reminder sync the screens call. */
import { memoryNotifier } from '@/data/reminders';
import { setCurrentLocale } from '@/lib/i18n';
import {
  REMINDER_CHANNEL,
  deviceNotifier,
  notificationGateway,
  type NotificationsApi,
} from '../device-notifier';
import { applyReminders } from '../reminder-sync';

jest.mock('expo-linking', () => ({ openSettings: jest.fn(async () => {}) }));
jest.mock('@/lib/supabase', () => ({ requireBackend: () => ({}) }));

function fakeApi(scheduled: { identifier: string; content: { data: unknown } }[] = []) {
  let next = 0;
  const api = {
    getAllScheduledNotificationsAsync: jest.fn(async () => scheduled),
    cancelScheduledNotificationAsync: jest.fn(async () => {}),
    scheduleNotificationAsync: jest.fn(async (_request: unknown) => `n-${++next}`),
    setNotificationChannelAsync: jest.fn(async () => null),
    getPermissionsAsync: jest.fn(async () => ({ status: 'granted', canAskAgain: true })),
    requestPermissionsAsync: jest.fn(async () => ({ status: 'granted', canAskAgain: true })),
  };
  return api as typeof api & NotificationsApi;
}

beforeEach(() => setCurrentLocale('en'));

describe('deviceNotifier', () => {
  it('lists only workout reminders, so a rest timer or anything else is never cancelled by a sync (MB-7 L9)', async () => {
    const api = fakeApi([
      {
        identifier: 'a',
        content: { data: { kind: 'workout_reminder', at: '2026-12-14T13:00:00.000Z' } },
      },
      {
        identifier: 'b',
        content: { data: { kind: 'rest_timer', at: '2026-12-12T10:00:00.000Z' } },
      },
      { identifier: 'c', content: { data: null } },
      { identifier: 'd', content: { data: { kind: 'workout_reminder' } } },
    ]);
    await expect(deviceNotifier(api).list()).resolves.toEqual([
      { id: 'a', at: '2026-12-14T13:00:00.000Z', kind: 'workout_reminder' },
    ]);
  });

  it('schedules with generic copy, no health detail, on the reminders channel, opening Today', async () => {
    const api = fakeApi();
    const id = await deviceNotifier(api).schedule({
      at: '2026-12-14T13:00:00.000Z',
      kind: 'workout_reminder',
      copyKey: 'reminder.workout',
      destination: 'today',
    });
    expect(id).toBe('n-1');
    expect(api.setNotificationChannelAsync).toHaveBeenCalledWith(
      REMINDER_CHANNEL,
      expect.objectContaining({ name: 'Workout reminders' }),
    );
    const request = api.scheduleNotificationAsync.mock.calls[0]![0] as {
      content: { title: string; body: string; data: Record<string, unknown> };
      trigger: { date: Date; channelId: string };
    };
    expect(request.content.title).toBe('FitLog');
    expect(request.content.body).toBe('Time for your workout.');
    expect(request.content.data).toEqual({
      kind: 'workout_reminder',
      at: '2026-12-14T13:00:00.000Z',
      destination: 'today',
    });
    expect(request.trigger.date.toISOString()).toBe('2026-12-14T13:00:00.000Z');
    expect(request.trigger.channelId).toBe(REMINDER_CHANNEL);
  });

  it('cancels by id', async () => {
    const api = fakeApi();
    await deviceNotifier(api).cancel('a');
    expect(api.cancelScheduledNotificationAsync).toHaveBeenCalledWith('a');
  });
});

describe('notificationGateway', () => {
  it.each([
    [{ status: 'granted', canAskAgain: true }, 'granted'],
    [{ status: 'undetermined', canAskAgain: true }, 'undetermined'],
    [{ status: 'denied', canAskAgain: true }, 'undetermined'],
    [{ status: 'denied', canAskAgain: false }, 'denied'],
  ])('reads %j as %s', async (answer, status) => {
    const api = fakeApi();
    api.getPermissionsAsync.mockResolvedValueOnce(answer);
    await expect(notificationGateway(api).check('notifications')).resolves.toBe(status);
  });

  it.each([
    [{ status: 'granted', canAskAgain: true }, 'granted'],
    [{ status: 'denied', canAskAgain: true }, 'denied'],
    [{ status: 'denied', canAskAgain: false }, 'blocked'],
  ])('a prompt answered %j is %s', async (answer, outcome) => {
    const api = fakeApi();
    api.requestPermissionsAsync.mockResolvedValueOnce(answer);
    await expect(notificationGateway(api).request('notifications')).resolves.toBe(outcome);
  });
});

describe('applyReminders', () => {
  const NOW = new Date('2026-12-12T06:00:00.000Z');
  const prefs = { reminderDays: [1, 3, 5], reminderTime: '18:30' };
  const granted = { check: jest.fn(async () => 'granted' as const) };
  const denied = { check: jest.fn(async () => 'denied' as const) };

  it('schedules the planned reminders when notifications are allowed', async () => {
    const notifier = memoryNotifier();
    await expect(
      applyReminders(prefs, 'Asia/Kolkata', { notifier, permission: granted, now: () => NOW }),
    ).resolves.toBe('scheduled');
    expect(notifier.requests().length).toBeGreaterThan(0);
    expect(notifier.requests()[0]).toMatchObject({ at: '2026-12-14T13:00:00.000Z' });
  });

  it('schedules nothing while notifications are denied, and says so', async () => {
    const notifier = memoryNotifier();
    await expect(
      applyReminders(prefs, 'Asia/Kolkata', { notifier, permission: denied, now: () => NOW }),
    ).resolves.toBe('blocked');
    expect(notifier.requests()).toEqual([]);
  });

  it('switching reminders off cancels the ones already scheduled, whatever the permission', async () => {
    const notifier = memoryNotifier([
      { id: 'old', at: '2026-12-14T13:00:00.000Z', kind: 'workout_reminder' },
    ]);
    await expect(
      applyReminders({ ...prefs, notifications: { workoutReminders: false } }, 'Asia/Kolkata', {
        notifier,
        permission: denied,
        now: () => NOW,
      }),
    ).resolves.toBe('off');
    await expect(notifier.list()).resolves.toEqual([]);
  });
});
