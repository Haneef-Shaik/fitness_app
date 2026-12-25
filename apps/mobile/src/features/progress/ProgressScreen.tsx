import { useRouter } from 'expo-router';
import { View } from 'react-native';
import { localDateAt } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { t } from '@/lib/i18n';
import { CachedContent } from '@/states/CachedContent';
import { useTheme } from '@/theme';
import { AppButton, Header, Screen } from '@/ui';
import { cachedState } from './cached-state';
import {
  ProgressGoals,
  ProgressLifts,
  ProgressMeasurements,
  ProgressWeek,
  ProgressWeight,
} from './ProgressSections';

/** I-01 Progress: this week, each lift, body weight and goals at a glance, from the member's own records only. */
export function ProgressScreen() {
  const member = useMember();
  const { theme } = useTheme();
  const router = useRouter();
  const today = localDateAt(new Date(), member.profile.timezone);
  return (
    <Screen>
      <Header title={t('progress')} />
      <CachedContent {...cachedState(member)}>
        <View style={{ gap: theme.spacing.xl }}>
          <ProgressWeek today={today} />
          <ProgressLifts today={today} />
          <ProgressWeight today={today} />
          <ProgressGoals today={today} />
          <AppButton
            label={t('progressAllTrends')}
            icon="monitoring"
            variant="secondary"
            onPress={() => router.push('/analytics')}
          />
          <ProgressMeasurements />
        </View>
      </CachedContent>
    </Screen>
  );
}
