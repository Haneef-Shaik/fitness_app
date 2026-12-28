import { useRouter } from 'expo-router';
import { View } from 'react-native';
import type { Programme } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { formatCount, t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, ListRow, ShapeBadge } from '@/ui';
import { useLocalToday } from '@/features/today/use-local-today';
import { completedSessions } from './history/history-model';
import { SessionRow } from './history/SessionRow';
import { TrainFrame, syncOf } from './parts/TrainFrame';
import { ActionFailure } from './parts/use-action';
import { activeDays } from './programmes/programme-model';
import { StarterList } from './programmes/StarterList';
import { followedPlan, nextPlanned } from './schedule/plan-schedule';
import { PlanCalendarNotice } from './schedule/PlanCalendarNotice';
import { NextWorkoutCard } from './start/NextWorkoutCard';
import { RecoveryCard } from './start/RecoveryCard';
import { activeWorkout } from './start/start-model';
import { useStartDay } from './start/use-start-day';

const RECENT = 3;

/**
 * C-01 Train hub, in the order a member needs it (docs/24, T7): resume what is running, else the next workout of the plan;
 * the plan itself, or the ready-made ones for a member with none; then the places to look things up, each with a line on
 * what it is for, and past workouts.
 */
export function TrainScreen() {
  const { data, operations, profile } = useMember();
  const router = useRouter();
  const { theme } = useTheme();
  const today = useLocalToday(profile.timezone);
  const active = activeWorkout(data.sessions);
  const plan = followedPlan(data.programmes, data.occurrences, today);
  const next = nextPlanned(data.programmes, data.occurrences, today);
  const recent = completedSessions(data.sessions).slice(0, RECENT);
  const section = { gap: theme.spacing.sm };
  return (
    <TrainFrame title={t('train')} back={false}>
      {active ? (
        <RecoveryCard workout={active} />
      ) : (
        next && <NextWorkoutCard next={next} today={today} />
      )}
      {plan ? (
        <>
          <PlanCalendarNotice programme={plan} />
          {!active && <StartAnother quiet={next?.occurrence.date === today} />}
          <PlanRow plan={plan} />
        </>
      ) : (
        <ChoosePlan started={active !== null} />
      )}
      <View style={section}>
        <ListRow
          title={t('trainHubLibrary')}
          supporting={t('trainHubLibraryLine')}
          leading={<ShapeBadge icon="fitness_center" tone="tonal" />}
          onPress={() => router.push('/exercises')}
        />
        <ListRow
          title={t('calendar')}
          supporting={t('trainHubCalendarLine')}
          leading={<ShapeBadge icon="calendar_month" tone="tonal" />}
          onPress={() => router.push('/schedule')}
        />
        <ListRow
          title={t('programmes')}
          supporting={t('trainHubPlansLine')}
          leading={<ShapeBadge icon="edit" tone="tonal" />}
          onPress={() => router.push('/programmes')}
        />
      </View>
      <View style={section}>
        {recent.length > 0 && (
          <AppText variant="titleMedium" accessibilityRole="header">
            {t('trainHubRecent')}
          </AppText>
        )}
        {recent.map((s) => (
          <SessionRow
            key={s.id}
            session={s}
            today={today}
            sync={syncOf(operations, s.id)}
            onPress={() => router.push({ pathname: '/session/[id]', params: { id: s.id } })}
          />
        ))}
        <ListRow
          title={t('workoutHistory')}
          supporting={t('trainHubHistoryLine')}
          leading={<ShapeBadge icon="history" tone="tonal" />}
          onPress={() => router.push('/history')}
        />
      </View>
    </TrainFrame>
  );
}

function PlanRow({ plan }: { plan: Programme }) {
  const router = useRouter();
  const perWeek = activeDays(plan).reduce((n, d) => n + d.weekdays.length, 0);
  return (
    <ListRow
      title={plan.name}
      supporting={
        perWeek > 0
          ? tf('loggerPair', {
              first: t('planYours'),
              second: tf('planEachWeek', { days: formatCount('dayCount', perWeek) }),
            })
          : t('planYours')
      }
      onPress={() => router.push({ pathname: '/programme/[id]', params: { id: plan.id } })}
    />
  );
}

/** With a plan: any workout other than the one offered above. */
function StartAnother({ quiet }: { quiet: boolean }) {
  const router = useRouter();
  return (
    <AppButton
      label={t(quiet ? 'trainStartOther' : 'trainHistoryEmptyAction')}
      variant={quiet ? 'outline' : 'primary'}
      icon="play_arrow"
      onPress={() => router.push('/workout-start')}
    />
  );
}

/** Without a plan: train now, or take a ready-made plan. Neither waits for the other. */
function ChoosePlan({ started }: { started: boolean }) {
  const router = useRouter();
  const { startScratch, busy, failure } = useStartDay();
  return (
    <>
      {!started && (
        <>
          <AppText tone="muted">{t('trainHubEmptyBody')}</AppText>
          <AppButton
            label={t('trainStartNow')}
            icon="play_arrow"
            loading={busy}
            onPress={startScratch}
          />
          <ActionFailure failure={failure} />
        </>
      )}
      <StarterList
        onChosen={(id) => router.push({ pathname: '/programme/[id]', params: { id } })}
      />
      <AppButton
        label={t('createProgramme')}
        variant="outline"
        icon="add"
        onPress={() => router.push('/programme-edit')}
      />
    </>
  );
}
