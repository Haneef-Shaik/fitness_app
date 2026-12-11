import { useRouter } from 'expo-router';
import { View } from 'react-native';
import { trainingRecords } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { formatMeasure, t } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Card } from '@/ui';

/** I-01 strength view (replaced by the analytics step). */
export function ProgressStrengthView() {
  const { data } = useMember();
  const { theme } = useTheme();
  const router = useRouter();
  const records = trainingRecords(data.sessions);
  return (
    <View style={{ gap: theme.spacing.lg }}>
      {records.map((r) => (
        <Card key={`${r.exerciseId}:${r.exerciseVersion}:${r.loadBasis}`}>
          <AppText variant="title">{r.name}</AppText>
          <AppText>{formatMeasure(r.e1rm?.e1rmKg ?? null, 'kg')}</AppText>
        </Card>
      ))}
      {!records.length && (
        <Card>
          <AppText variant="title">{t('noRecords')}</AppText>
          <AppText tone="muted">{t('noRecordsBody')}</AppText>
        </Card>
      )}
      <AppButton
        label={t('workoutHistory')}
        variant="secondary"
        onPress={() => router.push('/history')}
      />
    </View>
  );
}

export function ProgressHabitsView() {
  return null;
}
