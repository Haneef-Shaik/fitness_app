import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  REMINDER_KINDS,
  accountErasureStatusSchema,
  accountJobSchema,
  deletionPreviewSchema,
  deletionStatusSchema,
  notificationDestination,
  notificationInboxSchema,
  noticeMessage,
  planWorkoutReminders,
  reconcileReminders,
  reminderSettings,
} from './account.ts';
import { preferencesSchema } from './identity.ts';

// MB-7 box 3 (PRD 19.3, 5.3; AC31 notification part): local workout reminders follow the selected days, time and opt-out,
// change when the preferences change, and never include a "missed workout" reminder; inbox destinations open one screen.

const IST = 'Asia/Kolkata';
const NOW = new Date('2026-12-14T03:00:00Z'); // Monday 14 December 2026, 08:30 in India

test('reminders fall on the selected weekdays at the selected local time, after now, within the horizon', () => {
  const plan = planWorkoutReminders(
    { enabled: true, days: [1, 3, 5], time: '06:30', timeZone: IST },
    NOW,
    7,
  );
  assert.deepEqual(
    plan.map((r) => [r.localDate, r.at]),
    [
      // Monday 06:30 has passed (now is 08:30), so the first is Wednesday.
      ['2026-12-16', '2026-12-16T01:00:00.000Z'],
      ['2026-12-18', '2026-12-18T01:00:00.000Z'],
      ['2026-12-21', '2026-12-21T01:00:00.000Z'],
    ],
  );
  assert.ok(plan.every((r) => r.kind === 'workout_reminder'));
  const later = planWorkoutReminders(
    { enabled: true, days: [1], time: '09:00', timeZone: IST },
    NOW,
    7,
  );
  assert.deepEqual(
    later.map((r) => r.localDate),
    ['2026-12-14', '2026-12-21'],
    'today still counts when its time is ahead',
  );
});

test('opting out, or choosing no day, schedules nothing', () => {
  assert.deepEqual(
    planWorkoutReminders(
      { enabled: false, days: [1, 2, 3], time: '07:00', timeZone: IST },
      NOW,
      14,
    ),
    [],
  );
  assert.deepEqual(
    planWorkoutReminders({ enabled: true, days: [], time: '07:00', timeZone: IST }, NOW, 14),
    [],
  );
});

test('the horizon is 1 to 64 days, and settings outside the preference rules are refused', () => {
  const on = { enabled: true, days: [1], time: '07:00', timeZone: IST };
  for (const horizon of [0, 65, 1.5])
    assert.throws(() => planWorkoutReminders(on, NOW, horizon), /horizon/);
  assert.equal(planWorkoutReminders(on, NOW, 64).length, 9);
  assert.throws(() => planWorkoutReminders({ ...on, days: [0] }, NOW, 7));
  assert.throws(() => planWorkoutReminders({ ...on, time: '25:00' }, NOW, 7));
  assert.throws(() => planWorkoutReminders({ ...on, timeZone: 'Mars/Base' }, NOW, 7));
});

test('the local time holds across a daylight-saving change, and a time inside the gap moves forward by the length of the gap', () => {
  const ny = 'America/New_York';
  // Sunday 8 March 2026 at 02:30 does not exist in New York; Monday 9 March is after the change.
  const plan = planWorkoutReminders(
    { enabled: true, days: [7, 1], time: '02:30', timeZone: ny },
    new Date('2026-03-07T12:00:00Z'),
    3,
  );
  assert.deepEqual(
    plan.map((r) => [r.localDate, r.at]),
    [
      ['2026-03-08', '2026-03-08T07:30:00.000Z'],
      ['2026-03-09', '2026-03-09T06:30:00.000Z'],
    ],
  );
  const eight = planWorkoutReminders(
    { enabled: true, days: [6, 7], time: '08:00', timeZone: ny },
    new Date('2026-03-07T00:00:00Z'),
    2,
  );
  assert.deepEqual(
    eight.map((r) => r.at),
    ['2026-03-07T13:00:00.000Z', '2026-03-08T12:00:00.000Z'],
  );
});

