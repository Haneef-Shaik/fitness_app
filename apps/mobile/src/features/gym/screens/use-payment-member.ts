import { useCallback, useEffect, useState } from 'react';
import { loadGymAccount, type GymAccount } from '@/data/gym-api';
import { useMember } from '@/data/MemberProvider';
import { gymAccountBalance } from '../hooks';
import { loadRoster } from '../roster/roster-store';
import { isConnectionProblem } from './command-error';

export interface PaymentMember {
  readonly name: string;
  readonly number: number;
  readonly revision: number;
}
export interface PaymentBalance {
  readonly due: number;
  readonly credit: number;
}

export type PaymentMemberState =
  | { readonly status: 'loading' }
  /** Read from the server just now: the proof of the role. */
  | { readonly status: 'server'; readonly member: PaymentMember; readonly balance: PaymentBalance }
  /** Read from the downloaded roster because there is no connection; allowed while it is at most 24 hours old. */
  | { readonly status: 'roster'; readonly member: PaymentMember; readonly balance: PaymentBalance }
  /** No connection and the roster is too old to start a payment from. */
  | { readonly status: 'stopped' }
  | { readonly status: 'failed'; readonly error: unknown; readonly retry: () => void };

const balanceOf = (account: GymAccount): PaymentBalance => {
  const b = gymAccountBalance(account);
  return { due: b.due, credit: b.credit };
};

/** The member a payment is for: from the server when connected, from the roster when not, and never from a stale roster. */
export function usePaymentMember(gymId: string, memberId: string): PaymentMemberState {
  const { store, profile } = useMember();
  const [state, setState] = useState<PaymentMemberState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => {
    setState({ status: 'loading' });
    setAttempt((n) => n + 1);
  }, []);

  useEffect(() => {
    let active = true;
    const set = (next: PaymentMemberState) => {
      if (active) setState(next);
    };
    loadGymAccount(gymId, memberId).then(
      (account) =>
        set({
          status: 'server',
          member: {
            name: account.member.name,
            number: account.member.number,
            revision: account.member.revision,
          },
          balance: balanceOf(account),
        }),
      (error: unknown) => {
        if (!isConnectionProblem(error)) return set({ status: 'failed', error, retry });
        const { roster, freshness } = loadRoster(store, { userId: profile.id, gymId }, Date.now());
        const entry = roster?.rows.find((r) => r.id === memberId);
        if (!roster || !entry) return set({ status: 'failed', error, retry });
        if (freshness !== 'fresh') return set({ status: 'stopped' });
        return set({
          status: 'roster',
          member: { name: entry.name, number: entry.number, revision: entry.revision },
          balance: { due: entry.dueAmountPaise, credit: entry.creditAmountPaise },
        });
      },
    );
    return () => {
      active = false;
    };
  }, [gymId, memberId, attempt, store, profile.id, retry]);

  return state;
}
