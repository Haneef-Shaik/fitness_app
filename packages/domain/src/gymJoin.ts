import { z } from 'zod';
import { id, timestamp } from './models.ts';

// The wire shapes of G18.join: joining a gym without a verified phone (PRD 14.1, 16.1; AC07, AC23). The server
// (supabase/migrations/20261228090000_g18_join_requests.sql) is the authority. An account with no verified phone asks to join with the invite
// code and gets a 6-digit match code; an owner or manager links it only by typing that code. No answer to staff carries the code, the account
// or anything personal beyond the register row and, only if the member chose to share it, the email address.

export const JOIN_MATCH_CODE_LENGTH = 6;
export const JOIN_MATCH_ATTEMPT_LIMIT = 5;

/** The match code as the server compares it: digits only, so spaces typed between groups are dropped. */
export const joinMatchCodeForm = (value: string): string => value.replace(/[^0-9]/g, '');

export const JOIN_REFUSAL_REASONS = [
  'invalid',
  'expired',
  'not_adult',
  'contact_gym',
  'duplicate_identity',
  'use_verified_phone',
] as const;
export const joinRefusalSchema = z.enum(JOIN_REFUSAL_REASONS);

const matchCode = z.string().regex(/^[0-9]{6}$/);
const requestId = id;
const pendingFields = {
  requestId,
  gymName: z.string(),
  matchCode,
  expiresAt: timestamp,
};

/** gym_join_request_v1. `requested` is a new request, `pending` the same account asking again with the same code. */
export const joinRequestResultSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('requested'), ...pendingFields }).strict(),
  z.object({ status: z.literal('pending'), ...pendingFields }).strict(),
  z
    .object({ status: z.literal('already_linked'), gymId: id, memberId: id, gymName: z.string() })
    .strict(),
  z.object({ status: z.literal('rejected'), reason: joinRefusalSchema }).strict(),
]);
export const joinRequestInputSchema = z
  .object({
    token: z.string().min(1).max(40),
    noticeVersion: z.string().min(1).max(40),
    shareEmail: z.boolean(),
  })
  .strict();

export const JOIN_STATUSES = [
  'pending',
  'confirmed',
  'declined',
  'expired',
  'cancelled',
  'withdrawn',
] as const;
export const joinStatusSchema = z.enum(JOIN_STATUSES);
/** gym_join_status_v1: the caller's own requests of the last 30 days, newest first. The code is there only while it is pending. */
export const joinStatusListSchema = z.array(
  z
    .object({
      requestId,
      gymId: id,
      gymName: z.string(),
      status: joinStatusSchema,
      requestedAt: timestamp,
      expiresAt: timestamp,
      matchCode: matchCode.nullable(),
    })
    .strict(),
);
export const joinWithdrawResultSchema = z
  .object({ requestId, status: z.literal('withdrawn') })
  .strict();

/** gym_join_requests_v1: what an owner or manager needs to check the person in front of them. Strict: nothing else is shown. */
export const joinRequestListSchema = z.array(
  z
    .object({
      requestId,
      memberId: id,
      memberNumber: z.number().int(),
      memberName: z.string(),
      phoneHint: z.string().nullable(),
      joinedOn: z.string(),
      requestedAt: timestamp,
      expiresAt: timestamp,
      email: z.string().nullable(),
      attemptsLeft: z.number().int().min(0).max(JOIN_MATCH_ATTEMPT_LIMIT),
    })
    .strict(),
);

const envelope = <Kind extends string, Payload extends z.ZodType>(kind: Kind, payload: Payload) =>
  z.object({ id, gymId: id, kind: z.literal(kind), payload }).strict();
export const GYM_JOIN_COMMAND_KINDS = ['join.confirm', 'join.decline', 'member.unlink'] as const;
/** gym_join_command_v1: owner and manager only. The command ID makes a retry answer the stored result. */
export const joinCommandSchema = z.union([
  envelope('join.confirm', z.object({ requestId, matchCode: z.string().min(6).max(12) }).strict()),
  envelope('join.decline', z.object({ requestId }).strict()),
  envelope(
    'member.unlink',
    z.object({ memberId: id, expectedRevision: z.number().int().min(1) }).strict(),
  ),
]);
export const joinCommandResultSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('linked'), requestId, memberId: id }).strict(),
  z
    .object({
      status: z.literal('code_mismatch'),
      attemptsLeft: z.number().int().min(0).max(JOIN_MATCH_ATTEMPT_LIMIT),
    })
    .strict(),
  z.object({ status: z.literal('declined'), requestId }).strict(),
  z.object({ status: z.literal('unlinked'), memberId: id }).strict(),
]);
