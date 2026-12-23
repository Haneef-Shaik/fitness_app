import { z } from 'zod';

// PL-10: product analytics events (PRD 23.3; catalog in docs/operations/EVENTS.md). The server records almost every event
// itself, from the command that did the thing. A record is a closed set of pseudonymous ids, a version, a time and the
// operation id: there is deliberately no property bag, so no name, phone, meal text, weight, picture or health value has
// anywhere to go.

export const ANALYTICS_EVENTS = [
  'signup_started',
  'signup_completed',
  'onboarding_completed',
  'workout_started',
  'set_committed',
  'workout_finished',
  'history_previous_opened',
  'meal_confirmed',
  'analysis_started',
  'analysis_ready',
  'analysis_confirmed',
  'analysis_failed',
  'paywall_opened',
  'purchase_verified',
  'gym_import_completed',
  'invite_sent',
  'gym_linked',
  'visit_saved',
  'payment_recorded',
  'freeze_decided',
  'programme_offer_accepted',
] as const;

/** The only events a phone sends: screens the server cannot see being opened. */
export const CLIENT_ANALYTICS_EVENTS = ['history_previous_opened', 'paywall_opened'] as const;
export type ClientAnalyticsEvent = (typeof CLIENT_ANALYTICS_EVENTS)[number];

/** One stored event. */
export const analyticsEventRecordSchema = z.strictObject({
  event: z.enum(ANALYTICS_EVENTS),
  version: z.number().int().min(1),
  subjectId: z.uuid(),
  gymSubjectId: z.uuid().nullable(),
  operationId: z.uuid(),
  occurredAt: z.iso.datetime({ offset: true }),
});
export type AnalyticsEventRecord = z.infer<typeof analyticsEventRecordSchema>;

/**
 * analytics_record_v1. `p_user` is the account that did the thing: the server drops the event unless that account is the
 * one signed in, so a send that outlives a sign-out never lands on another account.
 */
export const analyticsRecordArgsSchema = z.strictObject({
  p_event: z.enum(CLIENT_ANALYTICS_EVENTS),
  p_operation_id: z.uuid(),
  p_user: z.uuid(),
});
export type AnalyticsRecordArgs = z.infer<typeof analyticsRecordArgsSchema>;
