import { z } from 'zod';
import { id, timestamp } from './models.ts';

// The wire shapes of G18.api: adult gym linking and purpose-aware utility messages (PRD 14.1, 14.2, 16.1; AC07, AC10, AC23).
// The server (supabase/migrations/20261222090000 to 20261222090200) is the authority. Nothing here carries a member's personal
// fitness data, and a linked member's own card has no staff-only note, tag or external ID (H1). The invite token is shown to the
// invitee only, by message; no result below ever contains it.

const gymId = id;
const memberId = id;
const inviteId = id;
const commandId = id;

export const GYM_INVITE_VALID_DAYS = 7;
export const GYM_INVITE_RESEND_COOLDOWN_HOURS = 24;
export const GYM_CLAIM_ATTEMPT_LIMIT = 10;
export const GYM_CLAIM_ATTEMPT_WINDOW_MINUTES = 15;
/** Twelve characters of a 32-letter alphabet without look-alikes (60 bits), shown as ABCD-EFGH-JKLM. */
export const GYM_INVITE_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const GYM_INVITE_CODE_LENGTH = 12;

/** The code as the server compares it: upper case, letters and digits only (spaces and hyphens typed or pasted are dropped). */
export const inviteCodeForm = (value: string): string =>
  value.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
/** Whether a typed code could be a real one; the app refuses a malformed code before a round trip. */
export const inviteCodeShapeOk = (value: string): boolean => {
  const form = inviteCodeForm(value);
  return (
    form.length === GYM_INVITE_CODE_LENGTH &&
    [...form].every((c) => GYM_INVITE_CODE_ALPHABET.includes(c))
  );
};
export const formatInviteCode = (value: string): string => {
  const form = inviteCodeForm(value);
  return [form.slice(0, 4), form.slice(4, 8), form.slice(8, 12)].filter(Boolean).join('-');
};

/** The invite statuses a record can hold. "Not sent" is the absence of a record, and expired is also computed from the clock. */
export const GYM_INVITE_STATUSES = [
  'queued',
  'sent',
  'delivered',
  'failed',
  'expired',
  'revoked',
  'claimed',
] as const;
export const inviteStatusSchema = z.enum(GYM_INVITE_STATUSES);
/** Why a claim was refused. `contact_gym` is the one answer for a record linked to someone else: it says nothing about whom. */
export const GYM_CLAIM_REASONS = [
  'invalid',
  'expired',
  'phone_unverified',
  'phone_mismatch',
  'not_adult',
  'contact_gym',
  'duplicate_identity',
] as const;
export const claimReasonSchema = z.enum(GYM_CLAIM_REASONS);

export const inviteLookupResultSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('valid'), gymName: z.string(), expiresAt: timestamp }).strict(),
  z.object({ status: z.literal('invalid') }).strict(),
  z.object({ status: z.literal('expired') }).strict(),
]);
export const inviteClaimInputSchema = z
  .object({ token: z.string().min(1).max(40), noticeVersion: z.string().min(1).max(40) })
  .strict();
export const inviteClaimResultSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('linked'), gymId, memberId, gymName: z.string() }).strict(),
  z.object({ status: z.literal('already_linked'), gymId, memberId, gymName: z.string() }).strict(),
  z.object({ status: z.literal('rejected'), reason: claimReasonSchema }).strict(),
]);

const envelope = <Kind extends string, Payload extends z.ZodType>(kind: Kind, payload: Payload) =>
  z.object({ id: commandId, gymId, kind: z.literal(kind), payload }).strict();
export const inviteSendPayloadSchema = z
  .object({
    memberId,
    inviteId,
    expectedRevision: z.number().int().min(1),
    previewHash: z.string().min(1).max(64),
    noticeVersion: z.string().min(1).max(40),
  })
  .strict();
export const inviteRevokePayloadSchema = z.object({ inviteId }).strict();
export const GYM_INVITE_COMMAND_KINDS = ['invite.send', 'invite.revoke'] as const;
/** gym_invite_command_v1: owner, manager and front desk (PRD 12.1). The command ID makes a retry answer the stored result. */
export const inviteCommandSchema = z.union([
  envelope('invite.send', inviteSendPayloadSchema),
  envelope('invite.revoke', inviteRevokePayloadSchema),
]);
export const inviteSendResultSchema = z
  .object({ inviteId, memberId, status: z.literal('queued'), expiresAt: timestamp, messageId: id })
  .strict();
export const inviteRevokeResultSchema = z
  .object({ inviteId, status: z.enum(['revoked', 'expired']) })
  .strict();

export const GYM_INVITE_BLOCKERS = [
  'member_archived',
  'already_linked',
  'no_phone',
  'gym_offboarded',
  'resend_cooldown',
] as const;
export const invitePreviewSchema = z
  .object({
    eligible: z.boolean(),
    blockers: z.array(z.enum(GYM_INVITE_BLOCKERS)),
    expectedRevision: z.number().int().min(1),
    previewHash: z.string(),
    recipient: z.string().nullable(),
    nextAllowedAt: timestamp.nullable(),
    live: z
      .object({
        id: inviteId,
        status: inviteStatusSchema,
        createdAt: timestamp,
        expiresAt: timestamp,
      })
      .strict()
      .nullable(),
    message: z
      .object({
        purpose: z.literal('invite'),
        language: z.string(),
        templateVersion: z.number().int(),
        authorizationBasis: z.literal('utility_enrollment_notice'),
        text: z.string(),
        validDays: z.literal(GYM_INVITE_VALID_DAYS),
      })
      .strict(),
  })
  .strict();

