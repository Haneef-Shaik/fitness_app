import { addDays } from '@fitlog/domain';
import type { CardMembership } from '@/data/gym-link-api';

export type Standing =
  | { readonly kind: 'none' }
  | { readonly kind: 'cancelled' }
  | { readonly kind: 'active'; readonly validThrough: string; readonly planName: string | null }
  | { readonly kind: 'upcoming'; readonly startsOn: string; readonly planName: string | null }
  | { readonly kind: 'ended'; readonly validThrough: string; readonly planName: string | null };

/**
 * Where a member stands today (N-01), from their own memberships and the gym's local date. `endsOn` is the first day not covered,
 * so a membership is valid through the day before it. A cancelled membership is never active. An active one wins, then the
 * next one to start, then the one that ended last.
 */
export function membershipStanding(
  memberships: readonly CardMembership[],
  today: string,
): Standing {
  if (memberships.length === 0) return { kind: 'none' };
  const live = memberships.filter((m) => m.cancelledOn === null);
  if (live.length === 0) return { kind: 'cancelled' };
  const through = (m: CardMembership) => addDays(m.endsOn, -1);
  const active = live.find((m) => m.startsOn <= today && today < m.endsOn);
  if (active) return { kind: 'active', validThrough: through(active), planName: active.planName };
  const upcoming = live
    .filter((m) => m.startsOn > today)
    .sort((a, b) => a.startsOn.localeCompare(b.startsOn))[0];
  if (upcoming)
    return { kind: 'upcoming', startsOn: upcoming.startsOn, planName: upcoming.planName };
  const ended = [...live].sort((a, b) => b.endsOn.localeCompare(a.endsOn))[0];
  return ended
    ? { kind: 'ended', validThrough: through(ended), planName: ended.planName }
    : { kind: 'none' };
}
