import { useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { View } from 'react-native';
import type { PlanDay, Programme } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { formatCount, formatDate, t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Choice, ListRow, StatePanel } from '@/ui';
import { NotAvailable, TrainFrame } from '../parts/TrainFrame';
import { ActionFailure, useAction } from '../parts/use-action';
import { RecoveryCard } from './RecoveryCard';
import { activeWorkout, defaultChoice, startOffers } from './start-model';
import { activeDays } from '../programmes/programme-model';

interface Picked {
  programme: Programme;
  day: PlanDay;
}

/**
 * E-01: choose what to train, then see "Counts toward" and confirm with Start (PRD 6.3, AC38). Starting from an exact
 * occurrence preselects it; any other start defaults to Unscheduled and offers today's and missed days up to seven days
 * back. A Tuesday workout completes Monday only when Monday is picked; nothing is inferred from the exercises.
 */
export function WorkoutStartScreen() {
  const params = useLocalSearchParams<{
    occurrenceId?: string;
    programmeId?: string;
    dayId?: string;
  }>();
  const { data, store } = useMember();
  const router = useRouter();
  const { theme } = useTheme();
  const { run, busy, failure } = useAction();
  const fromOccurrence = params.occurrenceId
    ? data.occurrences.find((o) => o.id === params.occurrenceId)
    : undefined;
  const programmeId = fromOccurrence?.programmeId ?? params.programmeId;
  const dayId = fromOccurrence?.dayId ?? params.dayId;
  const fromParams = (): Picked | null => {
    const programme = data.programmes.find((p) => p.id === programmeId && !p.archived);
    const day = programme ? activeDays(programme).find((d) => d.id === dayId) : undefined;
    return programme && day ? { programme, day } : null;
  };
  const [picked, setPicked] = useState<Picked | null>(fromParams);
  const [choice, setChoice] = useState(() => defaultChoice(fromOccurrence?.id ?? null));
  const active = activeWorkout(data.sessions);
  if (params.occurrenceId && !fromOccurrence) return <NotAvailable />;
  if (active)
    return (
      <TrainFrame title={t('trainStartTitle')}>
        <RecoveryCard workout={active} />
      </TrainFrame>
    );
  const programmes = data.programmes.filter((p) => !p.archived);
  const offers = picked
    ? startOffers(data.occurrences, picked.programme.id, picked.day.id, new Date().toISOString())
    : [];
  const begin = () =>
    run(async () => {
      const chosen = offers.find((o) => o.id === choice);
      const id = picked
        ? chosen
          ? await store.startWorkout(
              picked.day.name,
              picked.day,
              picked.programme,
              data.occurrences.find((o) => o.id === chosen.id)!,
            )
          : await store.startWorkout(picked.day.name, picked.day, picked.programme)
        : await store.startWorkout(t('scratchWorkout'));
      void store.sync();
      router.replace({ pathname: '/workout/[id]', params: { id } });
    });
  return (
    <TrainFrame title={t('trainStartTitle')}>
      {picked ? (
        <>
          <AppText variant="headline">{picked.day.name}</AppText>
          <AppText tone="muted">{picked.programme.name}</AppText>
          <AppText variant="titleMedium" accessibilityRole="header">
            {t('trainStartCountsToward')}
          </AppText>
          <AppText tone="muted">{t('trainStartCountsHint')}</AppText>
          <View style={{ gap: theme.spacing.sm }}>
            {offers.map((o) => (
              <Choice
                key={o.id}
                label={tf(o.offer === 'today' ? 'trainStartToday' : 'trainStartMissed', {
                  date: formatDate(o.date),
                })}
                selected={choice === o.id}
                onPress={() => setChoice(o.id)}
              />
            ))}
            <Choice
              label={t('trainStartUnscheduled')}
              selected={choice === 'unscheduled' || !offers.some((o) => o.id === choice)}
              onPress={() => setChoice('unscheduled')}
            />
            <AppText variant="caption" tone="muted">
              {t('trainStartUnscheduledHint')}
            </AppText>
          </View>
          <ActionFailure failure={failure} />
          <AppButton
            label={t('trainStartAction')}
            icon="play_arrow"
            size="logger"
            loading={busy}
            onPress={() => {
              void begin();
            }}
          />
        </>
      ) : programmes.length === 0 ? (
        <>
          <StatePanel
            kind="empty"
            title={t('trainStartNoProgrammeTitle')}
            body={t('trainStartNoProgrammeBody')}
          />
          <ActionFailure failure={failure} />
          <AppButton
            label={t('trainStartScratch')}
            loading={busy}
            onPress={() => {
              void begin();
            }}
          />
          <AppButton
            label={t('newProgramme')}
            variant="secondary"
            onPress={() => router.push('/programme-edit')}
          />
        </>
      ) : (
        <>
          <AppText variant="titleMedium" accessibilityRole="header">
            {t('trainStartPickDay')}
          </AppText>
          {programmes.flatMap((p) =>
            activeDays(p).map((d) => (
              <ListRow
                key={d.id}
                title={d.name}
                supporting={tf('trainStartDayLine', {
                  programme: p.name,
                  count: formatCount('exerciseCount', d.exercises.length),
                })}
                onPress={() => {
                  setPicked({ programme: p, day: d });
                  setChoice('unscheduled');
                }}
              />
            )),
          )}
          <ActionFailure failure={failure} />
          <AppButton
            label={t('trainStartScratch')}
            variant="secondary"
            loading={busy}
            onPress={() => {
              void begin();
            }}
          />
        </>
      )}
    </TrainFrame>
  );
}
