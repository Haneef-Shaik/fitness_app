import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  accountPasswordSetSchema,
  accountStatusSchema,
  activationSchema,
  preferencesUpdateSchema,
  setupAnswersSchema,
} from './identity.ts';

// The identity contract mirrors the server's checks (20261203090000_mb1_identity_hardening.sql), so the app refuses
// before a round trip what save_setup_step_v1 and update_preferences_v1 would refuse.

test('preferences refuse null values, duplicate list entries and more than four logger fields', () => {
  assert.equal(
    preferencesUpdateSchema.safeParse({
      locale: 'hi',
      loggerFields: ['rpe', 'notes'],
      notifications: { restTimer: false },
    }).success,
    true,
  );
  for (const bad of [
    { theme: null },
    { locale: null },
    { notifications: null },
    { notifications: { restTimer: null } },
    { loggerFields: ['rpe', 'rpe'] },
    { loggerFields: ['rpe', 'rir', 'notes', 'tempo', 'rpe'] },
    { dashboardOrder: ['volume', 'volume'] },
    { restSeconds: 1.5 },
    { unknown: 1 },
  ]) {
    assert.equal(preferencesUpdateSchema.safeParse(bad).success, false, JSON.stringify(bad));
  }
});

test('setup answers refuse duplicate equipment and missing or null required answers', () => {
  assert.equal(
    setupAnswersSchema.safeParse({
      schedule: { trainingDays: 4, equipment: ['dumbbells', 'barbell'] },
      body: {},
    }).success,
    true,
  );
  for (const bad of [
    { schedule: { trainingDays: 4, equipment: ['barbell', 'barbell'] } },
    { schedule: { trainingDays: 4 } },
    { experience: {} },
    { goal: { goal: null } },
    { body: { activity: null } },
    { schedule: { trainingDays: 4.5, equipment: ['barbell'] } },
  ]) {
    assert.equal(setupAnswersSchema.safeParse(bad).success, false, JSON.stringify(bad));
  }
});

test('account status is one of the values account_status_v1 returns', () => {
  for (const status of ['none', 'active', 'disabled', 'deletion_pending'])
    assert.equal(accountStatusSchema.parse(status), status);
  assert.equal(accountStatusSchema.safeParse('banned').success, false);
});

test('account_password_set_v1 answers yes or no and nothing else', () => {
  assert.equal(accountPasswordSetSchema.parse(true), true);
  assert.equal(accountPasswordSetSchema.parse(false), false);
  for (const other of [null, 'true', 0, { set: true }])
    assert.equal(accountPasswordSetSchema.safeParse(other).success, false, JSON.stringify(other));
});

test('activation needs every eligibility answer', () => {
  const complete = {
    name: 'Asha',
    dateOfBirth: '1994-02-11',
    timezone: 'Asia/Kolkata',
    locale: 'hi',
    termsVersion: 'development-2026-10-17',
    privacyVersion: 'development-2026-10-17',
  };
  assert.equal(activationSchema.safeParse(complete).success, true);
  assert.equal(activationSchema.safeParse({ ...complete, locale: undefined }).success, false);
});