test('on a fall-back night an ambiguous time rings once, at its first occurrence', () => {
  // Sunday 1 November 2026: 01:30 happens twice in New York (EDT, then EST).
  const plan = planWorkoutReminders(
    { enabled: true, days: [7], time: '01:30', timeZone: 'America/New_York' },
    new Date('2026-10-31T12:00:00Z'),
    2,
  );
  assert.deepEqual(
    plan.map((r) => r.at),
    ['2026-11-01T05:30:00.000Z'],
  );
});

test('reminder settings come from the stored preferences, with the opt-out on by default only when a schedule exists', () => {
  assert.deepEqual(reminderSettings({}, IST), {
    enabled: false,
    days: [],
    time: '07:00',
    timeZone: IST,
  });
  assert.deepEqual(
    reminderSettings(
      { reminderDays: [2, 4], reminderTime: '18:15', notifications: { workoutReminders: true } },
      IST,
    ),
    { enabled: true, days: [2, 4], time: '18:15', timeZone: IST },
  );
  assert.equal(
    reminderSettings({ reminderDays: [2], notifications: { workoutReminders: false } }, IST)
      .enabled,
    false,
  );
  assert.equal(reminderSettings({ reminderDays: [2] }, IST).enabled, true);
  // The same rules as update_preferences_v1.
  for (const bad of [
    { reminderDays: [8] },
    { reminderDays: [0] },
    { reminderDays: [1, 1] },
    { reminderTime: '24:00' },
    { reminderTime: '7:00' },
  ])
    assert.equal(preferencesSchema.safeParse(bad).success, false, JSON.stringify(bad));
  assert.equal(
    preferencesSchema.safeParse({ reminderDays: [1, 7], reminderTime: '23:59' }).success,
    true,
  );
});

test('a preference change cancels what no longer fits and schedules only what is missing; an opt-out cancels everything', () => {
  const before = planWorkoutReminders(
    { enabled: true, days: [1, 3], time: '06:30', timeZone: IST },
    NOW,
    7,
  );
  const scheduled = before.map((r, i) => ({ id: `n${i}`, at: r.at, kind: r.kind }));
  const after = planWorkoutReminders(
    { enabled: true, days: [3, 5], time: '06:30', timeZone: IST },
    NOW,
    7,
  );
  const change = reconcileReminders(scheduled, after);
  assert.deepEqual(
    change.cancel,
    scheduled.filter((s) => !after.some((a) => a.at === s.at)).map((s) => s.id),
  );
  assert.deepEqual(
    change.schedule.map((r) => r.localDate),
    ['2026-12-18'],
  );
  const off = reconcileReminders(
    scheduled,
    planWorkoutReminders({ enabled: false, days: [3], time: '06:30', timeZone: IST }, NOW, 7),
  );
  assert.deepEqual(
    off.cancel,
    scheduled.map((s) => s.id),
  );
  assert.deepEqual(off.schedule, []);
  // Anything of another kind found on the device (a stale or foreign reminder) is cancelled, never kept.
  const stray = reconcileReminders([{ id: 'x', at: after[0]!.at, kind: 'missed_workout' }], after);
  assert.deepEqual(stray.cancel, ['x']);
  assert.equal(stray.schedule.length, after.length);
});

test('there is no missed-workout reminder: the only kind is a plain workout reminder', () => {
  assert.deepEqual([...REMINDER_KINDS], ['workout_reminder']);
  const all = planWorkoutReminders(
    { enabled: true, days: [1, 2, 3, 4, 5, 6, 7], time: '05:00', timeZone: IST },
    NOW,
    28,
  );
  assert.equal(all.length, 28);
  assert.ok(all.every((r) => r.kind === 'workout_reminder'));
});

