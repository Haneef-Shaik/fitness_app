import { z } from 'zod';
import { id, localDate, timestamp } from './models.ts';

// The wire shapes and the pure rules of G20.api: attendance-based retention, absence and praise alerts with data-quality confidence,
// evidence-based precision, and once-only renewal reminders (PRD 14.2, 15.2, 23.3; AC10, AC11, AC36, AC41). The server
// (supabase/migrations/20261224090000 and 20261224090100) is the authority. The rules here are the TypeScript reference of the SQL
// functions and are tested against the same fixture files (packages/domain/fixtures/renewal-schedule, absence-confidence,
// absence-precision and alert-outcome-rules). Nothing here carries a name, a phone number, a note, a message text or any training,
// nutrition or body detail: every answer is ids, dates, counts and fixed codes (H1).

export const RETENTION_RULES = Object.freeze({
  /** A reminder is never sent before this gym-local hour. */
  windowStartHour: 9,
  /** A reminder is never sent at or after this gym-local hour. */
  windowEndHour: 20,
  /** Reminders are queued to run from this gym-local hour of the due date. */
  dispatchHour: 10,
  /** The absence window: this many open days before today. */
  absenceOpenDays: 7,
  /** A member needs this much membership history before an absence can be raised. */
  minHistoryDays: 14,
  /** The days of visits before the window that show a pattern of attending. */
  priorWindowDays: 14,
  /** Counting visits in that prior window needed for a high-confidence absence. */
  priorVisitsForHigh: 2,
  /** Eligible visit days in a Monday to Sunday week that earn praise. */
  praiseWeekDays: 3,
  /** Closed weeks of that streak that raise a milestone alert. */
  streakMilestones: [2, 4, 8, 12, 26, 52] as readonly number[],
  coverageLookbackDays: 60,
  snoozeDefaultDays: 7,
  snoozeMaxDays: 30,
});

/** The reminder offsets in days from the last included date of a term, in order. */
export const RENEWAL_OFFSETS = [-7, -3, 0, 3] as const;
export type RenewalOffset = (typeof RENEWAL_OFFSETS)[number];

const DAY_MS = 86_400_000;
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

function parseDate(value: string): number {
  const m = DATE_PATTERN.exec(value);
  if (!m) throw new Error(`Not a valid date: ${value}`);
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const back = new Date(ms).toISOString().slice(0, 10);
  if (back !== value) throw new Error(`Not a valid date: ${value}`);
  return ms;
}
const formatDate = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const shift = (value: string, days: number) => formatDate(parseDate(value) + days * DAY_MS);

/**
 * The last included date of a term: finance's exclusive end minus one day. Months keep the start's day, and a start day the target
 * month lacks (31 January plus one month) rolls to the first of the next month, as private.membership_end does.
 */
export function membershipLastIncluded(
  startsOn: string,
  durationValue: number,
  durationUnit: 'days' | 'months',
): string {
  const start = parseDate(startsOn);
  if (!Number.isInteger(durationValue) || durationValue < 1)
    throw new Error('The duration must be a whole number of at least one');
  if (durationUnit === 'days') return formatDate(start + (durationValue - 1) * DAY_MS);
  const date = new Date(start);
  const targetFirst = Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + durationValue, 1);
  const candidate = targetFirst + (date.getUTCDate() - 1) * DAY_MS;
  const sameMonth = new Date(candidate).getUTCMonth() === new Date(targetFirst).getUTCMonth();
  const endExclusive = sameMonth
    ? candidate
    : Date.UTC(new Date(targetFirst).getUTCFullYear(), new Date(targetFirst).getUTCMonth() + 1, 1);
  return formatDate(endExclusive - DAY_MS);
}

/** The four reminder dates of a term from its last included date. */
export function renewalReminderDates(
  lastIncluded: string,
): { offsetDays: RenewalOffset; dueDate: string }[] {
  parseDate(lastIncluded);
  return RENEWAL_OFFSETS.map((offsetDays) => ({
    offsetDays,
    dueDate: shift(lastIncluded, offsetDays),
  }));
}

/** The logical key of a reminder. It names no date, so a moved end date can never make a second message for one that was sent. */
export function renewalLogicalKey(input: {
  gymId: string;
  memberId: string;
  membershipId: string;
  offsetDays: number;
}): string {
  if (!(RENEWAL_OFFSETS as readonly number[]).includes(input.offsetDays))
    throw new Error('The offset must be -7, -3, 0 or 3');
  return `${input.gymId}/${input.memberId}/${input.membershipId}/renewal/${input.offsetDays}`;
}

