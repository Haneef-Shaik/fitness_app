import { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { localDateAt, type Programme } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { formatCount, t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Dialog, ListRow } from '@/ui';
import { SyncChip, TrainFrame, syncOf } from '../parts/TrainFrame';
import { ActionFailure, useAction } from '../parts/use-action';
import { followedPlan } from '../schedule/plan-schedule';
import { activeDays } from './programme-model';
import { StarterList } from './StarterList';

const dayLine = (p: Programme) =>
  activeDays(p).length === 0
    ? t('trainProgNoDays')
    : tf('trainProgDays', {
        count: formatCount('dayCount', activeDays(p).length),
        days: activeDays(p)
          .map((d) => d.name)
          .join(' · '),
      });

/** C-02 programme list and C-09 archive: active programmes, the current one marked, and archived ones that can be restored (PRD 6.2). */
export function ProgrammesScreen() {
  const { data, operations, store, profile } = useMember();
  const router = useRouter();
  const { theme } = useTheme();
  const { run, busy, failure } = useAction();
  const [restoring, setRestoring] = useState<Programme | null>(null);
  const active = data.programmes.filter((p) => !p.archived);
  const archived = data.programmes.filter((p) => p.archived);
  const today = localDateAt(new Date(), profile.timezone);
  const followed = followedPlan(data.programmes, data.occurrences, today);
  const open = (p: Programme) => router.push({ pathname: '/programme/[id]', params: { id: p.id } });
  return (
    <TrainFrame title={t('programmes')}>
      {active.length === 0 && <AppText tone="muted">{t('noProgrammesBody')}</AppText>}
      {active.map((p) => (
        <View key={p.id} style={{ gap: theme.spacing.xs }}>
          <ListRow
            title={p.name}
            supporting={dayLine(p)}
            {...(p.id === followed?.id ? { trailingText: t('current') } : {})}
            onPress={() => open(p)}
          />
          {syncOf(operations, p.id) !== 'synced' && (
            <View style={{ alignItems: 'flex-start', paddingHorizontal: theme.spacing.lg }}>
              <SyncChip sync={syncOf(operations, p.id)} />
            </View>
          )}
        </View>
      ))}
      <StarterList
        onChosen={(id) => router.push({ pathname: '/programme/[id]', params: { id } })}
      />
      <AppButton
        label={t('createProgramme')}
        icon="add"
        variant={active.length > 0 ? 'secondary' : 'outline'}
        onPress={() => router.push('/programme-edit')}
      />
      {archived.length > 0 && (
        <View style={{ gap: theme.spacing.sm }}>
          <AppText variant="titleMedium" accessibilityRole="header">
            {t('trainProgArchived')}
          </AppText>
          <AppText variant="caption" tone="muted">
            {t('trainProgRestoreNote')}
          </AppText>
          {archived.map((p) => (
            <ListRow
              key={p.id}
              title={p.name}
              supporting={dayLine(p)}
              onPress={() => setRestoring(p)}
              trailingText={t('restore')}
            />
          ))}
        </View>
      )}
      <ActionFailure failure={failure} />
      <Dialog
        visible={restoring !== null}
        title={t('trainProgRestoreTitle')}
        message={t('trainProgRestoreBody')}
        confirmLabel={t('restore')}
        cancelLabel={t('cancel')}
        onCancel={() => setRestoring(null)}
        onConfirm={() => {
          const target = restoring!;
          setRestoring(null);
          void run(async () => {
            await store.restoreProgramme(target.id);
            void store.sync();
          });
        }}
      />
      {busy && <AppText tone="muted">{t('loadingData')}</AppText>}
    </TrainFrame>
  );
}
