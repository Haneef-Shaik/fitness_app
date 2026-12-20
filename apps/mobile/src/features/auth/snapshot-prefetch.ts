import type { Session } from '@supabase/supabase-js';
import { createEarlyRead, freshAfterFailure } from '@/data/early-read';
import { loadAccountSnapshot, type AccountSnapshot } from './onboarding-api';

/** The part of a session the account check needs: who, and whether the sign-in is verified. */
export interface AccountIdentity {
  readonly userId: string;
  readonly emailVerified: boolean;
}

/** The account check's input from a session: an email or a phone confirmation counts as verified (the gate and the early read agree). */
export function identityOf(session: Session): AccountIdentity {
  const { user } = session;
  return {
    userId: user.id,
    emailVerified: Boolean(user.email_confirmed_at ?? user.phone_confirmed_at),
  };
}

/**
 * The account check (status and setup step), asked as soon as the sign-in is known (QA-3.cold). The gate that decides where the
 * account belongs mounts after the fonts and the saved settings have loaded; asked beside them, its wait for the server is shared
 * with that. The read is the gate's own (`loadAccountSnapshot`), handed over once, for the same account and verification, and not
 * when old (`early-read.ts`). It decides nothing here: the gate still waits for it, still within its ten seconds from the moment
 * it mounts (`deadline.ts`), and still refuses on a refusal.
 */
const early = createEarlyRead<AccountSnapshot>();
const keyOf = ({ userId, emailVerified }: AccountIdentity) => `${userId}:${emailVerified}`;

export function prefetchAccountSnapshot(identity: AccountIdentity): void {
  early.begin(keyOf(identity), () => loadAccountSnapshot(identity));
}

/** The early read for this account if there is one, otherwise a fresh read. */
export function loadAccountSnapshotEarly(identity: AccountIdentity): Promise<AccountSnapshot> {
  const taken = early.take(keyOf(identity));
  return taken
    ? freshAfterFailure(taken, () => loadAccountSnapshot(identity))
    : loadAccountSnapshot(identity);
}

export function discardAccountSnapshot(): void {
  early.discard();
}
