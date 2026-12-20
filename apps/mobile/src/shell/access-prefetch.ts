import { loadGymAccess } from './access';
import type { GymAccess } from './deep-link';

/**
 * How long an early read may wait for the shell to take it. The shell mounts a second or two after the sign-in is
 * known, so this is generous; past it the answers are too old to stand in for a fresh look (a revoked role must show).
 */
export const PREFETCH_MAX_AGE_MS = 15_000;

interface Held {
  readonly userId: string;
  readonly at: number;
  readonly gyms: Promise<GymAccess>;
}

let held: Held | null = null;

/**
 * Asks the gym roles as soon as the sign-in is known, instead of when the shell mounts.
 * The navigator waits for the roles (WorkspaceReady), so on a cold start the roles are on Today's critical path; reading
 * them beside the account check and the workspace opening takes that wait off it. The question and answer are the same
 * as the shell's own, and the shell still asks afresh on every later look (return to the app, retry). The accepted consent
 * is not read early: nothing on the way to Today waits for it, and on the shaped uplink of a slow connection every
 * request started together slows the ones that are waited for.
 */
export function prefetchShellAccess(userId: string, now: () => number = Date.now): void {
  if (held && held.userId === userId && now() - held.at <= PREFETCH_MAX_AGE_MS) return;
  try {
    const gyms = loadGymAccess(userId);
    // The shell may never take this (a refused account): a rejection nobody awaits must not surface as unhandled.
    gyms.catch(() => undefined);
    held = { userId, at: now(), gyms };
  } catch {
    held = null;
  }
}

/** The early answers for this member, once: they are used up, and never handed to another member or when old. */
export function takeShellAccess(
  userId: string,
  now: () => number = Date.now,
): Pick<Held, 'gyms'> | null {
  const current = held;
  held = null;
  if (!current || current.userId !== userId || now() - current.at > PREFETCH_MAX_AGE_MS)
    return null;
  return { gyms: current.gyms };
}

export function discardShellAccess(): void {
  held = null;
}
