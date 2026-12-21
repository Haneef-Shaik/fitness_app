import type { EligibilityReason } from '@fitlog/domain';
import type { CopyKey } from '@/lib/i18n';

// G19.app: the words a visit may truthfully carry. A self check-in rests on a phone's own word about where it was and on a poster
// that is the same text for everyone (PRD 15.1: low assurance by design), so it is never called plain "verified"; a word the app does
// not know is Needs attention, never a verified state.

export type Standing = 'pending' | 'staff' | 'self' | 'unverified' | 'attention';

export const STANDING_KEYS = [
  'visitStandingPending',
  'visitStandingStaff',
  'visitStandingSelf',
  'visitStandingUnverified',
  'visitStandingAttention',
] as const satisfies readonly CopyKey[];

const KEY_OF: Readonly<Record<Standing, (typeof STANDING_KEYS)[number]>> = {
  pending: 'visitStandingPending',
  staff: 'visitStandingStaff',
  self: 'visitStandingSelf',
  unverified: 'visitStandingUnverified',
  attention: 'visitStandingAttention',
};
export const standingKey = (standing: Standing) => KEY_OF[standing];

export function standingOfVerification(verification: string): Standing {
  switch (verification) {
    case 'staff_verified':
      return 'staff';
    case 'self_verified':
      return 'self';
    case 'unverified':
      return 'unverified';
    default:
      return 'attention';
  }
}

/** What a check-in kept on this phone is, until and after the server answers. */
export function standingOfEntry(entry: {
  readonly status: 'pending' | 'synced' | 'needs_attention';
  readonly result: { readonly verification: string } | null;
}): Standing {
  if (entry.status === 'pending') return 'pending';
  if (entry.status === 'needs_attention' || entry.result === null) return 'attention';
  return standingOfVerification(entry.result.verification);
}

const REASON_KEYS = {
  not_adult: 'visitReasonNotAdult',
  not_linked: 'visitReasonNotLinked',
  archived: 'visitReasonArchived',
  no_active_membership: 'visitReasonNoMembership',
  frozen: 'visitReasonFrozen',
  unverified: 'visitReasonUnverified',
  time_review: 'visitReasonTimeReview',
  rejected: 'visitReasonRejected',
} as const satisfies Record<EligibilityReason, CopyKey>;
export const reasonKey = (reason: EligibilityReason): (typeof REASON_KEYS)[EligibilityReason] =>
  REASON_KEYS[reason];
