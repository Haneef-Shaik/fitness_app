import type { Href } from 'expo-router';
import type { GymAccess, Source } from './deep-link';
import { parseStaffRole } from './workspace';

const GYM_ENTRY =
  /^\/gym\/([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})\/?$/i;

/**
 * Where the bare path `/gym/<id>` leads. On a cold start the router first reports the gym route with only its
 * id (no screen below it yet), and that path is no screen: read as a missing route it would send the member to
 * personal Today and drop the link (MS-2 finding 1, seen on the emulator). It is the entry to that workspace:
 * staff open its Today, a linked member their card. Null for any other path, for roles still loading or
 * unreadable (the resolver then waits or denies), and for a gym the account holds neither role nor link in
 * (the resolver then denies it like a missing route). The target is a normal route, so it is gated as one.
 */
export function gymEntryTarget(pathname: string, gyms: Source<GymAccess>): Href | null {
  const match = GYM_ENTRY.exec(pathname);
  if (!match || gyms.status !== 'ready') return null;
  const gymId = (match[1] ?? '').toLowerCase();
  if (parseStaffRole(gyms.value.roles.get(gymId)) !== null) return `/gym/${gymId}/today`;
  return gyms.value.linked.has(gymId) ? `/gym/${gymId}/card` : null;
}
