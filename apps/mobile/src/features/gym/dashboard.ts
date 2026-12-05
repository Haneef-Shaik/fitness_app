import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import * as Crypto from 'expo-crypto';
import { z } from 'zod';
import { gymDashboardSchema } from '@fitlog/domain';
import { requireBackend } from '@/lib/supabase';
import { useGym } from './GymProvider';

const paymentSchema = z.object({
  id: z.uuid(),
  member_id: z.uuid(),
  name: z.string(),
  amount_paise: z.number().int().safe(),
  method: z.string(),
  received_at: z.string(),
});
export type RecentPayment = z.infer<typeof paymentSchema>;

export interface Dashboard {
  readonly date: string;
  readonly visitsToday: number;
  readonly activeMembers: number;
  /** Money fields are present only in the owner's and manager's response (PRD 12.1); front desk gets none. */
  readonly money: {
    readonly totalDue: number;
    readonly collections: number;
    readonly recentPayments: readonly RecentPayment[];
  } | null;
}

const paise = z.number().int().safe();

/** Parses gym_dashboard_v1 with the contract's own schema. Money is read only when the server sent all of it. */
export function parseDashboard(raw: unknown, requireMoney = false): Dashboard {
  const base = gymDashboardSchema.parse(raw);
  const totalDue = paise.safeParse(base.totalDue);
  const collections = paise.safeParse(base.collections);
  const payments = z.array(paymentSchema).safeParse(base.recentPayments);
  // A role that may read the report and gets none (or a broken one) is an error, not a quiet blank.
  if (requireMoney && !(totalDue.success && collections.success)) {
    throw new Error('gym_dashboard_v1 sent no usable money fields');
  }
  return {
    date: base.date,
    visitsToday: base.visitsToday,
    activeMembers: base.activeMembers,
    money:
      totalDue.success && collections.success
        ? {
            totalDue: totalDue.data,
            collections: collections.data,
            recentPayments: payments.success ? payments.data : [],
          }
        : null,
  };
}

export interface DashboardState {
  readonly data: Dashboard | null;
  readonly failure: { readonly error: unknown; readonly referenceId: string } | null;
  readonly reload: () => void;
}

export function useDashboard(enabled = true, requireMoney = false): DashboardState {
  const { gym } = useGym();
  const [data, setData] = useState<Dashboard | null>(null);
  const [failure, setFailure] = useState<DashboardState['failure']>(null);
  const [attempt, setAttempt] = useState(0);
  useFocusEffect(
    useCallback(() => {
      if (!enabled) return undefined;
      let active = true;
      void Promise.resolve(requireBackend().rpc('gym_dashboard_v1', { p_gym: gym.id })).then(
        ({ data: raw, error }) => {
          if (!active) return;
          try {
            if (error) throw error;
            setData(parseDashboard(raw, requireMoney));
            setFailure(null);
          } catch (caught) {
            setFailure({ error: caught, referenceId: Crypto.randomUUID() });
          }
        },
      );
      return () => {
        active = false;
      };
      // `attempt` is the retry: a press runs the load again.
      // eslint-disable-next-line react-hooks/exhaustive-deps -- `attempt` is the retry trigger, not a value the effect reads
    }, [gym.id, attempt, enabled, requireMoney]),
  );
  const reload = useCallback(() => {
    setFailure(null);
    setAttempt((n) => n + 1);
  }, []);
  return { data, failure, reload };
}
