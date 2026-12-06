import type { Operation } from '@fitlog/domain';
import type { MemberTransport } from './member-store';
import type { MemberData } from './types';

export interface OwnerBoundDeps {
  /** The user id of the session the backend client would use right now, or null when signed out. */
  userId(): Promise<string | null>;
  load(): Promise<MemberData>;
  send(operation: Operation): Promise<unknown>;
}

/** The queue pauses on this and keeps every operation exactly as it was (the domain classifies the code as `auth`). */
export class AccountChangedError extends Error {
  readonly code = 'ACCOUNT_CHANGED';
  constructor() {
    super('The signed-in account changed');
  }
}

/**
 * A transport that only ever acts for `ownerId` (PRD 20.2: an account switch cannot send another user's queue).
 * - Nothing leaves the device unless the signed-in user is the owner, and the operation names that owner.
 * - A server refusal (42501) is checked against the session again: if the user changed while the request was in
 *   flight it was not the operation's fault and must not be recorded against it.
 * - Data is never loaded into this account's cache from another account's session.
 * The server is the second line: apply_operation_v1 refuses an operation whose owner is not the caller.
 */
export function ownerBoundTransport(ownerId: string, deps: OwnerBoundDeps): MemberTransport {
  const assertOwner = async () => {
    if ((await deps.userId()) !== ownerId) throw new AccountChangedError();
  };
  return {
    assertOwner,
    async load() {
      await assertOwner();
      const data = await deps.load();
      await assertOwner();
      return data;
    },
    async send(operation) {
      if (operation.ownerId !== ownerId)
        // Not retried and not a sign-in problem: it goes to review with the other refused commands.
        throw Object.assign(new Error('Account cache mismatch'), { code: '42501' });
      await assertOwner();
      try {
        return await deps.send(operation);
      } catch (error) {
        if ((error as { code?: string }).code === '42501') await assertOwner();
        throw error;
      }
    },
  };
}
