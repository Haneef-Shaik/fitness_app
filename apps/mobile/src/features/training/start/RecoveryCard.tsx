import { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { sessionSummary, type WorkoutSession } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { formatCount, formatMeasure, t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Card, Dialog } from '@/ui';
import { withName } from '../parts/DayWorkoutCard';
import { Ink } from '../parts/Ink';
import { SyncChip, syncOf } from '../parts/TrainFrame';
import { ActionFailure, useAction } from '../parts/use-action';
import { dayTitle } from '../programmes/focus';

/**
 * E-10: an interrupted workout after a kill or a restart: the saved sets, its name, the time elapsed and whether the
 * server has it yet, with Resume, Finish and Discard (PRD 7.1). Finish needs a logged set; with none, only Discard.
 * Nothing here finishes or discards by itself: closing the app never does.
 */
export function RecoveryCard({ workout }: { workout: WorkoutSession }) {
  const { operations, store } = useMember();
  const router = useRouter();
  const { theme } = useTheme();
  const { run, busy, failure } = useAction();
  const [confirm, setConfirm] = useState<'finish' | 'discard' | null>(null);
  const sets = workout.sets.filter((s) => !s.deletedAt).length;
  const minutes = Math.max(
    0,
    Math.round(sessionSummary(workout, new Date().toISOString()).durationSeconds / 60),
  );
  const sync = syncOf(operations, workout.id);
  const { title, name } = dayTitle(
    workout.name,
    workout.instances.filter((i) => !i.skipped),
  );
  const progress = tf('trainRecoverySummary', {
    sets: formatCount('setCount', sets),
    elapsed: formatMeasure(minutes, 'min'),
  });
  const finish = (discard: boolean) =>
    run(async () => {
      await store.finishWorkout(workout.id, discard);
      void store.sync();
    });
  return (
    <Card tone="accent" radius="hero" testID="recovery-card">
      <Ink on="accent" variant="label">
        {t('trainRecoveryTitle')}
      </Ink>
      <Ink on="accent" variant="headline">
        {title}
      </Ink>
      <Ink on="accent">{name === null ? progress : withName(name, progress)}</Ink>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}>
        {sync === 'synced' ? (
          <AppText variant="caption" style={{ color: theme.colors.onPrimaryContainer }}>
            {t('trainRecoverySynced')}
          </AppText>
        ) : (
          <SyncChip sync={sync} />
        )}
      </View>
      <ActionFailure failure={failure} />
      <AppButton
        label={t('resume')}
        icon="play_arrow"
        size="logger"
        onPress={() => router.push({ pathname: '/workout/[id]', params: { id: workout.id } })}
      />
      {sets > 0 ? (
        <AppButton
          label={t('finishWorkout')}
          variant="secondary"
          disabled={busy}
          onPress={() => setConfirm('finish')}
        />
      ) : (
        <Ink on="accent" variant="caption">
          {t('trainRecoveryFinishNeedsSet')}
        </Ink>
      )}
      <AppButton
        label={t('discardWorkout')}
        variant="outline"
        disabled={busy}
        onPress={() => setConfirm('discard')}
      />
      <Dialog
        visible={confirm !== null}
        title={t(confirm === 'discard' ? 'discardWorkout' : 'finishWorkout')}
        message={t(confirm === 'discard' ? 'confirmDiscard' : 'confirmFinish')}
        confirmLabel={t(confirm === 'discard' ? 'discardWorkout' : 'finishWorkout')}
        cancelLabel={t('cancel')}
        onCancel={() => setConfirm(null)}
        onConfirm={() => {
          const discard = confirm === 'discard';
          setConfirm(null);
          void finish(discard);
        }}
      />
    </Card>
  );
}
