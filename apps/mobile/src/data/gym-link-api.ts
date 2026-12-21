import { z } from 'zod';
import {
  gymUnlinkResultSchema,
  gymUtilitySetResultSchema,
  inviteClaimResultSchema,
  inviteCodeForm,
  inviteCodeShapeOk,
  inviteLookupResultSchema,
  myGymCardSchema,
} from '@fitlog/domain';
import { requireBackend } from '@/lib/supabase';

// G18.app: the member side of gym linking (PRD 14.1, 16.1). Every answer is parsed against the contract the server was proved to
// give (G18.api, 0.15.0). A member's gym card is turned into a view model of named fields only, so a column nobody decided on is
// never shown (H1: no staff-only note, tag or external ID, and no staff-typed ledger text). The invite code is never logged.

/** The operational enrolment notice the member confirms when joining; recorded with the link. Replaced when counsel approves one. */
export const GYM_JOIN_NOTICE_VERSION = 'development-notice:v1';

export type InviteLookup = z.infer<typeof inviteLookupResultSchema>;
export type InviteClaim = z.infer<typeof inviteClaimResultSchema>;

/** What a failed call means to a member: wait, finish setting up, check the connection, or try again. */
export type LinkFailureKind = 'rate_limited' | 'not_active' | 'offline' | 'general';

/** Keeps the HTTP status, code and hint of a failed answer on what is thrown. */
function failure(response: {
  readonly error: { readonly message: string; readonly code?: string; readonly hint?: string };
  readonly status?: number;
}): Error {
  return Object.assign(new Error(response.error.message), {
    code: response.error.code,
    hint: response.error.hint,
    status: response.status,
  });
}

export function linkFailureKind(error: unknown): LinkFailureKind {
  if (typeof error !== 'object' || error === null) return 'general';
  const { status, code, hint, message } = error as {
    status?: unknown;
    code?: unknown;
    hint?: unknown;
    message?: unknown;
  };
  if (status === 429 || code === 'PT429' || hint === 'claim_rate_limited') return 'rate_limited';
  if (code === '42501' || status === 401 || status === 403) return 'not_active';
  // A dropped line reaches the app with no status, or with status 0 (supabase-js reports a failed fetch that way).
  if (
    (status === undefined || status === 0) &&
    typeof message === 'string' &&
    /network|fetch|timed? ?out|offline/i.test(message)
  )
    return 'offline';
  return 'general';
}

async function call(
  name: 'gym_invite_lookup_v1' | 'gym_invite_claim_v1',
  args: Record<string, string>,
) {
  const { data, error, status } = await requireBackend().rpc(name, args as never);
  if (error) throw failure({ error, status });
  return data;
}

/** The gym an invite code is for, without any member detail (PRD 14.1: nothing about the person before the claim is confirmed). */
export async function lookupInvite(code: string): Promise<InviteLookup> {
  if (!inviteCodeShapeOk(code)) return { status: 'invalid' };
  return inviteLookupResultSchema.parse(
    await call('gym_invite_lookup_v1', { p_token: inviteCodeForm(code) }),
  );
}

/** Links the signed-in account to the register row the code is for. A refusal is a returned value; a failure to ask is thrown. */
export async function claimInvite(code: string): Promise<InviteClaim> {
  if (!inviteCodeShapeOk(code)) return { status: 'rejected', reason: 'invalid' };
  return inviteClaimResultSchema.parse(
    await call('gym_invite_claim_v1', {
      p_token: inviteCodeForm(code),
      p_notice: GYM_JOIN_NOTICE_VERSION,
    }),
  );
}

const text = z.string();
const paise = z.number().int();
const membershipRow = z.object({
  id: z.string(),
  starts_on: text,
  ends_on: text,
  cancelled_on: text.nullable().optional(),
  snapshot: z.object({ name: text.optional() }).optional(),
});
const receiptRow = z.object({
  id: z.string(),
  number: text,
  kind: text,
  issued_at: text,
  snapshot: z.object({ amountPaise: paise.optional() }).optional(),
});
const visitRow = z.object({ id: z.string(), local_date: text, verification: text });
const freezeRow = z.object({
  id: z.string(),
  status: text,
  starts_on: text,
  ends_on: text,
});
const balanceRow = z.object({ due: paise, credit: paise });