export const MESSAGE_PURPOSES = [
  'invite',
  'receipt',
  'renewal',
  'exit_followup',
  'marketing',
] as const;
export const MESSAGE_STATUSES = [
  'queued',
  'dispatching',
  'held',
  'sent',
  'delivered',
  'failed',
  'suppressed',
  'cancelled',
] as const;
export const MESSAGE_TEMPLATE_CLASSES = ['utility', 'marketing'] as const;
export const MESSAGE_RECIPIENT_SOURCES = [
  'gym_supplied',
  'member_verified',
  'member_marketing_opt_in',
] as const;
export const messagePurposeSchema = z.enum(MESSAGE_PURPOSES);
export const messageStatusSchema = z.enum(MESSAGE_STATUSES);
export const inviteListItemSchema = z
  .object({
    id: inviteId,
    memberId,
    status: inviteStatusSchema,
    createdAt: timestamp,
    expiresAt: timestamp,
    claimedAt: timestamp.nullable(),
    revokedAt: timestamp.nullable(),
    message: z
      .object({
        status: messageStatusSchema,
        reason: z.string().nullable(),
        sentAt: timestamp.nullable(),
        deliveredAt: timestamp.nullable(),
        failedAt: timestamp.nullable(),
        costPaise: z.number().int().min(0),
      })
      .strict()
      .nullable(),
    phoneMismatch: z.boolean(),
  })
  .strict();
/** One message in the owner's list: status, reason code, times and cost. Never the text, the code or a full number. */
export const messageViewSchema = z
  .object({
    id,
    memberId: id.nullable(),
    purpose: messagePurposeSchema,
    status: messageStatusSchema,
    reason: z.string().nullable(),
    channel: z.enum(['sms', 'whatsapp']),
    provider: z.literal('test'),
    attempts: z.number().int().min(0),
    recipientHint: z.string().nullable(),
    costPaise: z.number().int().min(0),
    createdAt: timestamp,
    sentAt: timestamp.nullable(),
    deliveredAt: timestamp.nullable(),
    failedAt: timestamp.nullable(),
  })
  .strict();
export const gymMessagesSchema = z
  .object({ messages: z.array(messageViewSchema), spendPaise: z.number().int().min(0) })
  .strict();

/** Fields of a register row only staff read (H1, PRD 12.2). A linked member's card never has them. */
export const STAFF_ONLY_MEMBER_FIELDS = ['notes', 'tags', 'external_id'] as const;
/** The member part of `my_gym_card_v1`: the register row without the staff-only fields. Strict, so a new column must be decided on. */
export const myGymCardMemberSchema = z
  .object({
    id: memberId,
    gym_id: gymId,
    number: z.number().int(),
    name: z.string(),
    phone: z.string().nullable(),
    email: z.string().nullable(),
    age_status: z.enum(['adult', 'unknown']),
    joined_on: z.string(),
    notice_version: z.string(),
    linked_user_id: id.nullable(),
    archived: z.boolean(),
    revision: z.number().int(),
    created_at: timestamp,
    updated_at: timestamp,
  })
  .strict();
export const myGymCardPermissionsSchema = z
  .object({
    operationalLinkSince: timestamp.nullable(),
    noticeVersion: z.string().nullable(),
    utilityMessages: z.boolean(),
  })
  .strict();
export const myGymCardSchema = z
  .object({
    member: myGymCardMemberSchema,
    gym: z.object({ id: gymId, name: z.string(), code: z.string(), timezone: z.string() }).strict(),
    permissions: myGymCardPermissionsSchema,
    memberships: z.array(z.record(z.string(), z.unknown())),
    charges: z.array(z.record(z.string(), z.unknown())),
    adjustments: z.array(z.record(z.string(), z.unknown())),
    payments: z.array(z.record(z.string(), z.unknown())),
    receipts: z.array(z.record(z.string(), z.unknown())),
    principal: z.array(z.record(z.string(), z.unknown())),
    allocations: z.array(z.record(z.string(), z.unknown())),
    visits: z.array(z.record(z.string(), z.unknown())),
    // Freezes without the staff-typed reason, decision reason or deciding staff (H1, G18.api attempt 2).
    freezes: z.array(z.record(z.string(), z.unknown())),
    balance: z.record(z.string(), z.unknown()),
  })
  .strict();
export const gymUtilitySetResultSchema = z.object({ gymId, utilityMessages: z.boolean() }).strict();
export const gymUnlinkResultSchema = z.object({ gymId, status: z.literal('unlinked') }).strict();

export type MessageDecision = { allowed: true } | { allowed: false; hint: string };
/**
 * The messaging purpose guard (PRD 14.2), as a pure reference for the SQL function private.message_purpose_guard. Fails closed:
 * an unknown or missing value is refused. Marketing, by purpose or by template class, is refused for a number the gym supplied and,
 * until a member opt-in is recorded, for every number. The fixture packages/domain/fixtures/message-purpose.v1.json drives both.
 */
export function messagePurposeDecision(
  purpose: string | null,
  templateClass: string | null,
  source: string | null,
): MessageDecision {
  const purposeClass =
    purpose === 'marketing'
      ? 'marketing'
      : purpose !== null && ['invite', 'receipt', 'renewal', 'exit_followup'].includes(purpose)
        ? 'utility'
        : null;
  if (
    purposeClass === null ||
    templateClass === null ||
    !(MESSAGE_TEMPLATE_CLASSES as readonly string[]).includes(templateClass) ||
    source === null ||
    !(MESSAGE_RECIPIENT_SOURCES as readonly string[]).includes(source)
  )
    return { allowed: false, hint: 'message_purpose_unknown' };
  const marketing = purposeClass === 'marketing' || templateClass === 'marketing';
  if (marketing && source === 'gym_supplied')
    return { allowed: false, hint: 'marketing_to_gym_number' };
  if (marketing) return { allowed: false, hint: 'marketing_unavailable' };
  return { allowed: true };
}
