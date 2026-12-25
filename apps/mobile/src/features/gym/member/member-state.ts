import type { GymAccount } from '@/data/gym-api';
import { membershipStanding, type Standing } from '../card-standing';

/** The parts of an account that say what a member holds: a test names only these. */
interface Holdings {
  readonly memberships: readonly Pick<
    GymAccount['memberships'][number],
    'id' | 'starts_on' | 'ends_on' | 'cancelled_on' | 'snapshot'
  >[];
  readonly freezes: readonly Pick<
    GymAccount['freezes'][number],
    'status' | 'starts_on' | 'ends_on'
  >[];
}

/** `until` is the day the member is back: that day is not paused. */
export type MembershipNow = Standing | { readonly kind: 'paused'; readonly until: string };

/** The plan's name as it was sold, kept with the membership. */
export function soldPlanName(snapshot: unknown): string | null {
  const name = (snapshot as { name?: unknown } | null)?.name;
  return typeof name === 'string' && name.trim() !== '' ? name : null;
}

/** What a member holds today. An approved pause that covers today says more than the dates under it. */
export function membershipNow(account: Holdings, today: string): MembershipNow {
  const standing = membershipStanding(
    account.memberships.map((m) => ({
      id: m.id,
      startsOn: m.starts_on,
      endsOn: m.ends_on,
      cancelledOn: m.cancelled_on,
      planName: soldPlanName(m.snapshot),
    })),
    today,
  );
  const pause = account.freezes.find(
    (f) => f.status === 'approved' && f.starts_on <= today && today < f.ends_on,
  );
  return standing.kind === 'active' && pause ? { kind: 'paused', until: pause.ends_on } : standing;
}

export type MainAction = 'restore' | 'start' | 'renew' | 'request' | 'payment' | 'visit';

/**
 * The one action a member page leads with. A missing membership comes first, because dues and visits hang on it; then money owed;
 * and with neither, the visit, which is what most openings of this page are for. The other two stay beside it.
 */
export function mainAction(facts: {
  readonly archived: boolean;
  readonly membership: MembershipNow['kind'];
  /** A term that was not cancelled exists, so a new one continues it. */
  readonly hasEarlierTerm: boolean;
  readonly due: number;
  readonly requestWaiting: boolean;
  readonly canIssue: boolean;
  readonly canRequest: boolean;
}): MainAction {
  if (facts.archived) return 'restore';
  const missing = ['none', 'cancelled', 'ended'].includes(facts.membership);
  if (missing && facts.canIssue) return facts.hasEarlierTerm ? 'renew' : 'start';
  if (missing && facts.canRequest && !facts.requestWaiting) return 'request';
  return facts.due > 0 ? 'payment' : 'visit';
}

/** Whether the gym already holds a real visit on a day. An unverified one can still be marked by staff. */
export function visitedOn(
  visits: readonly { readonly verification: string; readonly local_date: string }[],
  day: string,
): boolean {
  return visits.some(
    (v) =>
      v.local_date === day &&
      (v.verification === 'staff_verified' || v.verification === 'self_verified'),
  );
}
