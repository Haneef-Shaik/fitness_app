import { createContext } from 'react';
import type { MemberSessionDeps } from './member-session';
import { unreachableError } from './renewal';

// G19.cold: a workspace opened from this phone before the server answered. Reads of the phone's own data go on; nothing queued
// leaves until the server has admitted the account, so an account it takes back never has its unsent work refused and marked.

export interface Admission {
  /** Resolves once the server has admitted the account; fails as "no network" while it has given no such answer. */
  settled(): Promise<void>;
  admit(): void;
  /** No answer, or not an admission: everyone waiting fails now, so a store that is closing is not held. */
  giveUp(): void;
}

export function createAdmission(): Admission {
  let state: 'asking' | 'admitted' | 'given-up' = 'asking';
  let waiting: { resolve(): void; reject(error: unknown): void }[] = [];
  const release = (next: 'admitted' | 'given-up') => {
    state = next;
    const released = waiting;
    waiting = [];
    released.forEach((one) =>
      next === 'admitted' ? one.resolve() : one.reject(unreachableError()),
    );
  };
  return {
    settled() {
      if (state === 'admitted') return Promise.resolve();
      if (state === 'given-up') return Promise.reject(unreachableError());
      return new Promise<void>((resolve, reject) => {
        waiting = [...waiting, { resolve, reject }];
      });
    },
    admit: () => release('admitted'),
    giveUp() {
      if (state !== 'admitted') release('given-up');
    },
  };
}

/** Null when the app waited for the server before it opened: nothing is held. */
export const AdmissionContext = createContext<Admission | null>(null);

/** Every send and load asks who is signed in first (`ownerBoundTransport`), so holding that one answer holds them all. */
export function holdSessionDeps(deps: MemberSessionDeps, admission: Admission): MemberSessionDeps {
  return {
    ...deps,
    currentUserId: async () => {
      await admission.settled();
      return deps.currentUserId();
    },
  };
}