/** Whether a gym-local minute of the day is inside [09:00, 20:00). */
export function renewalWindowOpen(minuteOfDay: number): boolean {
  if (!Number.isInteger(minuteOfDay) || minuteOfDay < 0 || minuteOfDay >= 24 * 60)
    throw new Error('The minute of the day is 0 to 1439');
  return (
    minuteOfDay >= RETENTION_RULES.windowStartHour * 60 &&
    minuteOfDay < RETENTION_RULES.windowEndHour * 60
  );
}

/** The last `count` open dates before `today`, oldest first. `openDays` are weekday numbers with 0 for Sunday. */
export function lastOpenDates(today: string, openDays: readonly number[], count: number): string[] {
  const end = parseDate(today);
  const found: string[] = [];
  if (count < 1 || openDays.length === 0) return found;
  for (let back = 1; back <= 90 && found.length < count; back += 1) {
    const ms = end - back * DAY_MS;
    if (openDays.includes(new Date(ms).getUTCDay())) found.unshift(formatDate(ms));
  }
  return found;
}

/** The Monday of the week a date is in. */
export function weekStart(date: string): string {
  const ms = parseDate(date);
  const sinceMonday = (new Date(ms).getUTCDay() + 6) % 7;
  return formatDate(ms - sinceMonday * DAY_MS);
}

export const ABSENCE_CONFIDENCE_REASONS = [
  'gym_partial_mode',
  'capture_complete',
  'capture_partial',
  'capture_unknown',
  'prior_visits_ok',
  'prior_visits_few',
] as const;
export type AbsenceConfidenceReason = (typeof ABSENCE_CONFIDENCE_REASONS)[number];

export interface AbsenceConfidenceInput {
  mode: 'partial' | 'complete';
  linked: boolean;
  completeDays: number;
  partialDays: number;
  unknownDays: number;
  priorVisits: number;
}
export type AbsenceConfidenceResult =
  | { considered: false; confidence: null; reasons: [] }
  | { considered: true; confidence: 'high' | 'low'; reasons: AbsenceConfidenceReason[] };

/**
 * Data-quality confidence of an absence (PRD 15.2). High needs a complete-capture gym, all seven open dates marked complete and a
 * pattern of attending before the window. An app-only gym never gives high and never considers a member who is not linked.
 */
export function absenceConfidence(input: AbsenceConfidenceInput): AbsenceConfidenceResult {
  const counts = [input.completeDays, input.partialDays, input.unknownDays, input.priorVisits];
  if (counts.some((n) => !Number.isInteger(n) || n < 0))
    throw new Error('The coverage counts are whole numbers, not negative');
  if (
    input.completeDays + input.partialDays + input.unknownDays !==
    RETENTION_RULES.absenceOpenDays
  )
    throw new Error('The coverage evidence covers seven open dates');
  if (input.mode === 'partial' && !input.linked)
    return { considered: false, confidence: null, reasons: [] };
  const reasons: AbsenceConfidenceReason[] = [];
  if (input.mode === 'partial') reasons.push('gym_partial_mode');
  else if (input.completeDays === RETENTION_RULES.absenceOpenDays) reasons.push('capture_complete');
  else {
    if (input.partialDays > 0) reasons.push('capture_partial');
    if (input.unknownDays > 0) reasons.push('capture_unknown');
  }
  const pattern = input.priorVisits >= RETENTION_RULES.priorVisitsForHigh;
  reasons.push(pattern ? 'prior_visits_ok' : 'prior_visits_few');
  const high =
    input.mode === 'complete' && input.completeDays === RETENTION_RULES.absenceOpenDays && pattern;
  return { considered: true, confidence: high ? 'high' : 'low', reasons };
}

export const ALERT_DISPOSITIONS = [
  'not_contacted',
  'contacted',
  'already_attending',
  'plans_to_return',
  'renewed',
  'wrong_number',
  'declined',
  'no_response',
] as const;
export const ALERT_VERIFICATIONS = ['verified_absence', 'verified_false_alarm', 'unknown'] as const;
export const ALERT_BASES = [
  'none',
  'member_confirmed_absence',
  'member_confirmed_attendance',
  'complete_capture',
  'verified_visit',
] as const;
/** The refusals of an outcome, in the order the rules are checked. */
export const ALERT_REFUSALS = [
  'basis_without_verification',
  'absence_needs_evidence',
  'false_alarm_needs_evidence',
  'no_member_confirmation',
  'contradiction',
  'plans_to_return_needs_confirmation',
] as const;
/** Every other hint a retention route answers with (HTTP 422), so an app can show a reason for each. The outcome refusals above are hints too. */
export const ALERT_ROUTE_HINTS = [
  'invalid_input',
  'coverage_mode_partial',
  'coverage_date_invalid',
  'coverage_days',
  'window_invalid',
  'capture_not_complete',
  'visit_in_period',
  'no_verified_visit',
  'outcome_not_for_praise',
  'alert_resolved',
  ...ALERT_REFUSALS,
] as const;
export type AlertRouteHint = (typeof ALERT_ROUTE_HINTS)[number];
export type AlertDisposition = (typeof ALERT_DISPOSITIONS)[number];
export type AlertVerification = (typeof ALERT_VERIFICATIONS)[number];
export type AlertBasis = (typeof ALERT_BASES)[number];
export type AlertRefusal = (typeof ALERT_REFUSALS)[number];

