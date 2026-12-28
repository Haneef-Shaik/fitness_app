import { useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import type { SessionInstance, WorkoutSession } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { formatDate, t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Card, Chip, ListRow, StatePanel } from '@/ui';
import { useLocalToday } from '@/features/today/use-local-today';
import { setValueText } from '../logger/logger-model';
import { withName } from '../parts/DayWorkoutCard';
import { longDay, lateNote, sessionTitle, summaryLine, volumeText } from '../parts/format';
import { Ink } from '../parts/Ink';
import { NotAvailable, SyncChip, TrainFrame, syncOf } from '../parts/TrainFrame';
import { ActionFailure, useAction } from '../parts/use-action';
import { DeleteWorkoutDialog } from '../session/WorkoutDialogs';
import { RelinkSheet } from './RelinkSheet';
import { RelinkStatus } from './RelinkStatus';
import { openRelink } from './relink-model';
import { TimesSheet } from './TimesSheet';

const liveSets = (s: WorkoutSession, i: SessionInstance) =>
  s.sets
    .filter((x) => x.instanceId === i.id && !x.deletedAt)
    .sort(
      (a, b) => Date.parse(a.performedAt) - Date.parse(b.performedAt) || (a.id < b.id ? -1 : 1),
    );

/** F-03 workout detail and F-04 entry: a finished workout's sets, its actions and the explicit time change (PRD 8.1). */
export function SessionDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, operations, profile, store } = useMember();
  const today = useLocalToday(profile.timezone);
  const router = useRouter();
  const { theme } = useTheme();
  const { run, failure } = useAction();
  const [confirm, setConfirm] = useState(false);
  const [times, setTimes] = useState(false);
  const [moving, setMoving] = useState(false);
  const [gone, setGone] = useState(false);
  const workout = data.sessions.find((s) => s.id === id);
  if (!workout || (workout.status !== 'completed' && !gone)) return <NotAvailable />;
  const deleted = gone || workout.deletedAt !== null;
  if (deleted)
    return (
      <TrainFrame title={t('trainSessionDeleted')}>
        <StatePanel
          kind="empty"
          title={t('trainSessionDeleted')}
          action={{
            label: t('undo'),
            onPress: () => {
              void run(async () => {
                await store.deleteWorkout(workout.id, true);
                setGone(false);
              });
            },
          }}
        />
        <ActionFailure failure={failure} />
        <AppButton label={t('done')} onPress={() => router.replace('/history')} />
      </TrainFrame>
    );
  const late = lateNote(workout, data.occurrences);
  const relink = openRelink(operations, workout.id);
  const volume = volumeText(workout, profile.weightUnit);
  const occurrence = data.occurrences.find((o) => o.id === workout.occurrenceId) ?? null;
  const { title, name } = sessionTitle(workout);
  return (
    <TrainFrame title={title}>
      <Card tone="tonal">
        <Ink on="tonal" variant="label">
          {withName(longDay(workout.localDate, today), name)}
        </Ink>
        <Ink on="tonal" variant="titleMedium">
          {summaryLine(workout)}
        </Ink>
        {volume && <Ink on="tonal">{tf('trainSessionVolume', { value: volume })}</Ink>}
      </Card>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}>
        <SyncChip sync={syncOf(operations, workout.id)} />
        {late && <Chip tone="streak" icon="schedule" label={late.label} />}
        {late && (
          <Chip
            tone="neutral"
            label={tf('trainSessionLateFor', { date: formatDate(late.occurrence.date) })}
          />
        )}
      </View>
      {relink && (
        <RelinkStatus
          operation={relink}
          onChooseAgain={() => {
            void run(async () => {
              await store.discardLocal(relink.id);
              setMoving(true);
            });
          }}
          onKeep={() => {
            void run(() => store.discardLocal(relink.id));
          }}
        />
      )}
      <AppButton
        label={t('trainSessionRepeat')}
        icon="refresh"
        onPress={() => router.push({ pathname: '/repeat', params: { id: workout.id } })}
      />
      {workout.instances.map((instance) => (
        <ExerciseCard key={instance.id} workout={workout} instance={instance} />
      ))}
      {workout.notes.trim() !== '' && (
        <Card>
          <AppText variant="label">{t('trainSessionNotes')}</AppText>
          <AppText>{workout.notes}</AppText>
        </Card>
      )}
      <ActionFailure failure={failure} />
      <AppButton
        label={t('trainSessionCompare')}
        variant="secondary"
        onPress={() => router.push({ pathname: '/compare', params: { id: workout.id } })}
      />
      <AppText variant="titleMedium" accessibilityRole="header">
        {t('trainSessionMore')}
      </AppText>
      <View style={{ gap: theme.spacing.sm }}>
        <ListRow
          title={t('sessionEditButton')}
          onPress={() => router.push({ pathname: '/session-edit', params: { id: workout.id } })}
        />
        <ListRow title={t('trainSessionChangeTimes')} onPress={() => setTimes(true)} />
        {!relink && (
          <ListRow title={t('relinkButton')} onPress={() => setMoving(true)} testID="relink-open" />
        )}
        <ListRow title={t('deleteWorkout')} onPress={() => setConfirm(true)} />
      </View>
      <DeleteWorkoutDialog
        visible={confirm}
        onCancel={() => setConfirm(false)}
        onConfirm={() => {
          setConfirm(false);
          void run(async () => {
            await store.deleteWorkout(workout.id);
            setGone(true);
            void store.sync();
          });
        }}
      />
      <RelinkSheet workout={workout} visible={moving} onDismiss={() => setMoving(false)} />
      <TimesSheet
        workout={workout}
        occurrence={occurrence}
        visible={times}
        onDismiss={() => setTimes(false)}
        onSave={(change) => {
          setTimes(false);
          void run(() => store.correctWorkoutTimes(workout.id, change).then(() => store.sync()));
        }}
      />
    </TrainFrame>
  );
}

/** One exercise of the workout with all its sets, each opening the screen that corrects it. */
function ExerciseCard({
  workout,
  instance,
}: {
  workout: WorkoutSession;
  instance: SessionInstance;
}) {
  const { profile } = useMember();
  const router = useRouter();
  const { theme } = useTheme();
  const sets = liveSets(workout, instance);
  const line = (n: number, value: string) => tf('trainSetLine', { n: String(n), value });
  return (
    <Card testID={`session-exercise-${instance.id}`} style={{ gap: theme.spacing.xs }}>
      <AppText variant="titleMedium" accessibilityRole="header">
        {instance.exercise.name}
      </AppText>
      {sets.length === 0 && <AppText tone="muted">{t('trainSessionNoSets')}</AppText>}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: theme.spacing.sm }}>
        {sets.map((set, i) => {
          const value = setValueText(set, instance.exercise, profile.weightUnit);
          const words = [line(i + 1, value), ...(set.type === 'working' ? [] : [t(set.type)])];
          return (
            <Chip
              key={set.id}
              label={words.join(' · ')}
              accessibilityLabel={words.join(', ')}
              tone="neutral"
              onPress={() =>
                router.push({
                  pathname: '/set-edit',
                  params: { sessionId: workout.id, setId: set.id },
                })
              }
            />
          );
        })}
      </View>
    </Card>
  );
}
