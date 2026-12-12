import { useRouter } from 'expo-router';
import { View } from 'react-native';
import { bodyLatest, bodyMovingAverage, localDateAt } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { formatCount, formatDate, t, tf, weightFromKg } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Card, ListRow } from '@/ui';
import { Figure } from './Figure';
import { BODY_FIELDS } from './body-model';
import { fieldName, metricText } from './body-text';
import { useBodyFields } from './use-body-fields';

const routeMetric = (field: string) =>
  (field === 'weight' || field === 'bodyFat' ? field : `measurement:${field}`) as
    | 'weight'
    | 'bodyFat'
    | `measurement:${string}`;

/** I-01 body view: the latest weight and its seven-day mean, then each tracked field's latest value. */
export function ProgressBodyView() {
  const { data, profile } = useMember();
  const { theme } = useTheme();
  const router = useRouter();
  const { value: fields } = useBodyFields(profile.id);
  const today = localDateAt(new Date(), profile.timezone);
  const units = { weightUnit: profile.weightUnit, lengthUnit: profile.lengthUnit };
  const latest = bodyLatest(data.body, 'weight');
  const mean = bodyMovingAverage(data.body, 'weight', today);
  return (
    <View style={{ gap: theme.spacing.lg }}>
      <Card tone="tonal">
        <ListRow title={t('bodyWeight')} onPress={() => router.push('/body/weight')} />
        {latest ? (
          <>
            <Figure
              value={weightFromKg(latest.value, units.weightUnit)}
              unit={units.weightUnit}
              testID="progress-weight-latest"
            />
            <AppText>{tf('todayBodyOn', { date: formatDate(latest.localDate) })}</AppText>
            {mean && (
              <AppText>
                {tf('todayBodyAverage', {
                  value: metricText('weight', mean.value, units),
                  days: formatCount('dayCount', mean.count),
                })}
              </AppText>
            )}
          </>
        ) : (
          <AppText>{t('todayBodyEmpty')}</AppText>
        )}
      </Card>
      <AppButton label={t('addBody')} icon="add" onPress={() => router.push('/body-add')} />
      {BODY_FIELDS.filter((f) => f !== 'weight' && fields.includes(f)).map((field) => {
        const metric = routeMetric(field);
        const value = bodyLatest(data.body, metric);
        return (
          <ListRow
            key={field}
            title={fieldName(field)}
            supporting={value ? formatDate(value.localDate) : t('todayBodyEmpty')}
            {...(value ? { trailingText: metricText(metric, value.value, units) } : {})}
            onPress={() => router.push({ pathname: '/body/[metric]', params: { metric: field } })}
          />
        );
      })}
      <AppButton
        label={t('bodyPhotos')}
        variant="secondary"
        icon="photo_camera"
        onPress={() => router.push('/photos')}
      />
      <AppButton
        label={t('bodyFieldsLink')}
        variant="outline"
        onPress={() => router.push('/body-fields')}
      />
    </View>
  );
}