/** The first rule an outcome breaks, or null when it is allowed. Contact and verification are separate: a contact alone proves nothing. */
export function alertOutcomeRefusal(input: {
  disposition: AlertDisposition;
  verification: AlertVerification;
  basis: AlertBasis;
}): AlertRefusal | null {
  const { disposition, verification, basis } = input;
  if (verification === 'unknown' && basis !== 'none') return 'basis_without_verification';
  if (
    verification === 'verified_absence' &&
    basis !== 'member_confirmed_absence' &&
    basis !== 'complete_capture'
  )
    return 'absence_needs_evidence';
  if (
    verification === 'verified_false_alarm' &&
    basis !== 'member_confirmed_attendance' &&
    basis !== 'verified_visit'
  )
    return 'false_alarm_needs_evidence';
  if (
    (basis === 'member_confirmed_absence' || basis === 'member_confirmed_attendance') &&
    !['contacted', 'already_attending', 'plans_to_return'].includes(disposition)
  )
    return 'no_member_confirmation';
  if (disposition === 'already_attending' && verification === 'verified_absence')
    return 'contradiction';
  if (disposition === 'plans_to_return' && verification === 'verified_false_alarm')
    return 'contradiction';
  if (
    disposition === 'plans_to_return' &&
    verification === 'verified_absence' &&
    basis !== 'member_confirmed_absence'
  )
    return 'plans_to_return_needs_confirmation';
  return null;
}

export interface AbsencePrecision {
  resolved: number;
  precision: { numerator: number; denominator: number; percentTenths: number } | null;
  coverage: { numerator: number; denominator: number } | null;
}

/** Verified absence over verified absence plus verified false alarm; unknown is excluded and shown; nothing verified gives no figure. */
export function absencePrecision(input: {
  verifiedAbsence: number;
  verifiedFalseAlarm: number;
  unknown: number;
}): AbsencePrecision {
  const { verifiedAbsence, verifiedFalseAlarm, unknown } = input;
  if ([verifiedAbsence, verifiedFalseAlarm, unknown].some((n) => !Number.isInteger(n) || n < 0))
    throw new Error('Each count is a whole number, not negative');
  const verified = verifiedAbsence + verifiedFalseAlarm;
  const resolved = verified + unknown;
  return {
    resolved,
    precision:
      verified === 0
        ? null
        : {
            numerator: verifiedAbsence,
            denominator: verified,
            percentTenths: Math.floor((2000 * verifiedAbsence + verified) / (2 * verified)),
          },
    coverage: resolved === 0 ? null : { numerator: verified, denominator: resolved },
  };
}

// ---------- wire shapes ----------

export const ALERT_RULES = ['absence', 'praise_weekly', 'praise_streak'] as const;
export const ALERT_STATUSES = ['open', 'snoozed', 'resolved'] as const;
const alertConfidenceSchema = z.enum(['high', 'low', 'not_applicable']);

export const alertOutcomeSchema = z
  .object({
    disposition: z.enum(ALERT_DISPOSITIONS),
    verification: z.enum(ALERT_VERIFICATIONS),
    basis: z.enum(ALERT_BASES),
    at: timestamp,
  })
  .strict();

export const retentionAlertSchema = z
  .object({
    id,
    memberId: id,
    rule: z.enum(ALERT_RULES),
    ruleVersion: z.number().int().min(1),
    periodStart: localDate,
    periodEnd: localDate,
    confidence: alertConfidenceSchema,
    confidenceReasons: z.array(z.enum(ABSENCE_CONFIDENCE_REASONS)),
    coverageGaps: z.array(localDate),
    contactAllowed: z.boolean(),
    milestone: z.number().int().min(2).nullable(),
    status: z.enum(ALERT_STATUSES),
    snoozedUntil: timestamp.nullable(),
    closedReason: z.enum(['staff', 'visited_since']).nullable(),
    createdAt: timestamp,
    latestOutcome: alertOutcomeSchema.nullable(),
  })
  .strict();
export type RetentionAlert = z.infer<typeof retentionAlertSchema>;

