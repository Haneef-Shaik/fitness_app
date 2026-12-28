import type { EligibilityReason } from '@fitlog/domain';
import type { CopyKey } from '@/lib/i18n';

// G19.app: the words a visit may truthfully carry. A phone check-in rests on a phone's own word about where it was and on a poster
// that is the same text for everyone (PRD 15.1: low assurance by design), so nothing here says "verified"; a word the app does not
// know is not confirmed.

export type Standing =
  | 'pending'
  | 'staff'
  | 'self'
  | 'unverified'
  | 'timeUnclear'
  | 'toCheck'
  | 'timeAccepted'
  | 'refused'
  | 'unknown';

const KEY_OF = {
  pending: 'visitStandingPending',
  staff: 'visitStandingStaff',
  self: 'visitStandingSelf',
  unverified: 'visitStandingUnverified',
  timeUnclear: 'visitStandingTimeUnclear',
  toCheck: 'visitStandingToCheck',
  timeAccepted: 'visitStandingTimeAccepted',
  refused: 'visitStandingRefused',
  unknown: 'visitStandingUnknown',
} as const satisfies Record<Standing, CopyKey>;
export const STANDING_KEYS = Object.values(KEY_OF);
export const standingKey = (standing: Standing) => KEY_OF[standing];

/** What the gym itself recorded is the usual case, so a list says nothing about it and names the others. */
export const usualStanding = (standing: Standing) => standing === 'staff';

/** The member's card and page are not told whether the gym has looked at the time, so they say only that it was unclear. */
export function standingOfVerification(verification: string): Standing {
  switch (verification) {
    case 'staff_verified':
      return 'staff';
    case 'self_verified':
      return 'self';
    case 'unverified':
      return 'unverified';
    case 'needs_review':
      return 'timeUnclear';
    default:
      return 'unknown';
  }
}

/** A review never changes the stored verification, so staff lists read the decision beside it. */
export function standingOfVisit(visit: {
  readonly verification: string;
  readonly review: 'accepted' | 'rejected' | null;
}): Standing {
  if (visit.review === 'rejected') return 'refused';
  if (visit.verification !== 'needs_review') return standingOfVerification(visit.verification);
  return visit.review === 'accepted' ? 'timeAccepted' : 'toCheck';
}

/** What a check-in kept on this phone is, until and after the server answers. */
export function standingOfEntry(entry: {
  readonly status: 'pending' | 'synced' | 'needs_attention';
  readonly result: { readonly verification: string } | null;
}): Standing {
  if (entry.status === 'pending') return 'pending';
  if (entry.status === 'needs_attention') return 'refused';
  return entry.result === null ? 'unknown' : standingOfVerification(entry.result.verification);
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
