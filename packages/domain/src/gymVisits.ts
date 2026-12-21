import { z } from 'zod';
import { id, localDate, timestamp } from './models.ts';

// The wire shapes and the pure rules of G19.api: gym visits, historical participation eligibility and offline reconciliation
// (PRD 15.1, 17, 20.1.1; AC08, AC24, AC32, AC37, AC39). The server (supabase/migrations/20261223090000 and 20261223090100) is
// the authority; these schemas and rules let the app refuse before a round trip what the RPCs would refuse, and let the app
// and the server share one table of decisions (packages/domain/fixtures/visit-eligibility.v1.json). No schema here carries a
// coordinate: the phone turns a position into one of three bands on the device and sends the band only. A member's own view of
// a visit has no device id, no external event id, no actor key and no staff-typed text (H1).

const gymId = id;
const commandId = id;
const visitId = id;
const memberId = id;

export const VISIT_RULES = Object.freeze({
  /** Inside the gym means within this distance of the gym's saved point, judged on the phone. */
  radiusMetres: 150,
  /** A position reading older than this is not a reading. */
  readingMaxAgeSeconds: 60,
  /** A position reading less exact than this is not a reading. */
  accuracyMaxMetres: 100,
  /** A device clock further than this from the server's puts the visit in time review. */
  clockSkewMaxMinutes: 10,
  /** An event that reaches the server later than this after it happened goes to time review. */
  lateSyncMaxHours: 72,
  /** A visit more than this far ahead of the server clock is refused. */
  futureMaxMinutes: 5,
  /** A roster cache older than this at the visit cannot create a staff visit. */
  rosterMaxAgeHours: 24,
  importMaxRows: 500,
  importDeviceIdMax: 60,
});

const MINUTE_MS = 60_000;
const HOUR_MS = 3_600_000;

/** The closed set of reasons a visit does not rank, in the order the decision lists them. */
export const ELIGIBILITY_REASONS = [
  'not_adult',
  'not_linked',
  'archived',
  'no_active_membership',
  'frozen',
  'unverified',
  'time_review',
  'rejected',
] as const;
export const eligibilityReasonSchema = z.enum(ELIGIBILITY_REASONS);
export type EligibilityReason = z.infer<typeof eligibilityReasonSchema>;

/** What the phone says about where it was, never where it was. */
export const LOCATION_BANDS = ['inside', 'outside', 'unknown'] as const;
export const locationBandSchema = z.enum(LOCATION_BANDS);
export type LocationBand = z.infer<typeof locationBandSchema>;

export const VISIT_SOURCES = ['staff', 'self', 'device'] as const;
export const VISIT_VERIFICATIONS = [
  'staff_verified',
  'self_verified',
  'unverified',
  'needs_review',
] as const;
export const ELIGIBILITY_CAUSES = [
  'occurrence',
  'backdated_freeze',
  'backdated_cancellation',
  'age_correction',
  'membership_correction',
  'link_correction',
  'review_accepted',
  'review_rejected',
] as const;
export const REBUILD_CAUSES = [
  'membership_correction',
  'link_correction',
  'age_correction',
] as const;
export const IMPORT_ROW_STATUSES = [
  'new',
  'same_day',
  'duplicate_event',
  'unknown_member',
  'invalid_time',
  'future_time',
  'invalid_row',
] as const;
const verification = z.enum(VISIT_VERIFICATIONS);
const review = z.enum(['accepted', 'rejected']);

/** The device-side judgement: a reading with a known accuracy and age, within the radius, is inside; anything not usable is unknown. */
export function classifyLocationBand(
  reading: { distanceMetres?: number; accuracyMetres?: number; readingAgeSeconds?: number },
  radiusMetres: number = VISIT_RULES.radiusMetres,
): LocationBand {
  const { distanceMetres, accuracyMetres, readingAgeSeconds } = reading;
  const usable = (n: number | undefined): n is number =>
    typeof n === 'number' && Number.isFinite(n) && n >= 0;
  if (!usable(distanceMetres) || !usable(accuracyMetres) || !usable(readingAgeSeconds))
    return 'unknown';
  if (accuracyMetres > VISIT_RULES.accuracyMaxMetres) return 'unknown';
  if (readingAgeSeconds > VISIT_RULES.readingMaxAgeSeconds) return 'unknown';
  return distanceMetres <= radiusMetres ? 'inside' : 'outside';
}

