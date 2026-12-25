import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMember } from '@/data/MemberProvider';
import { formatCount, formatDate, t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { isArchivedDay, localDateAt, type PlanDay, type Programme } from '@fitlog/domain';
import { DayManage } from '@/features/manage/DayManage';
import { ProgrammeManage } from '@/features/manage/ProgrammeManage';
import { AppButton, AppText, Banner, Card, Chip } from '@/ui';
import { NotAvailable, SyncChip, TrainFrame, syncOf } from '../parts/TrainFrame';
import { ActionFailure, useAction } from '../parts/use-action';
import { followedPlan, nextPlanned } from '../schedule/plan-schedule';
import { PlanCalendarNotice } from '../schedule/PlanCalendarNotice';
import { useAdoptPlan } from '../schedule/use-adopt-plan';
import { useStartDay } from '../start/use-start-day';
import { activeDays, isSchedulable, weekdayText } from './programme-model';
import { prescriptionLine } from './prescription-line';

/**
 * C-03 plan detail: whether it is the plan in use and on the calendar, its days with Start (the next one is the loud one),
 * then Manage for rename, copy, archive, restore and delete (PRD 6.2).
 */
export function ProgrammeDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, operations, store, profile } = useMember();
  const router = useRouter();
  const { theme } = useTheme();
  const { run, busy, failure } = useAction();
  const adopt = useAdoptPlan();
  const programme = data.programmes.find((p) => p.id === id);
  if (!programme) return <NotAvailable />;
  const live = activeDays(programme);
  const retired = programme.days.filter(isArchivedDay);
  const today = localDateAt(new Date(), profile.timezone);
  // The same rule as Train and Today: a plan followed only through the calendar is in use as well.
  const inUse = followedPlan(data.programmes, data.occurrences, today)?.id === programme.id;
  const next = inUse ? nextPlanned(data.programmes, data.occurrences, today) : null;
  const makeCurrent = () =>
    run(async () => {
      await store.saveProgramme({ ...programme, current: true });
      await adopt(programme.id);
    });
  return (
    <TrainFrame
      title={programme.name}
      action={programme.archived ? undefined : t('edit')}
      onAction={() => router.push({ pathname: '/programme-edit', params: { id: programme.id } })}
    >
      {(inUse || syncOf(operations, programme.id) !== 'synced') && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}>
          {inUse && <Chip label={t('planYours')} tone="tonal" icon="check" />}
          <SyncChip sync={syncOf(operations, programme.id)} />
        </View>
      )}
      {programme.archived && <Banner kind="info" message={t('trainProgArchivedBanner')} />}
      {!programme.archived &&
        (inUse ? (
          <PlanCalendarNotice programme={programme} />
        ) : (
          <MakeCurrent ready={isSchedulable(programme)} busy={busy} onPress={makeCurrent} />
        ))}
      <ActionFailure failure={failure} />
      {programme.days.length === 0 && <AppText tone="muted">{t('trainProgNoDays')}</AppText>}
      {live.map((day) => (
        <DayCard
          key={day.id}
          programme={programme}
          day={day}
          nextDate={next?.day.id === day.id ? next.occurrence.date : null}
        />
      ))}
      <About text={programme.description} />
      {!programme.archived && retired.length > 0 && (
        <View style={{ gap: theme.spacing.sm }}>
          <AppText variant="titleMedium" accessibilityRole="header">
            {t('manageArchivedDays')}
          </AppText>
          <AppText variant="caption" tone="muted">
            {t('manageArchivedDaysNote')}
          </AppText>
          {retired.map((day) => (
            <DayCard key={day.id} programme={programme} day={day} nextDate={null} />
          ))}
        </View>
      )}
      {!programme.archived && isSchedulable(programme) && (
        <AppButton
          label={t('calendar')}
          icon="calendar_month"
          variant="secondary"
          onPress={() =>
            router.push({ pathname: '/schedule', params: { programmeId: programme.id } })
          }
        />
      )}
      <ProgrammeManage programme={programme} />
    </TrainFrame>
  );
}

function MakeCurrent({
  ready,
  busy,
  onPress,
}: {
  ready: boolean;
  busy: boolean;
  onPress: () => void;
}) {
  return (
    <>
      <AppText tone="muted">{t(ready ? 'planUseHint' : 'planNeedsExercises')}</AppText>
      <AppButton label={t('makeCurrent')} loading={busy} disabled={!ready} onPress={onPress} />
    </>
  );
}

/** How the plan is meant to be followed. Long text starts closed, so the plan's days come first. */
function About({ text }: { text: string }) {
  const { theme } = useTheme();
  const [open, setOpen] = useState(false);
  if (text.trim() === '') return null;
  return (
    <Card>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        aria-expanded={open}
        onPress={() => setOpen((o) => !o)}
        style={{ minHeight: theme.dimensions.touchTarget, justifyContent: 'center' }}
      >
        <AppText variant="titleMedium">{t('planAbout')}</AppText>
        {!open && (
          <AppText tone="muted" numberOfLines={2}>
            {text}
          </AppText>
        )}
      </Pressable>
      {open && <AppText tone="muted">{text}</AppText>}
    </Card>
  );
}

/** One day of a plan: its exercises, each opening how it is done, and Start. An archived day shows no Start. */
function DayCard({
  programme,
  day,
  nextDate,
}: {
  programme: Programme;
  day: PlanDay;
  /** The date this day comes up next, on the one day that does. */
  nextDate: string | null;
}) {
  const router = useRouter();
  const { theme } = useTheme();
  const { startDay, busy, failure } = useStartDay();
  const retired = isArchivedDay(day);
  const when = retired ? '' : weekdayText(day.weekdays);
  const count = formatCount('exerciseCount', day.exercises.length);
  return (
    <Card>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <View style={{ flex: 1 }}>
          <AppText variant="titleLarge" accessibilityRole="header">
            {day.name}
          </AppText>
          <AppText tone={nextDate ? 'accent' : 'muted'}>
            {nextDate
              ? tf('planNextOn', { date: formatDate(nextDate, 'weekdayDayMonth') })
              : when
                ? tf('loggerPair', { first: when, second: count })
                : count}
          </AppText>
        </View>
        {!programme.archived && <DayManage programme={programme} day={day} />}
      </View>
      <View>
        {day.exercises.map((e) => (
          <Pressable
            key={e.id}
            accessibilityRole="button"
            accessibilityHint={t('planExerciseHint')}
            onPress={() =>
              router.push({ pathname: '/exercise-detail', params: { id: e.exercise.id } })
            }
            style={{ minHeight: theme.dimensions.touchTarget, justifyContent: 'center' }}
          >
            <AppText variant="titleSmall">{e.exercise.name}</AppText>
            <AppText variant="bodyMedium" tone="muted">
              {prescriptionLine(e)}
            </AppText>
          </Pressable>
        ))}
      </View>
      {!programme.archived && !retired && (
        <AppButton
          label={tf('trainProgStartDay', { name: day.name })}
          variant={nextDate ? 'primary' : 'secondary'}
          icon="play_arrow"
          loading={busy}
          disabled={day.exercises.length === 0}
          onPress={() => startDay(programme, day)}
        />
      )}
      <ActionFailure failure={failure} />
    </Card>
  );
}