test('an inbox destination opens one screen (a ready export by its id, a failed one the export list); anything else opens nothing', () => {
  const id = '3b2a1c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d';
  assert.deepEqual(notificationDestination(`account/export/${id}`), {
    screen: 'account-export',
    id,
  });
  assert.deepEqual(notificationDestination('account/exports'), { screen: 'account-exports' });
  assert.deepEqual(notificationDestination('notifications'), { screen: 'notifications' });
  assert.deepEqual(notificationDestination(`food/analysis/${id}`), { screen: 'food-analysis', id });
  for (const bad of [
    'notifications/',
    'account/exports/',
    'account/exportsx',
    'account/export/',
    `account/export/${id}/x`,
    `https://x.example/${id}`,
    `account/deletion/${id}`,
    '',
  ])
    assert.equal(notificationDestination(bad), null, bad);
});

test('the account read models parse what the server returns', () => {
  const id = '3b2a1c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d';
  const at = '2026-12-14T03:00:00.000Z';
  assert.ok(
    notificationInboxSchema.parse({
      unread: 1,
      items: [
        {
          id,
          kind: 'export_ready',
          destination: `account/export/${id}`,
          params: {},
          createdAt: at,
          read: false,
          readAt: null,
          revision: 1,
        },
      ],
    }),
  );
  assert.ok(
    notificationInboxSchema.parse({
      unread: 1,
      items: [
        {
          id,
          kind: 'export_failed',
          destination: 'account/exports',
          params: {},
          createdAt: at,
          read: false,
          readAt: null,
          revision: 1,
        },
      ],
    }),
  );
  assert.equal(
    notificationInboxSchema.safeParse({ unread: 0, items: [{ kind: 'missed_workout' }] }).success,
    false,
  );
  assert.ok(
    accountJobSchema.parse({
      jobId: id,
      kind: 'account.export',
      status: 'queued',
      requestedAt: at,
      dueBy: at,
      updatedAt: at,
      exportId: null,
      expiresAt: null,
    }),
  );
  assert.ok(
    deletionStatusSchema.parse({
      requestId: id,
      status: 'in_progress',
      requestedAt: at,
      dueBy: at,
      completedAt: null,
    }),
  );
  assert.ok(
    deletionPreviewSchema.parse({
      reauthenticationRequired: false,
      soleOwnerGyms: [],
      staffRoles: 0,
      linkedGymCards: 1,
      activeExports: 0,
      photos: 2,
      subscription: 'none',
      erasureDays: 30,
      consequences: ['sign_out_everywhere'],
    }),
  );
});

test('account_erasure_status_v1 says erased or unknown and nothing else (PL-11)', () => {
  for (const status of ['erased', 'unknown'])
    assert.deepEqual(accountErasureStatusSchema.parse({ status }), { status });
  for (const reply of [
    {},
    { status: 'deleted' },
    { status: 'erased', erasedAt: null },
    null,
    'erased',
  ])
    assert.equal(accountErasureStatusSchema.safeParse(reply).success, false, JSON.stringify(reply));
});

test('a message from FitLog carries its own title and text; any other notice, or a broken one, carries none', () => {
  const [notice] = notificationInboxSchema.parse({
    unread: 1,
    items: [
      {
        id: '3b2a1c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d',
        kind: 'message',
        destination: 'notifications',
        params: { title: 'Gym closed on Monday', body: 'We open again on Tuesday.' },
        createdAt: '2026-12-27T09:00:00Z',
        read: false,
        readAt: null,
        revision: 1,
      },
    ],
  }).items;
  assert.deepEqual(noticeMessage(notice!), {
    title: 'Gym closed on Monday',
    body: 'We open again on Tuesday.',
  });
  assert.equal(noticeMessage({ ...notice!, kind: 'export_ready' }), null);
  for (const params of [
    {},
    { title: 'Only a title' },
    { title: '', body: 'x' },
    { title: 1, body: 'x' },
  ])
    assert.equal(noticeMessage({ ...notice!, params }), null, JSON.stringify(params));
});
