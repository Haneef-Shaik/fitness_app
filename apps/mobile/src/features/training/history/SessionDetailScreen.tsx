import { useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  instantAtLocalTime,
  type PerformedSet,
  type SessionInstance,
  type WorkoutSession,
} from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { formatDate, t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Card, Chip, Dialog, Field, ListRow, Sheet, StatePanel } from '@/ui';
import { setValueText } from '../logger/logger-model';
import { lateNote, summaryLine, volumeText } from '../parts/format';
import { Ink } from '../parts/Ink';
import { NotAvailable, SyncChip, TrainFrame, syncOf } from '../parts/TrainFrame';
import { ActionFailure, useAction } from '../parts/use-action';
import { RelinkSheet } from './RelinkSheet';
import { RelinkStatus } from './RelinkStatus';
import { openRelink } from './relink-model';

const liveSets = (s: WorkoutSession, i: SessionInstance) =>
  s.sets
    .filter((x) => x.instanceId === i.id && !x.deletedAt)
    .sort(
      (a, b) => Date.parse(a.performedAt) - Date.parse(b.performedAt) || (a.id < b.id ? -1 : 1),
    );

const WHEN = /^(\d{4}-\d{2}-\d{2}) (\d{2}):(\d{2})$/;
function parseWhen(value: string, zone: string): string | null {
  const m = WHEN.exec(value.trim());
  if (!m) return null;
  try {
    return instantAtLocalTime(m[1]!, zone, Number(m[2]), Number(m[3]));
  } catch {
    return null;
  }
}
const localText = (iso: string, zone: string) => {
  const p = new Intl.DateTimeFormat('en-CA', {
    timeZone: zone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(Date.parse(iso));
  const g = (type: string) => p.find((x) => x.type === type)?.value ?? '';
  return `${g('year')}-${g('month')}-${g('day')} ${g('hour')}:${g('minute')}`;
};

/** F-03 workout detail and F-04 entry: a finished workout's sets, its actions and the explicit time change (PRD 8.1). */
export function SessionDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, operations, profile, store } = useMember();
  const router = useRouter();
  const { theme } = useTheme();
  const { run, failure } = useAction();
  const [confirm, setConfirm] = useState(false);
  const [times, setTimes] = useState(false);
  const [moving, setMoving] = useState(false);
  const [gone, setGone] = useState(false);
  const workout = data.sessions.find((s) => s.id === id);
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [bad, setBad] = useState(false);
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
  const volume = volumeText(workout);
  const openTimes = () => {
    setStart(localText(workout.startedAt, workout.timezone));
    setEnd(localText(workout.endedAt ?? workout.startedAt, workout.timezone));
    setBad(false);
    setTimes(true);
  };
  const saveTimes = () => {
    const startedAt = parseWhen(start, workout.timezone);
    const endedAt = parseWhen(end, workout.timezone);
    if (!startedAt || !endedAt) return setBad(true);
    setTimes(false);
    void run(() =>
      store.correctWorkoutTimes(workout.id, { startedAt, endedAt }).then(() => store.sync()),
    );
  };
  const rowFor = (set: PerformedSet, n: number, instance: SessionInstance) => (
    <ListRow
      key={set.id}
      title={tf('trainSetLine', {
        n: String(n),
        value: setValueText(set, instance.exercise, profile.weightUnit),
      })}
      {...(set.type === 'warmup' ? { supporting: t('trainSetWarmup') } : {})}
      onPress={() =>
        router.push({ pathname: '/set-edit', params: { sessionId: workout.id, setId: set.id } })
      }
    />
  );
  return (
    <TrainFrame title={workout.name}>
      <Card tone="accent">
        <Ink on="accent" variant="label">
          {formatDate(workout.localDate, 'weekdayDayMonth')}
        </Ink>
        <Ink on="accent" variant="titleMedium">
          {summaryLine(workout)}
        </Ink>
        {volume && <Ink on="accent">{tf('trainSessionVolume', { value: volume })}</Ink>}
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
      {workout.instances.map((instance) => {
        const sets = liveSets(workout, instance);
        return (
          <View key={instance.id} style={{ gap: theme.spacing.sm }}>
            <AppText variant="titleMedium" accessibilityRole="header">
              {instance.exercise.name}
            </AppText>
            {sets.length ? (
              sets.map((s, i) => rowFor(s, i + 1, instance))
            ) : (
              <AppText tone="muted">{t('trainSessionNoSets')}</AppText>
            )}
          </View>
        );
      })}
      {workout.notes.trim() !== '' && (
        <Card>
          <AppText variant="label">{t('trainSessionNotes')}</AppText>
          <AppText>{workout.notes}</AppText>
        </Card>
      )}
      <ActionFailure failure={failure} />
      <AppButton
        label={t('trainSessionRepeat')}
        icon="refresh"
        onPress={() => router.push({ pathname: '/repeat', params: { id: workout.id } })}
      />
      <AppButton
        label={t('sessionEditButton')}
        variant="secondary"
        icon="edit"
        onPress={() => router.push({ pathname: '/session-edit', params: { id: workout.id } })}
      />
      {!relink && (
        <AppButton
          label={t('relinkButton')}
          variant="secondary"
          icon="calendar_month"
          onPress={() => setMoving(true)}
          testID="relink-open"
        />
      )}
      <AppButton
        label={t('trainSessionCompare')}
        variant="secondary"
        onPress={() => router.push({ pathname: '/compare', params: { id: workout.id } })}
      />
      <AppButton label={t('trainSessionChangeTimes')} variant="secondary" onPress={openTimes} />
      <AppButton
        label={t('trainSessionDelete')}
        variant="secondary"
        onPress={() => setConfirm(true)}
      />
      <Dialog
        visible={confirm}
        title={t('trainSessionDelete')}
        message={t('trainSessionDeleteBody')}
        confirmLabel={t('confirm')}
        cancelLabel={t('cancel')}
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
      <Sheet
        visible={times}
        title={t('trainSessionChangeTimes')}
        closeLabel={t('close')}
        onDismiss={() => setTimes(false)}
      >
        <View style={{ gap: theme.spacing.lg }}>
          <AppText tone="muted">{t('trainSessionTimesBody')}</AppText>
          <Field
            label={t('trainSessionStart')}
            value={start}
            onChangeText={setStart}
            autoCapitalize="none"
            {...(bad && !parseWhen(start, workout.timezone) ? { error: t('trainTimeBad') } : {})}
          />
          <Field
            label={t('trainSessionEnd')}
            value={end}
            onChangeText={setEnd}
            autoCapitalize="none"
            {...(bad && !parseWhen(end, workout.timezone) ? { error: t('trainTimeBad') } : {})}
          />
          <AppButton label={t('trainSessionTimesSave')} onPress={saveTimes} />
        </View>
      </Sheet>
    </TrainFrame>
  );
}
