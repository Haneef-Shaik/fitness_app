import { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import type { Programme } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { formatCount, t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Chip, Dialog, ListRow, StatePanel } from '@/ui';
import { SyncChip, TrainFrame, syncOf } from '../parts/TrainFrame';
import { ActionFailure, useAction } from '../parts/use-action';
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
  const { data, operations, store } = useMember();
  const router = useRouter();
  const { theme } = useTheme();
  const { run, busy, failure } = useAction();
  const [restoring, setRestoring] = useState<Programme | null>(null);
  const active = data.programmes.filter((p) => !p.archived);
  const archived = data.programmes.filter((p) => p.archived);
  const open = (p: Programme) => router.push({ pathname: '/programme/[id]', params: { id: p.id } });
  return (
    <TrainFrame title={t('programmes')}>
      {active.length === 0 && archived.length === 0 ? (
        <StatePanel kind="empty" title={t('noProgrammes')} body={t('noProgrammesBody')} />
      ) : (
        active.map((p) => (
          <View key={p.id} style={{ gap: theme.spacing.xs }}>
            <ListRow
              title={p.name}
              supporting={dayLine(p)}
              {...(p.current ? { trailingText: t('current') } : {})}
              onPress={() => open(p)}
            />
            <View
              style={{
                flexDirection: 'row',
                gap: theme.spacing.sm,
                paddingHorizontal: theme.spacing.lg,
              }}
            >
              {p.current && <Chip label={t('current')} tone="accent" />}
              <SyncChip sync={syncOf(operations, p.id)} />
            </View>
          </View>
        ))
      )}
      <AppButton
        label={t('newProgramme')}
        icon="add"
        onPress={() => router.push('/programme-edit')}
      />
      <StarterList
        onChosen={(id) => router.push({ pathname: '/programme/[id]', params: { id } })}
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
