import { useRouter } from 'expo-router';
import { View } from 'react-native';
import { effectiveStatus, localDateAt } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { formatDate, t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Card, ListRow, StatePanel } from '@/ui';
import { completedSessions } from './history/history-model';
import { SessionRow } from './history/SessionRow';
import { Ink } from './parts/Ink';
import { TrainFrame, syncOf } from './parts/TrainFrame';
import { RecoveryCard } from './start/RecoveryCard';
import { StarterList } from './programmes/StarterList';
import { activeWorkout } from './start/start-model';

/** C-01 Train hub: resume what is running, else today's planned day; then programmes, the library, the schedule and history. */
export function TrainScreen() {
  const { data, operations, profile } = useMember();
  const router = useRouter();
  const { theme } = useTheme();
  const active = activeWorkout(data.sessions);
  const today = localDateAt(new Date(), profile.timezone);
  const current = data.programmes.find((p) => p.current && !p.archived);
  const next = data.occurrences
    .filter(
      (o) =>
        o.programmeId === current?.id && o.sessionId === null && o.date <= today && o.date >= today,
    )
    .filter((o) => effectiveStatus(o, today) === 'pending')
    .map((o) => ({ occurrence: o, day: current?.days.find((d) => d.id === o.dayId) }))
    .find((x) => x.day);
  const recent = completedSessions(data.sessions).slice(0, 3);
  const noProgramme = !data.programmes.some((p) => !p.archived);
  const empty = noProgramme && recent.length === 0 && !active;
  return (
    <TrainFrame
      title={t('train')}
      back={false}
      action={t('history')}
      onAction={() => router.push('/history')}
    >
      {active && <RecoveryCard workout={active} />}
      {!active && next?.day && (
        <Card tone="accent" radius="hero">
          <Ink on="accent" variant="label">
            {t('trainHubNextUp')}
          </Ink>
          <Ink on="accent" variant="headline">
            {next.day.name}
          </Ink>
          <Ink on="accent">{formatDate(next.occurrence.date, 'weekdayDayMonth')}</Ink>
          <AppButton
            label={tf('trainHubStartDay', { name: next.day.name })}
            icon="play_arrow"
            size="logger"
            onPress={() =>
              router.push({
                pathname: '/workout-start',
                params: { occurrenceId: next.occurrence.id },
              })
            }
          />
        </Card>
      )}
      {empty ? (
        <StatePanel
          kind="empty"
          title={t('trainHubEmptyTitle')}
          body={t('trainHubEmptyBody')}
          action={{
            label: t('trainHistoryEmptyAction'),
            onPress: () => router.push('/workout-start'),
          }}
          secondaryAction={{
            label: t('newProgramme'),
            onPress: () => router.push('/programme-edit'),
          }}
        />
      ) : (
        !active &&
        !next && (
          <AppButton
            label={t('trainHistoryEmptyAction')}
            onPress={() => router.push('/workout-start')}
          />
        )
      )}
      {noProgramme && (
        <StarterList
          onChosen={(id) => router.push({ pathname: '/programme/[id]', params: { id } })}
        />
      )}
      <View style={{ gap: theme.spacing.sm }}>
        <ListRow title={t('programmes')} onPress={() => router.push('/programmes')} />
        <ListRow title={t('trainHubLibrary')} onPress={() => router.push('/exercises')} />
        <ListRow title={t('calendar')} onPress={() => router.push('/schedule')} />
        <ListRow title={t('workoutHistory')} onPress={() => router.push('/history')} />
      </View>
      {recent.length > 0 && (
        <View style={{ gap: theme.spacing.sm }}>
          <AppText variant="titleMedium" accessibilityRole="header">
            {t('trainHubRecent')}
          </AppText>
          {recent.map((s) => (
            <SessionRow
              key={s.id}
              session={s}
              sync={syncOf(operations, s.id)}
              onPress={() => router.push({ pathname: '/session/[id]', params: { id: s.id } })}
            />
          ))}
        </View>
      )}
    </TrainFrame>
  );
}
