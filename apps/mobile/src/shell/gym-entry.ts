import type { Href } from 'expo-router';
import { UUID, type GymAccess, type Source } from './deep-link';
import { parseStaffRole } from './workspace';

const GYM_ENTRY = /^\/gym\/([^/]+)\/?$/;

function entryGymId(pathname: string): string | null {
  const id = GYM_ENTRY.exec(pathname)?.[1];
  return id !== undefined && UUID.test(id) ? id.toLowerCase() : null;
}

/**
 * Where the bare path `/gym/<id>` leads. On a cold start the router first reports the gym route with only its
 * id (no screen below it yet), and that path is no screen: read as a missing route it would send the member to
 * personal Today and drop the link (MS-2 finding 1, seen on the emulator). It is the entry to that workspace:
 * staff open its Today, a linked member their card. Null for any other path, for roles still loading or
 * unreadable (see `isGymEntryPath`: the gate waits on loading roles and the resolver denies unreadable ones), and for a gym the account holds neither role nor link in
 * (the resolver then denies it like a missing route). The target is a normal route, so it is gated as one.
 */
export function gymEntryTarget(pathname: string, gyms: Source<GymAccess>): Href | null {
  const gymId = entryGymId(pathname);
  if (gymId === null || gyms.status !== 'ready') return null;
  if (parseStaffRole(gyms.value.roles.get(gymId)) !== null) return `/gym/${gymId}/today`;
  return gyms.value.linked.has(gymId) ? `/gym/${gymId}/card` : null;
}

/** Whether the path is the bare gym path, so the gate can wait for the roles instead of treating it as missing. */
export function isGymEntryPath(pathname: string): boolean {
  return entryGymId(pathname) !== null;
}