/** Why an event needs an owner's look: a clock off by more than ten minutes (checked first), or an event more than 72 hours old on arrival. */
export function visitTimeReview(input: {
  occurredAt: string;
  receivedAt: string;
  clientNow?: string;
}): 'clock_skew' | 'late_sync' | null {
  const occurred = Date.parse(input.occurredAt);
  const received = Date.parse(input.receivedAt);
  if (Number.isNaN(occurred) || Number.isNaN(received)) return 'clock_skew';
  if (input.clientNow !== undefined) {
    const client = Date.parse(input.clientNow);
    if (
      Number.isNaN(client) ||
      Math.abs(client - received) > VISIT_RULES.clockSkewMaxMinutes * MINUTE_MS
    )
      return 'clock_skew';
  }
  return received - occurred > VISIT_RULES.lateSyncMaxHours * HOUR_MS ? 'late_sync' : null;
}

/** A visit more than five minutes ahead of the server clock is refused; so is a time that cannot be read. */
export function visitFutureRefused(occurredAt: string, now: string): boolean {
  const occurred = Date.parse(occurredAt);
  const at = Date.parse(now);
  if (Number.isNaN(occurred) || Number.isNaN(at)) return true;
  return occurred - at > VISIT_RULES.futureMaxMinutes * MINUTE_MS;
}

/** A staff device whose roster was synced more than 24 hours before the visit cannot create it. */
export function rosterFresh(rosterSyncedAt: string, occurredAt: string): boolean {
  const synced = Date.parse(rosterSyncedAt);
  const occurred = Date.parse(occurredAt);
  if (Number.isNaN(synced) || Number.isNaN(occurred)) return false;
  return occurred - synced <= VISIT_RULES.rosterMaxAgeHours * HOUR_MS;
}

export interface VisitEligibilityInput {
  adult: boolean;
  linked: boolean;
  archived: boolean;
  membership: boolean;
  frozen: boolean;
  verificationClass: 'staff_verified' | 'self_verified' | 'unverified';
  timeReviewOpen: boolean;
  rejected: boolean;
}

/** The same decision as private.visit_eligibility_decision. Reasons keep the fixed order; no reason means the visit ranks. */
export function visitEligibilityDecision(input: VisitEligibilityInput): {
  eligible: boolean;
  reasons: EligibilityReason[];
} {
  const reasons: EligibilityReason[] = [];
  if (!input.adult) reasons.push('not_adult');
  if (!input.linked) reasons.push('not_linked');
  if (input.archived) reasons.push('archived');
  if (!input.membership) reasons.push('no_active_membership');
  if (input.frozen) reasons.push('frozen');
  if (input.verificationClass === 'unverified') reasons.push('unverified');
  if (input.timeReviewOpen) reasons.push('time_review');
  if (input.rejected) reasons.push('rejected');
  return { eligible: reasons.length === 0, reasons };
}

