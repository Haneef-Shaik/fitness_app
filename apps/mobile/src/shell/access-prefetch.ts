import { loadAcceptedConsent, loadGymAccess } from './access';
import type { GymAccess } from './deep-link';
import type { ConsentPurpose } from './routes';

/**
 * How long an early read may wait for the shell to take it. The shell mounts a second or two after the sign-in is
 * known, so this is generous; past it the answers are too old to stand in for a fresh look (a revoked role must show).
 */
export const PREFETCH_MAX_AGE_MS = 15_000;

interface Held {
  readonly userId: string;
  readonly at: number;
  readonly gyms: Promise<GymAccess>;
  readonly consent: Promise<ReadonlySet<ConsentPurpose>>;
}

let held: Held | null = null;

/**
 * Asks the gym roles and the accepted consent as soon as the sign-in is known, instead of when the shell mounts.
 * The navigator waits for the roles (WorkspaceReady), so on a cold start the roles are on Today's critical path; reading
 * them beside the account check and the workspace opening takes that wait off it. The questions and answers are the same
 * as the shell's own, and the shell still asks afresh on every later look (return to the app, retry).
 */
export function prefetchShellAccess(userId: string, now: () => number = Date.now): void {
  if (held && held.userId === userId && now() - held.at <= PREFETCH_MAX_AGE_MS) return;
  try {
    const gyms = loadGymAccess(userId);
    const consent = loadAcceptedConsent();
    // The shell may never take these (a refused account): a rejection nobody awaits must not surface as unhandled.
    gyms.catch(() => undefined);
    consent.catch(() => undefined);
    held = { userId, at: now(), gyms, consent };
  } catch {
    held = null;
  }
}

/** The early answers for this member, once: they are used up, and never handed to another member or when old. */
export function takeShellAccess(
  userId: string,
  now: () => number = Date.now,
): Pick<Held, 'gyms' | 'consent'> | null {
  const current = held;
  held = null;
  if (!current || current.userId !== userId || now() - current.at > PREFETCH_MAX_AGE_MS)
    return null;
  return { gyms: current.gyms, consent: current.consent };
}

export function discardShellAccess(): void {
  held = null;
}
