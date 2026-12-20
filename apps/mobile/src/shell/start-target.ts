import type { Href } from 'expo-router';
import type { GymAccess, Source } from './deep-link';
import { parseStaffRole } from './workspace';

/**
 * Where a normal start (no link) opens.
 *
 * Gym staff that skipped the member setup (D19) start in a gym workspace: the one gym they staff, or the switcher when
 * there are several. An invited member who skipped it (G18.app) starts on the card of the one gym they are linked to, or on
 * the switcher when linked to several; a gym they staff comes first. Everyone else starts on personal Today, as before. `wait` while the roles load: the start must not
 * guess. Roles that cannot be read, or no staff role left (revoked), fall back to personal Today, which needs identity only.
 */
export function startTarget(staffStart: boolean, gyms: Source<GymAccess>): Href | 'wait' {
  if (!staffStart) return '/today';
  if (gyms.status === 'loading') return 'wait';
  if (gyms.status === 'unavailable') return '/today';
  const staffGyms = [...gyms.value.roles]
    .filter(([, role]) => parseStaffRole(role) !== null)
    .map(([gymId]) => gymId.toLowerCase())
    .sort();
  const [only, second] = staffGyms;
  if (only !== undefined) return second === undefined ? `/gym/${only}/today` : '/gyms';
  const linkedGyms = [...gyms.value.linked.keys()].map((gymId) => gymId.toLowerCase()).sort();
  const [card, another] = linkedGyms;
  if (card === undefined) return '/today';
  return another === undefined ? `/gym/${card}/card` : '/gyms';
}