export const coverageStateSchema = z.enum(['complete', 'partial']);

export const callsSchema = z
  .object({
    asOf: localDate,
    coverage: z
      .object({
        mode: z.enum(['partial', 'complete']),
        days: z.array(
          z.object({ date: localDate, state: coverageStateSchema.nullable() }).strict(),
        ),
      })
      .strict(),
    overdueRenewals: z.array(
      z
        .object({
          memberId: id,
          membershipId: id,
          lastIncluded: localDate,
          daysOverdue: z.number().int().min(1),
          contactAllowed: z.boolean(),
        })
        .strict(),
    ),
    absenceHigh: z.array(retentionAlertSchema),
    absenceLow: z.array(retentionAlertSchema),
    praise: z.array(retentionAlertSchema),
  })
  .strict();
export type RetentionCalls = z.infer<typeof callsSchema>;

export const coverageReadSchema = z
  .object({
    mode: z.enum(['partial', 'complete']),
    days: z.array(
      z
        .object({ date: localDate, open: z.boolean(), state: coverageStateSchema.nullable() })
        .strict(),
    ),
  })
  .strict();

export const REMINDER_STATUSES = [
  'planned',
  'skipped',
  'void',
  'queued',
  'dispatching',
  'held',
  'sent',
  'delivered',
  'failed',
  'suppressed',
  'cancelled',
] as const;
export const renewalRemindersSchema = z
  .object({
    reminders: z.array(
      z
        .object({
          memberId: id,
          membershipId: id,
          offsetDays: z.union([z.literal(-7), z.literal(-3), z.literal(0), z.literal(3)]),
          lastIncluded: localDate,
          dueDate: localDate,
          runAfter: timestamp,
          scheduleVersion: z.number().int().min(1),
          status: z.enum(REMINDER_STATUSES),
          reason: z
            .string()
            .regex(/^[A-Z][A-Z0-9_]{1,63}$/)
            .nullable(),
        })
        .strict(),
    ),
  })
  .strict();

const precisionFigure = z
  .object({
    numerator: z.number().int().min(0),
    denominator: z.number().int().min(1),
    percentTenths: z.number().int().min(0).max(1000),
  })
  .strict();
const coverageFigure = z
  .object({ numerator: z.number().int().min(0), denominator: z.number().int().min(1) })
  .strict();
const precisionSegment = z
  .object({
    alerts: z.number().int().min(0),
    resolved: z.number().int().min(0),
    verifiedAbsence: z.number().int().min(0),
    verifiedFalseAlarm: z.number().int().min(0),
    unknown: z.number().int().min(0),
    precision: precisionFigure.nullable(),
    coverage: coverageFigure.nullable(),
  })
  .strict();
export const precisionReadSchema = z
  .object({
    from: localDate.nullable(),
    to: localDate.nullable(),
    high: precisionSegment,
    low: precisionSegment,
  })
  .strict();

const envelope = { id, gymId: id };
export const alertCommandSchema = z.discriminatedUnion('kind', [
  z
    .object({
      ...envelope,
      kind: z.literal('coverage.mark'),
      payload: z.object({ date: localDate, state: coverageStateSchema }).strict(),
    })
    .strict(),
  z
    .object({
      ...envelope,
      kind: z.literal('alert.outcome'),
      payload: z
        .object({
          alertId: id,
          disposition: z.enum(ALERT_DISPOSITIONS),
          verification: z.enum(ALERT_VERIFICATIONS),
          basis: z.enum(ALERT_BASES),
        })
        .strict(),
    })
    .strict(),
  z
    .object({
      ...envelope,
      kind: z.literal('alert.snooze'),
      payload: z
        .object({
          alertId: id,
          days: z.number().int().min(1).max(RETENTION_RULES.snoozeMaxDays).optional(),
        })
        .strict(),
    })
    .strict(),
  z
    .object({
      ...envelope,
      kind: z.literal('alert.resolve'),
      payload: z.object({ alertId: id }).strict(),
    })
    .strict(),
]);
export type AlertCommand = z.infer<typeof alertCommandSchema>;

export const alertCommandResultSchema = z.union([
  z
    .object({
      date: localDate,
      state: coverageStateSchema,
      previous: coverageStateSchema.nullable(),
    })
    .strict(),
  z
    .object({
      outcomeId: id,
      alertId: id,
      disposition: z.enum(ALERT_DISPOSITIONS),
      verification: z.enum(ALERT_VERIFICATIONS),
      basis: z.enum(ALERT_BASES),
      at: timestamp,
    })
    .strict(),
  z.object({ alertId: id, snoozedUntil: timestamp }).strict(),
  z.object({ alertId: id, status: z.literal('resolved') }).strict(),
]);
