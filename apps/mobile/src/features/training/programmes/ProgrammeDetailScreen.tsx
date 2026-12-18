import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMember } from '@/data/MemberProvider';
import { formatCount, t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { isArchivedDay, type PlanDay, type Programme } from '@fitlog/domain';
import { DayManage } from '@/features/manage/DayManage';
import { ProgrammeManage } from '@/features/manage/ProgrammeManage';
import { AppButton, AppText, Banner, Card, Chip, ListRow } from '@/ui';
import { NotAvailable, SyncChip, TrainFrame, syncOf } from '../parts/TrainFrame';
import { ActionFailure, useAction } from '../parts/use-action';
import { activeDays, isSchedulable, weekdayLabelKeys } from './programme-model';
import { prescriptionLine } from './prescription-line';

/** C-03 programme detail: days with Start, then make current, schedule, and Manage for rename, copy, archive, restore and delete (PRD 6.2). */
export function ProgrammeDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, operations, store } = useMember();
  const router = useRouter();
  const { theme } = useTheme();
  const { run, busy, failure } = useAction();
  const programme = data.programmes.find((p) => p.id === id);
  if (!programme) return <NotAvailable />;
  const schedulable = isSchedulable(programme);
  const live = activeDays(programme);
  const retired = programme.days.filter(isArchivedDay);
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
      {live.map((day) => (
        <DayCard key={day.id} programme={programme} day={day} />
      ))}
      {!programme.archived && retired.length > 0 && (
        <View style={{ gap: theme.spacing.sm }}>
          <AppText variant="titleMedium" accessibilityRole="header">
            {t('manageArchivedDays')}
          </AppText>
          <AppText variant="caption" tone="muted">
            {t('manageArchivedDaysNote')}
          </AppText>
          {retired.map((day) => (
            <DayCard key={day.id} programme={programme} day={day} />
          ))}
        </View>
      )}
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
      <ProgrammeManage programme={programme} />
    </TrainFrame>
  );
}

/** One day of a programme: its exercises and Start, with its manage control. An archived day shows no Start. */
function DayCard({ programme, day }: { programme: Programme; day: PlanDay }) {
  const router = useRouter();
  const retired = isArchivedDay(day);
  return (
    <Card>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <View style={{ flex: 1 }}>
          <AppText variant="titleMedium">{day.name}</AppText>
        </View>
        {!programme.archived && <DayManage programme={programme} day={day} />}
      </View>
      <AppText tone="muted">
        {formatCount('exerciseCount', day.exercises.length)}
        {day.weekdays.length > 0 && !retired
          ? ` · ${day.weekdays.map((w) => t(weekdayLabelKeys[w]!)).join(', ')}`
          : ''}
      </AppText>
      {day.exercises.map((e) => (
        <ListRow key={e.id} title={e.exercise.name} supporting={prescriptionLine(e)} />
      ))}
      {!programme.archived && !retired && (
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
  );
}
