import { useCallback, useState } from 'react';
import { useFocusEffect, useRouter } from 'expo-router';
import { Pressable } from 'react-native';
import * as Crypto from 'expo-crypto';
import { requireBackend } from '@/lib/supabase';
import { formatDateTime, formatNumber, t } from '@/lib/i18n';
import { ErrorState } from '@/states/ErrorState';
import { AppButton, AppText, Card, Header, Screen, StatePanel } from '@/ui';
import { useGym } from './GymProvider';

const PAGE = 50;
interface Visit {
  id: string;
  member_id: string;
  occurred_at: string;
  verification: string;
  gym_members: { name: string; number: number };
}

export function GymVisitsScreen() {
  const { gym, can } = useGym();
  const router = useRouter();
  const [page, setPage] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [visits, setVisits] = useState<Visit[] | null>(null);
  const [failure, setFailure] = useState<{ error: unknown; referenceId: string } | null>(null);
  useFocusEffect(
    useCallback(() => {
      let active = true;
      void Promise.resolve(
        requireBackend()
          .from('gym_visits')
          .select('id,member_id,occurred_at,verification,gym_members(name,number)')
          .eq('gym_id', gym.id)
          .order('occurred_at', { ascending: false })
          .order('id')
          .range(page * PAGE, page * PAGE + PAGE - 1),
      ).then(({ data, error }) => {
        if (!active) return;
        if (error) setFailure({ error, referenceId: Crypto.randomUUID() });
        else {
          setVisits(data as unknown as Visit[]);
          setFailure(null);
        }
      });
      return () => {
        active = false;
      };
      // `attempt` is the retry: a press runs the load again.
      // eslint-disable-next-line react-hooks/exhaustive-deps -- `attempt` is the retry trigger, not a value the effect reads
    }, [gym.id, page, attempt]),
  );
  const open = (memberId: string) =>
    router.push({ pathname: '/gym/[gymId]/member', params: { gymId: gym.id, memberId } });
  return (
    <Screen>
      <Header title={t('visits')} />
      <AppText tone="muted">{t('staffVerified')}</AppText>
      {failure ? (
        <ErrorState
          referenceId={failure.referenceId}
          error={failure.error}
          onRetry={() => {
            setFailure(null);
            setAttempt((n) => n + 1);
          }}
        />
      ) : visits === null ? (
        <StatePanel kind="loading" title={t('loadingData')} />
      ) : visits.length === 0 ? (
        <StatePanel kind="empty" title={t('noVisitsYet')} />
      ) : (
        visits.map((v) => (
          <Pressable accessibilityRole="button" key={v.id} onPress={() => open(v.member_id)}>
            <Card>
              <AppText variant="title">
                {v.gym_members.name} · #{formatNumber(v.gym_members.number)}
              </AppText>
              <AppText>
                {formatDateTime(v.occurred_at, gym.timezone)} ·{' '}
                {v.verification === 'staff_verified' ? t('staffVerified') : t('needsAttention')}
              </AppText>
            </Card>
          </Pressable>
        ))
      )}
      {can('visit.mark') && (
        <AppButton
          label={t('markVisit')}
          onPress={() =>
            router.push({ pathname: '/gym/[gymId]/members', params: { gymId: gym.id } })
          }
        />
      )}
      <AppButton
        label={t('previousPage')}
        variant="secondary"
        disabled={page === 0}
        onPress={() => setPage((n) => n - 1)}
      />
      <AppButton
        label={t('next')}
        variant="secondary"
        disabled={(visits?.length ?? 0) < PAGE}
        onPress={() => setPage((n) => n + 1)}
      />
    </Screen>
  );
}