export interface CardMembership {
  readonly id: string;
  readonly startsOn: string;
  /** Exclusive: the first day the membership no longer covers. */
  readonly endsOn: string;
  readonly cancelledOn: string | null;
  readonly planName: string | null;
}
export interface CardReceipt {
  readonly id: string;
  readonly number: string;
  readonly kind: string;
  readonly issuedAt: string;
  readonly amountPaise: number | null;
}
export interface CardVisit {
  readonly id: string;
  readonly localDate: string;
  readonly verification: string;
}
export interface CardFreeze {
  readonly id: string;
  readonly status: string;
  readonly startsOn: string;
  readonly endsOn: string;
}

/** A member's own gym card, as the screens read it: no free text a staff member typed, and none of the register's staff-only fields. */
export interface MyGymCard {
  readonly gym: { readonly id: string; readonly name: string; readonly timezone: string };
  readonly memberNumber: number;
  readonly memberName: string;
  readonly permissions: { readonly linkedSince: string | null; readonly utilityMessages: boolean };
  readonly memberships: readonly CardMembership[];
  readonly receipts: readonly CardReceipt[];
  readonly visits: readonly CardVisit[];
  readonly freezes: readonly CardFreeze[];
  readonly balance: { readonly duePaise: number; readonly creditPaise: number };
}

export async function loadMyGymCard(gymId: string): Promise<MyGymCard> {
  const { data, error, status } = await requireBackend().rpc('my_gym_card_v1', { p_gym: gymId });
  if (error) throw failure({ error, status });
  // Strict: a member field nobody decided on (notes, tags, external_id) makes the whole card unreadable rather than shown.
  const card = myGymCardSchema.parse(data);
  if (card.gym.id.toLowerCase() !== gymId.toLowerCase() || card.member.gym_id !== card.gym.id)
    throw new Error('The card is for another gym');
  const balance = balanceRow.parse(card.balance);
  return {
    gym: { id: card.gym.id, name: card.gym.name, timezone: card.gym.timezone },
    memberNumber: card.member.number,
    memberName: card.member.name,
    permissions: {
      linkedSince: card.permissions.operationalLinkSince,
      utilityMessages: card.permissions.utilityMessages,
    },
    memberships: z
      .array(membershipRow)
      .parse(card.memberships)
      .map((m) => ({
        id: m.id,
        startsOn: m.starts_on,
        endsOn: m.ends_on,
        cancelledOn: m.cancelled_on ?? null,
        planName: m.snapshot?.name ?? null,
      })),
    receipts: z
      .array(receiptRow)
      .parse(card.receipts)
      .map((r) => ({
        id: r.id,
        number: r.number,
        kind: r.kind,
        issuedAt: r.issued_at,
        amountPaise: r.snapshot?.amountPaise ?? null,
      })),
    visits: z
      .array(visitRow)
      .parse(card.visits)
      .map((v) => ({
        id: v.id,
        localDate: v.local_date,
        verification: v.verification,
      })),
    freezes: z
      .array(freezeRow)
      .parse(card.freezes)
      .map((f) => ({
        id: f.id,
        status: f.status,
        startsOn: f.starts_on,
        endsOn: f.ends_on,
      })),
    balance: { duePaise: balance.due, creditPaise: balance.credit },
  };
}

/** Turns the gym's receipts, renewal reminders and other utility messages on or off for this member. Returns what the server now holds. */
export async function setUtilityMessages(gymId: string, enabled: boolean): Promise<boolean> {
  const { data, error, status } = await requireBackend().rpc('gym_utility_set_v1', {
    p_gym: gymId,
    p_enabled: enabled,
  });
  if (error) throw failure({ error, status });
  return gymUtilitySetResultSchema.parse(data).utilityMessages;
}

/** Leaves the gym: the link ends, the gym keeps its own records, and the member's personal data is untouched. */
export async function unlinkGym(gymId: string): Promise<void> {
  const { data, error, status } = await requireBackend().rpc('gym_unlink_v1', { p_gym: gymId });
  if (error) throw failure({ error, status });
  gymUnlinkResultSchema.parse(data);
}
