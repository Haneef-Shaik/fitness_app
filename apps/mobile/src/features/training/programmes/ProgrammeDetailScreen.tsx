import { useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as Crypto from 'expo-crypto';
import { useMember } from '@/data/MemberProvider';
import { formatCount, t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Banner, Card, Chip, Dialog, ListRow } from '@/ui';
import { NotAvailable, SyncChip, TrainFrame, syncOf } from '../parts/TrainFrame';
import { ActionFailure, useAction } from '../parts/use-action';
import { duplicateProgramme, isSchedulable, weekdayLabelKeys } from './programme-model';

/** C-03 programme detail: days with Start, then make current, schedule, duplicate and archive or restore (PRD 6.2). */
export function ProgrammeDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, operations, store } = useMember();
  const router = useRouter();
  const { theme } = useTheme();
  const { run, busy, failure } = useAction();
  const [confirm, setConfirm] = useState<'archive' | 'restore' | null>(null);
  const programme = data.programmes.find((p) => p.id === id);
  if (!programme) return <NotAvailable />;
  const schedulable = isSchedulable(programme);
  const after = (work: () => Promise<unknown>, to?: () => void) =>
    run(async () => {
      await work();
      void store.sync();
      to?.();
    });
  return (
    <TrainFrame
      title={programme.name}
      action={programme.archived ? undefined : t('edit')}
      onAction={() => router.push({ pathname: '/programme-edit', params: { id: programme.id } })}
    >
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}>
        {programme.current && <Chip label={t('current')} tone="accent" />}
        <SyncChip sync={syncOf(operations, programme.id)} />
      </View>
      {programme.archived && <Banner kind="info" message={t('trainProgArchivedBanner')} />}
      {programme.description.trim() !== '' && (
        <AppText tone="muted">{programme.description}</AppText>
      )}
      {programme.days.length === 0 && <AppText tone="muted">{t('trainProgNoDays')}</AppText>}
      {programme.days.map((day) => (
        <Card key={day.id}>
          <AppText variant="titleMedium">{day.name}</AppText>
          <AppText tone="muted">
            {formatCount('exerciseCount', day.exercises.length)}
            {day.weekdays.length > 0
              ? ` · ${day.weekdays.map((w) => t(weekdayLabelKeys[w]!)).join(', ')}`
              : ''}
          </AppText>
          {day.exercises.map((e) => (
            <ListRow
              key={e.id}
              title={e.exercise.name}
              supporting={tf('trainEditExerciseLine', {
                sets: String(e.sets),
                min: String(e.repsMin),
                max: String(e.repsMax),
                rest: `${e.restSeconds} ${t('unitSeconds')}`,
              })}
            />
          ))}
          {!programme.archived && (
            <AppButton
              label={tf('trainProgStartDay', { name: day.name })}
              disabled={day.exercises.length === 0}
              onPress={() =>
                router.push({
                  pathname: '/workout-start',
                  params: { programmeId: programme.id, dayId: day.id },
                })
              }
            />
          )}
        </Card>
      ))}
      <ActionFailure failure={failure} />
      {!programme.archived && (
        <>
          {!schedulable && (
            <AppText variant="caption" tone="muted">
              {t('trainProgNotSchedulable')}
            </AppText>
          )}
          <AppButton
            label={t('makeCurrent')}
            variant="secondary"
            disabled={programme.current || busy || !schedulable}
            onPress={() => {
              void after(() => store.saveProgramme({ ...programme, current: true }));
            }}
          />
          <AppButton
            label={t('calendar')}
            variant="secondary"
            disabled={!schedulable}
            onPress={() =>
              router.push({ pathname: '/schedule', params: { programmeId: programme.id } })
            }
          />
        </>
      )}
      <AppButton
        label={t('duplicate')}
        variant="secondary"
        disabled={busy}
        onPress={() => {
          const copy = duplicateProgramme(programme, Crypto.randomUUID, '(2)');
          void after(
            () => store.saveProgramme(copy),
            () => router.replace({ pathname: '/programme/[id]', params: { id: copy.id } }),
          );
        }}
      />
      <AppButton
        label={t(programme.archived ? 'restore' : 'archive')}
        variant="secondary"
        disabled={busy}
        onPress={() => setConfirm(programme.archived ? 'restore' : 'archive')}
      />
      <Dialog
        visible={confirm !== null}
        title={t(confirm === 'restore' ? 'trainProgRestoreTitle' : 'trainProgArchiveTitle')}
        message={t(confirm === 'restore' ? 'trainProgRestoreBody' : 'trainProgArchiveBody')}
        confirmLabel={t('confirm')}
        cancelLabel={t('cancel')}
        onCancel={() => setConfirm(null)}
        onConfirm={() => {
          const restoring = confirm === 'restore';
          setConfirm(null);
          void after(
            () =>
              restoring
                ? store.saveProgramme({ ...programme, archived: false, current: false })
                : store.archiveProgramme(programme.id),
            () => router.replace('/programmes'),
          );
        }}
      />
    </TrainFrame>
  );
}
