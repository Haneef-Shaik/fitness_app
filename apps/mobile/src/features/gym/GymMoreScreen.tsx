import { useState, useSyncExternalStore } from 'react';
import { useRouter } from 'expo-router';
import { View } from 'react-native';
import { gymOperations, syncGymOutbox, type GymOperation } from '@/data/gym-outbox';
import { useMember } from '@/data/MemberProvider';
import { formatDateTime, t, tf, type CopyKey } from '@/lib/i18n';
import type { StaffRole } from '@/shell/workspace';
import { useTheme } from '@/theme';
import { AppButton, AppText, Banner, Header, ListRow, Screen } from '@/ui';
import { useGym } from './GymProvider';
import { inr } from './hooks';
import { moreGroups } from './more-entries';
import { RosterCard } from './roster/RosterCard';
import { useRoster } from './roster/use-roster';
import { roleLabelKey } from './roles';
import { commandErrorKey } from './screens/command-error';
import { useGymOpen } from './use-gym-open';

function RosterSection({ gymId, role }: { gymId: string; role: StaffRole }) {
  return <RosterCard roster={useRoster(gymId, role)} />;
}

/** What this phone still has to send, there only while it does. Each item opens the screen that settles it. */
function Waiting() {
  const { gym } = useGym();
  const { store } = useMember();
  const { theme } = useTheme();
  const open = useGymOpen();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<CopyKey | null>(null);
  useSyncExternalStore(store.subscribe, store.getSnapshot);
  const waiting = gymOperations(store).filter(
    (o) => o.gymId === gym.id && o.status !== 'confirmed',
  );
  if (waiting.length === 0) return null;

  const words = (o: GymOperation) =>
    o.kind === 'payment.record'
      ? tf('deskUploadPayment', { amount: inr(Number(o.payload.amountPaise ?? 0)) })
      : t('deskUploadVisit');
  async function upload() {
    setBusy(true);
    setProblem(null);
    try {
      await syncGymOutbox(store);
    } catch (error) {
      setProblem(commandErrorKey(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <View style={{ gap: theme.spacing.sm }}>
      <AppText variant="title">{t('pendingOperations')}</AppText>
      {waiting.map((o) => (
        <ListRow
          key={o.id}
          title={words(o)}
          supporting={formatDateTime(o.createdAt, gym.timezone)}
          {...(o.status === 'pending' ? {} : { trailingText: t('deskUploadProblem') })}
          onPress={() => open.screen(o.kind === 'payment.record' ? 'reconcile' : 'visits')}
        />
      ))}
      {problem && <Banner kind="error" message={t(problem)} />}
      <AppButton label={t('syncNow')} loading={busy} onPress={() => void upload()} />
    </View>
  );
}

export function GymMoreScreen() {
  const { gym, role } = useGym();
  const { theme } = useTheme();
  const router = useRouter();
  // Each entry exists only if the permission matrix gives this role the action behind it.
  const groups = role === 'member' ? [] : moreGroups(role);
  return (
    <Screen>
      <Header title={t('more')} />
      <AppText variant="title">{gym.name}</AppText>
      <AppText tone="muted">{t(roleLabelKey(role))}</AppText>
      <Waiting />
      {groups.map((group) => (
        <View key={group.id} style={{ gap: theme.spacing.sm }}>
          <AppText variant="title">{t(group.titleKey)}</AppText>
          {group.entries.map((entry) => (
            <ListRow
              key={entry.id}
              title={t(entry.labelKey)}
              {...(entry.hintKey ? { supporting: t(entry.hintKey) } : {})}
              onPress={() => router.push({ pathname: entry.pathname, params: { gymId: gym.id } })}
            />
          ))}
        </View>
      ))}
      <AppText variant="title">{t('deskMorePhone')}</AppText>
      {role !== 'member' && <RosterSection gymId={gym.id} role={role} />}
      <ListRow
        title={t('workspaces')}
        supporting={t('deskSwitchGym')}
        onPress={() => router.push('/gyms')}
      />
    </Screen>
  );
}
