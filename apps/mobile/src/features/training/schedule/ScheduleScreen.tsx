import { useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { addDays, effectiveStatus, localDateAt, type Occurrence } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { rescheduleOccurrence, scheduleProgramme } from '@/data/api';
import { formatDate, t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Banner, Card, Chip, Field, StatePanel } from '@/ui';
import { TrainFrame } from '../parts/TrainFrame';
import { MoveSheet } from './MoveSheet';
import { ActionFailure, useAction } from '../parts/use-action';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * C-08 schedule: a week back to a month ahead, each planned day with its own status. Starting one goes through the
 * Counts toward step, so a missed Monday is completed only when chosen (PRD 6.3, AC38). Setting a programme's
 * recurrence is an online command: offline it says so and keeps the plan.
 */
export function ScheduleScreen() {
  const { programmeId } = useLocalSearchParams<{ programmeId?: string }>();
  const { data, profile, offline, store } = useMember();
  const router = useRouter();
  const { theme } = useTheme();
  const { run, busy, failure } = useAction();
  const today = localDateAt(new Date(), profile.timezone);
  const [effective, setEffective] = useState(today);
  const [bad, setBad] = useState(false);
  const [movingId, setMovingId] = useState<string | null>(null);
  const programme = data.programmes.find((p) => p.id === programmeId);
  const shown = data.occurrences
    .filter(
      (o) =>
        o.status !== 'cancelled' &&
        o.date >= addDays(today, -7) &&
        o.date <= addDays(today, 30) &&
        (!programmeId || o.programmeId === programmeId),
    )
    .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  const save = () => {
    if (!programme) return;
    if (!DATE.test(effective) || Number.isNaN(Date.parse(`${effective}T00:00:00Z`)))
      return setBad(true);
    setBad(false);
    void run(() =>
      store.onlineWrite(async () => {
        // A programme edit still waiting to go out would leave the version on screen behind the server's: send it first,
        // then schedule the version the member now has.
        await store.sync();
        const current = store.getSnapshot().data.programmes.find((p) => p.id === programme.id);
        if (!current) throw new Error('Programme missing');
        await scheduleProgramme(current.id, current.version, effective, profile.timezone);
      }),
    );
  };
  const move = (o: Occurrence, date: string) => {
    setMovingId(null);
    void run(() =>
      store.onlineWrite(async () => {
        // A finished workout still waiting to go out may already hold this one: the server decides after it arrives.
        await store.sync();
        await rescheduleOccurrence(o.id, o.revision, date);
      }),
    );
  };
  const moving = shown.find((o) => o.id === movingId) ?? null;
  const label = (o: Occurrence) => {
    const status = effectiveStatus(o, today);
    const session = data.sessions.find((s) => s.id === o.sessionId);
    if (status === 'completed')
      return session && session.localDate > o.date ? t('trainSessionLate') : t('completed');
    return status === 'missed' ? t('trainSchedMissed') : t('trainSchedPlanned');
  };
  return (
    <TrainFrame title={t('calendar')}>
      {programme && (
        <Card>
          <AppText variant="titleMedium">{programme.name}</AppText>
          <AppText tone="muted">{t('scheduleHint')}</AppText>
          <Field
            label={t('scheduleFrom')}
            value={effective}
            onChangeText={setEffective}
            placeholder={t('dateFormat')}
            autoCapitalize="none"
            {...(bad ? { error: t('trainFilterBadDate') } : {})}
          />
          {offline && <Banner kind="offline" message={t('trainSchedNeedsConnection')} />}
          <AppButton label={t('save')} loading={busy} disabled={offline} onPress={save} />
        </Card>
      )}
      {!programme && offline && <Banner kind="offline" message={t('trainSchedNeedsConnection')} />}
      <ActionFailure failure={failure} />
      {shown.length === 0 && (
        <StatePanel kind="empty" title={t('trainSchedNothing')} body={t('trainSchedNothingBody')} />
      )}
      {shown.map((o) => {
        const p = data.programmes.find((x) => x.id === o.programmeId);
        const day = p?.days.find((d) => d.id === o.dayId);
        const status = effectiveStatus(o, today);
        const startable =
          (status === 'pending' || status === 'missed') && o.sessionId === null && o.date <= today;
        const movable = (status === 'pending' || status === 'missed') && o.sessionId === null;
        const sameDate = shown.filter((x) => x.date === o.date).length > 1;
        return (
          <Card key={o.id} tone={status === 'completed' ? 'tonal' : 'surface'}>
            <AppText variant="label" tone="muted">
              {formatDate(o.date, 'weekdayDayMonth')} ·{' '}
              {formatDate(o.date, 'medium').split(' ').pop()}
            </AppText>
            <AppText variant="titleMedium">
              {tf('trainSchedFor', { programme: p?.name ?? '', day: day?.name ?? '' })}
            </AppText>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}>
              <Chip
                label={label(o)}
                tone={
                  status === 'completed' ? 'accent' : status === 'missed' ? 'streak' : 'neutral'
                }
              />
              {sameDate && <Chip label={t('scheduleConflict')} tone="neutral" />}
              {o.originalDate && (
                <Chip
                  label={tf('trainSchedMovedFrom', {
                    date: formatDate(o.originalDate, 'weekdayDayMonth'),
                  })}
                  icon="calendar_month"
                />
              )}
            </View>
            {startable && (
              <AppButton
                label={t('trainSchedStart')}
                variant="secondary"
                onPress={() =>
                  router.push({ pathname: '/workout-start', params: { occurrenceId: o.id } })
                }
              />
            )}
            {movable && (
              <AppButton
                label={t('trainSchedMove')}
                variant="outline"
                icon="calendar_month"
                disabled={offline || busy}
                onPress={() => setMovingId(o.id)}
              />
            )}
          </Card>
        );
      })}
      <MoveSheet
        occurrence={moving}
        today={today}
        onDismiss={() => setMovingId(null)}
        onPick={move}
      />
    </TrainFrame>
  );
}