/** FLP1.<gym id>.<version>.<32 hex MAC>: names a gym and a version, never a member. */
const POSTER_PATTERN =
  /^FLP1\.([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.([1-9][0-9]{0,5})\.([0-9a-f]{32})$/;
export const posterPayloadSchema = z.string().regex(POSTER_PATTERN);
/** The parts of a poster text, or null when it is not one. The MAC can only be checked by the server. */
export function parsePosterPayload(
  text: string,
): { gymId: string; version: number; mac: string } | null {
  const match = POSTER_PATTERN.exec(text);
  return match ? { gymId: match[1]!, version: Number(match[2]), mac: match[3]! } : null;
}

const reasons = z.array(eligibilityReasonSchema);
const eligibilityVersion = z.number().int().min(1);
const count = z.number().int().min(0);

/** gym_checkin_v1: a linked adult's own check-in. A band and two clocks, an optional poster, and never a coordinate. */
export const checkinPayloadSchema = z
  .object({
    visitId,
    occurredAt: timestamp,
    clientNow: timestamp,
    poster: posterPayloadSchema.optional(),
    locationBand: locationBandSchema,
  })
  .strict();
export const checkinCommandSchema = z
  .object({
    id: commandId,
    gymId,
    kind: z.literal('visit.checkin'),
    payload: checkinPayloadSchema,
  })
  .strict();
const decided = {
  localDate,
  verification,
  eligible: z.boolean(),
  reasons,
  eligibilityVersion,
  counted: z.boolean(),
  duplicate: z.boolean(),
};
export const checkinResultSchema = z
  .object({ eventId: id, visitId, occurredAt: timestamp, ...decided })
  .strict();

const envelope = <Kind extends string, Payload extends z.ZodType>(kind: Kind, payload: Payload) =>
  z.object({ id: commandId, gymId, kind: z.literal(kind), payload }).strict();
export const posterCommandSchema = z.discriminatedUnion('kind', [
  envelope('poster.issue', z.object({ revokePrevious: z.boolean().optional() }).strict()),
  envelope('poster.revoke', z.object({ version: z.number().int().min(1) }).strict()),
]);
export const posterIssueResultSchema = z
  .object({ version: z.number().int().min(1), payload: posterPayloadSchema, issuedAt: timestamp })
  .strict();
export const posterRevokeResultSchema = z
  .object({ version: z.number().int().min(1), revokedAt: timestamp })
  .strict();
export const posterReadSchema = z
  .object({
    gymId,
    current: z
      .object({
        version: z.number().int().min(1),
        payload: posterPayloadSchema,
        issuedAt: timestamp,
      })
      .strict()
      .nullable(),
    versions: z.array(
      z
        .object({
          version: z.number().int().min(1),
          issuedAt: timestamp,
          revokedAt: timestamp.nullable(),
        })
        .strict(),
    ),
  })
  .strict();

/** gym_command_v1 visit.record: a staff mark. rosterSyncedAt is the time the staff device last synced its roster. */
export const visitRecordPayloadSchema = z
  .object({
    memberId,
    visitId,
    occurredAt: timestamp,
    clientNow: timestamp.optional(),
    rosterSyncedAt: timestamp.optional(),
  })
  .strict();
export const visitRecordResultSchema = z.object({ id: visitId, ...decided }).strict();
export const visitReviewPayloadSchema = z
  .object({ visitId, decision: z.enum(['accept', 'reject']) })
  .strict();
export const visitReviewResultSchema = z
  .object({
    id: visitId,
    decision: z.enum(['accept', 'reject']),
    review,
    eligible: z.boolean(),
    reasons,
    eligibilityVersion,
  })
  .strict();
export const visitRebuildPayloadSchema = z
  .object({ memberId, cause: z.enum(REBUILD_CAUSES) })
  .strict();
export const visitRebuildResultSchema = z
  .object({ memberId, examined: count, changed: count })
  .strict();
export const visitReconcilePayloadSchema = z
  .object({
    visitId,
    memberId,
    originalOperationId: id,
    originalActorId: id,
    occurredAt: timestamp,
    decision: z.enum(['accept', 'reject']),
  })
  .strict();
export const visitReconcileResultSchema = z.union([
  z
    .object({
      id: visitId,
      ...decided,
      decision: z.literal('accept'),
      originalOperationId: id,
    })
    .strict(),
  z.object({ id: z.null(), decision: z.literal('reject'), originalOperationId: id }).strict(),
]);

const importRow = z
  .object({
    externalEventId: z.string().min(1).max(100),
    memberNumber: z.number().int().min(1),
    occurredAt: timestamp,
  })
  .strict();
export const visitImportPayloadSchema = z
  .object({
    deviceId: z.string().regex(/^[A-Za-z0-9._-]{1,60}$/),
    rows: z.array(importRow).min(1).max(VISIT_RULES.importMaxRows),
  })
  .strict();
export const visitImportPreviewSchema = z
  .object({
    rows: z.array(z.object({ index: count, status: z.enum(IMPORT_ROW_STATUSES) }).strict()),
    counts: z
      .object({
        new: count,
        sameDay: count,
        duplicateEvent: count,
        unknownMember: count,
        invalidTime: count,
        futureTime: count,
        invalidRow: count,
      })
      .strict(),
  })
  .strict();
export const visitImportResultSchema = z
  .object({
    created: count,
    counted: count,
    duplicateEvents: count,
    unknownMembers: count,
    invalid: count,
  })
  .strict();

const memberVisit = {
  id: visitId,
  occurredAt: timestamp,
  localDate,
  receivedAt: timestamp,
  source: z.enum(VISIT_SOURCES),
  verification,
  counted: z.boolean(),
  eligible: z.boolean(),
  eligibilityVersion,
  reasons,
  review: review.nullable(),
};
/** gym_my_visits_v1: what a linked member may see of their own visits. */
export const myVisitsSchema = z
  .object({ visits: z.array(z.object(memberVisit).strict()) })
  .strict();
/** gym_visits_v1: staff see the evidence and the version history too. */
export const staffVisitsSchema = z
  .object({
    visits: z.array(
      z
        .object({
          ...memberVisit,
          memberId,
          locationBand: locationBandSchema.nullable(),
          posterVersion: z.number().int().min(1).nullable(),
          deviceId: z.string().nullable(),
          externalEventId: z.string().nullable(),
          actorId: id.nullable(),
          reconciledFrom: z.object({ operationId: id, actorId: id }).strict().nullable(),
          versions: z.array(
            z
              .object({
                version: eligibilityVersion,
                eligible: z.boolean(),
                reasons,
                cause: z.enum(ELIGIBILITY_CAUSES),
                at: timestamp,
              })
              .strict(),
          ),
        })
        .strict(),
    ),
  })
  .strict();
