import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import * as Crypto from 'expo-crypto';
import { accountBalance } from '@fitlog/domain';
import { loadGymAccount, type GymAccount } from '@/data/gym-api';
import { useGym } from './GymProvider';
import { formatMoney, t } from '@/lib/i18n';

export interface AccountFailure {
  readonly error: unknown;
  readonly referenceId: string;
}

export function useGymAccount(memberId: string) {
  const { gym } = useGym();
  const [read, setRead] = useState<{ account: GymAccount; at: number } | null>(null);
  const [error, setError] = useState('');
  const [failure, setFailure] = useState<AccountFailure | null>(null);
  const [attempt, setAttempt] = useState(0);
  const refresh = useCallback(async () => {
    const next = await loadGymAccount(gym.id, memberId);
    setRead({ account: next, at: Date.now() });
    setError('');
    setFailure(null);
    return next;
  }, [gym.id, memberId]);
  useFocusEffect(
    useCallback(() => {
      let active = true;
      void loadGymAccount(gym.id, memberId)
        .then((next) => {
          if (active) {
            setRead({ account: next, at: Date.now() });
            setError('');
            setFailure(null);
          }
        })
        .catch((caught: unknown) => {
          if (!active) return;
          setError(t('ownErrGeneral'));
          setFailure({ error: caught, referenceId: Crypto.randomUUID() });
        });
      return () => {
        active = false;
      };
      // `attempt` is the retry: a press runs the load again.
      // eslint-disable-next-line react-hooks/exhaustive-deps -- `attempt` is the retry trigger, not a value the effect reads
    }, [gym.id, memberId, attempt]),
  );
  /** Try again after a load that failed: back to loading, then the answer. */
  const reload = useCallback(() => {
    setFailure(null);
    setAttempt((n) => n + 1);
  }, []);
  return {
    account: read?.account ?? null,
    /** When the account on show was read, for a job that may not be done from an old one. */
    readAt: read?.at ?? null,
    error,
    setError,
    refresh,
    failure,
    reload,
  };
}
export function gymAccountBalance(account: GymAccount) {
  return accountBalance(
    account.charges.map((c) => ({
      id: c.id,
      amount:
        c.amount_paise +
        account.adjustments
          .filter((a) => a.charge_id === c.id)
          .reduce((n, a) => n + a.delta_paise, 0),
      dueDate: c.due_on,
    })),
    account.payments.map((p) => ({ id: p.id, amount: p.amount_paise })),
    account.allocations.map((a) => ({
      chargeId: a.charge_id,
      paymentId: a.payment_id,
      delta: a.delta_paise,
    })),
    account.principal.map((p) => ({
      paymentId: p.payment_id,
      start: p.start_paise,
      amount: p.amount_paise,
      type: p.event_type as 'refund' | 'reversal',
    })),
  );
}
/** Money for a screen, in the current language's digits and grouping; whole rupees drop the '.00'. */
export function inr(paise: number) {
  return formatMoney(paise, { wholeUnits: true });
}
