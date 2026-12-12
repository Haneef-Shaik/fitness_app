import { useRouter } from 'expo-router';
import { View } from 'react-native';
import {
  addDays,
  adherence,
  localDateAt,
  trainingRecords,
  trainingSummary,
  weekStart,
} from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { formatMeasure, formatNumber, t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Card, ListRow } from '@/ui';
import { adherenceText } from './AnalyticsScreen';

/** I-01 strength: each lift's current best e1RM (or load), from live history only, and the way into analytics. */
export function ProgressStrengthView() {
  const { data } = useMember();
  const { theme } = useTheme();
  const router = useRouter();
  const records = trainingRecords(data.sessions);
  return (
    <View style={{ gap: theme.spacing.md }}>
      {records.map((r) => (
        <ListRow
          key={`${r.exerciseId}:${r.exerciseVersion}`}
          title={r.name}
          supporting={
            r.e1rm
              ? tf('recordE1rm', { value: formatMeasure(r.e1rm.e1rmKg, 'kg') })
              : r.maxLoad
                ? tf('recordMaxLoad', { value: formatMeasure(r.maxLoad.loadKg, 'kg') })
                : ''
          }
        />
      ))}
      {!records.length && (
        <Card>
          <AppText variant="title">{t('noRecords')}</AppText>
          <AppText tone="muted">{t('noRecordsBody')}</AppText>
        </Card>
      )}
      <AppButton
        label={t('analyticsTitle')}
        icon="monitoring"
        onPress={() => router.push('/analytics')}
      />
      <AppButton
        label={t('workoutHistory')}
        variant="secondary"
        onPress={() => router.push('/history')}
      />
    </View>
  );
}

/** I-01 habits: sessions this week and plan adherence over 30 days; nothing due is Not scheduled. */
export function ProgressHabitsView() {
  const { data, profile } = useMember();
  const { theme } = useTheme();
  const today = localDateAt(new Date(), profile.timezone);
  const week = trainingSummary(data.sessions, { from: weekStart(today), to: today });
  const plan = adherence(data.occurrences, today, { from: addDays(today, -29), to: today });
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}>
      <Card style={{ flex: 1, minWidth: 150 }}>
        <AppText variant="label" tone="muted">
          {t('habitsWeek')}
        </AppText>
        <AppText variant="number" testID="habits-week">
          {formatNumber(week.sessions)}
        </AppText>
      </Card>
      <Card style={{ flex: 1, minWidth: 150 }}>
        <AppText variant="label" tone="muted">
          {t('habitsAdherence')}
        </AppText>
        <AppText variant="title" testID="habits-adherence">
          {adherenceText(plan)}
        </AppText>
      </Card>
    </View>
  );
}
