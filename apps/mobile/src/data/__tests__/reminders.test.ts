import { memoryNotifier, syncWorkoutReminders, type ReminderNotifier } from '../reminders';

// MB-7 box 3: the phone keeps exactly the planned workout reminders. A preference change cancels and schedules only the
// difference, an opt-out clears them, a failed cancel stops before anything is scheduled, and nothing else is kept.

const IST = 'Asia/Kolkata';
const NOW = new Date('2026-12-14T03:00:00Z'); // Monday 08:30 in India

describe('syncWorkoutReminders', () => {
  it('schedules the chosen days at the chosen time with generic copy and an open-app destination', async () => {
    const notifier = memoryNotifier();
    const result = await syncWorkoutReminders(
      notifier,
      { reminderDays: [3, 5], reminderTime: '06:30' },
      IST,
      NOW,
      7,
    );
    expect(result).toEqual({ cancelled: 0, scheduled: 2 });
    const pending = await notifier.list();
    expect(pending.map((r) => r.at)).toEqual([
      '2026-12-16T01:00:00.000Z',
      '2026-12-18T01:00:00.000Z',
    ]);
    expect(notifier.requests().map((r) => [r.kind, r.copyKey, r.destination])).toEqual([
      ['workout_reminder', 'reminder.workout', 'today'],
      ['workout_reminder', 'reminder.workout', 'today'],
    ]);
  });

  it('changes only the difference when the days change, and is idempotent', async () => {
    const notifier = memoryNotifier();
    await syncWorkoutReminders(
      notifier,
      { reminderDays: [3, 5], reminderTime: '06:30' },
      IST,
      NOW,
      7,
    );
    const wednesday = (await notifier.list()).find((r) => r.at.startsWith('2026-12-16'))!;
    const changed = await syncWorkoutReminders(
      notifier,
      { reminderDays: [1, 3], reminderTime: '06:30' },
      IST,
      NOW,
      7,
    );
    expect(changed).toEqual({ cancelled: 1, scheduled: 1 });
    const after = await notifier.list();
    expect(after.map((r) => r.at)).toEqual([
      '2026-12-16T01:00:00.000Z',
      '2026-12-21T01:00:00.000Z',
    ]);
    expect(after[0]!.id).toBe(wednesday.id);
    expect(
      await syncWorkoutReminders(
        notifier,
        { reminderDays: [1, 3], reminderTime: '06:30' },
        IST,
        NOW,
        7,
      ),
    ).toEqual({ cancelled: 0, scheduled: 0 });
  });

  it('an opt-out or no chosen day clears every reminder; a stray reminder of another kind is cancelled', async () => {
    const notifier = memoryNotifier([
      { id: 'stray', at: '2026-12-16T01:00:00.000Z', kind: 'missed_workout' },
    ]);
    await syncWorkoutReminders(notifier, { reminderDays: [3], reminderTime: '06:30' }, IST, NOW, 7);
    expect((await notifier.list()).map((r) => r.kind)).toEqual(['workout_reminder']);
    const off = await syncWorkoutReminders(
      notifier,
      { reminderDays: [3], reminderTime: '06:30', notifications: { workoutReminders: false } },
      IST,
      NOW,
      7,
    );
    expect(off).toEqual({ cancelled: 1, scheduled: 0 });
    expect(await notifier.list()).toEqual([]);
    await syncWorkoutReminders(notifier, { reminderDays: [3] }, IST, NOW, 7);
    await syncWorkoutReminders(notifier, {}, IST, NOW, 7);
    expect(await notifier.list()).toEqual([]);
  });

  it('a failed cancel stops before anything new is scheduled, so no duplicate fires', async () => {
    const base = memoryNotifier();
    await syncWorkoutReminders(base, { reminderDays: [3], reminderTime: '06:30' }, IST, NOW, 7);
    const failing: ReminderNotifier = {
      ...base,
      cancel: async () => {
        throw new Error('notification service unavailable');
      },
    };
    await expect(
      syncWorkoutReminders(failing, { reminderDays: [5], reminderTime: '06:30' }, IST, NOW, 7),
    ).rejects.toThrow('notification service unavailable');
    expect((await base.list()).map((r) => r.at)).toEqual(['2026-12-16T01:00:00.000Z']);
  });
});
