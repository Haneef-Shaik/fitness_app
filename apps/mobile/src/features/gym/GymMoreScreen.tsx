import { useState } from 'react';
import { useRouter } from 'expo-router';
import { useMember } from '@/data/MemberProvider';
import { gymOperations, syncGymOutbox } from '@/data/gym-outbox';
import { t, tf } from '@/lib/i18n';
import { AppButton, AppText, Card, Header, Screen } from '@/ui';
import { useGym } from './GymProvider';
import { moreEntries } from './more-entries';
import { roleLabelKey } from './roles';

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
      <AppText tone="muted">
        {tf('roleAndZone', { role: t(roleLabelKey(role)), zone: gym.timezone })}
      </AppText>
      {entries.map((entry) => (
        <AppButton
          key={entry.id}
          label={t(entry.labelKey)}
          variant="secondary"
          onPress={() => router.push({ pathname: entry.pathname, params: { gymId: gym.id } })}
        />
      ))}
      <AppButton
        label={t('workspaces')}
        variant="secondary"
        onPress={() => router.push('/gyms')}
      />
      <AppText variant="title">{t('pendingOperations')}</AppText>
      {pending.map((o) => (
        <Card key={o.id}>
          <AppText>{o.kind === 'payment.record' ? t('provisionalPayment') : t('pendingSync')}</AppText>
          <AppText tone="error">{o.error}</AppText>
          <AppText variant="caption">{o.id}</AppText>
        </Card>
      ))}
      <AppButton
        label={t('syncNow')}
        onPress={() => {
          void syncGymOutbox(store).catch((e: unknown) =>
            setError(e instanceof Error ? e.message : t('loadFailed')),
          );
        }}
      />
      {!!error && <AppText tone="error">{error}</AppText>}
    </Screen>
  );
}
