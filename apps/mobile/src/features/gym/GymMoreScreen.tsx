import { useState } from 'react';
import { useRouter } from 'expo-router';
import { useMember } from '@/data/MemberProvider';
import { gymOperations, syncGymOutbox } from '@/data/gym-outbox';
import { t } from '@/lib/i18n';
import { AppButton, AppText, Card, Header, Screen } from '@/ui';
import { useGym } from './GymProvider';
import { moreEntries } from './more-entries';
import { RosterCard } from './roster/RosterCard';
import { useRoster } from './roster/use-roster';
import { roleLabelKey } from './roles';
import type { StaffRole } from '@/shell/workspace';

function RosterSection({ gymId, role }: { gymId: string; role: StaffRole }) {
  return <RosterCard roster={useRoster(gymId, role)} />;
}

export function GymMoreScreen() {
  const { gym, role } = useGym();
  const { store } = useMember();
  const router = useRouter();
  const [error, setError] = useState('');
  const pending = gymOperations(store).filter(
    (o) => o.gymId === gym.id && o.status !== 'confirmed',
  );
  // Each entry exists only if the permission matrix gives this role the action behind it.
  const entries = role === 'member' ? [] : moreEntries(role);
  return (
    <Screen>
      <Header title={t('more')} />
      <AppText variant="title">{gym.name}</AppText>
      <AppText tone="muted">{t(roleLabelKey(role))}</AppText>
      {entries.map((entry) => (
        <AppButton
          key={entry.id}
          label={t(entry.labelKey)}
          variant="secondary"
          onPress={() => router.push({ pathname: entry.pathname, params: { gymId: gym.id } })}
        />
      ))}
      {role !== 'member' && <RosterSection gymId={gym.id} role={role} />}
      <AppButton label={t('workspaces')} variant="secondary" onPress={() => router.push('/gyms')} />
      <AppText variant="title">{t('pendingOperations')}</AppText>
      {pending.map((o) => (
        <Card key={o.id}>
          <AppText>
            {o.kind === 'payment.record' ? t('provisionalPayment') : t('pendingSync')}
          </AppText>
          {!!o.error && <AppText tone="error">{t('needsAttention')}</AppText>}
          <AppText variant="caption">{o.id}</AppText>
        </Card>
      ))}
      <AppButton
        label={t('syncNow')}
        onPress={() => {
          void syncGymOutbox(store).catch(() => setError(t('loadFailed')));
        }}
      />
      {!!error && <AppText tone="error">{error}</AppText>}
    </Screen>
  );
}
