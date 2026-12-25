import { useRouter } from 'expo-router';
import { View } from 'react-native';
import { formatDate, formatMoney, formatNumber, t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Banner, Card, Header, Screen } from '@/ui';
import { DashboardGate } from '../DashboardGate';
import { useDashboard } from '../dashboard';
import { useGym } from '../GymProvider';

/**
 * O-17: the gym at a glance for the owner and manager: members, visits, collections and open dues. The register
 * coverage is shown with them, so a partial register is never read as the whole gym.
 */
export function ReportsScreen() {
  const { gym, can } = useGym();
  const router = useRouter();
  const { theme } = useTheme();
  const state = useDashboard(true, true);
  const go = (pathname: '/gym/[gymId]/dues' | '/gym/[gymId]/export') =>
    router.push({ pathname, params: { gymId: gym.id } });
  return (
    <Screen>
      <Header title={t('ownReportsTitle')} back />
      <DashboardGate state={state}>
        {(data) => (
          <>
            <AppText tone="muted">{tf('ownReportDate', { date: formatDate(data.date) })}</AppText>
            <View style={{ gap: theme.spacing.md }}>
              <Card>
                <AppText variant="caption" tone="muted">
                  {t('ownReportActive')}
                </AppText>
                <AppText variant="headline">{formatNumber(data.activeMembers)}</AppText>
              </Card>
              <Card>
                <AppText variant="caption" tone="muted">
                  {t('ownReportVisits')}
                </AppText>
                <AppText variant="headline">{formatNumber(data.visitsToday)}</AppText>
              </Card>
              {data.money && (
                <>
                  <Card>
                    <AppText variant="caption" tone="muted">
                      {t('ownCollectedAllTime')}
                    </AppText>
                    <AppText variant="headline">{formatMoney(data.money.collections)}</AppText>
                  </Card>
                  <Card>
                    <AppText variant="caption" tone="muted">
                      {t('ownReportOpenDues')}
                    </AppText>
                    <AppText variant="headline">{formatMoney(data.money.totalDue)}</AppText>
                  </Card>
                </>
              )}
            </View>
            <Banner
              kind={gym.coverage_mode === 'complete' ? 'success' : 'warning'}
              message={t(
                gym.coverage_mode === 'complete' ? 'ownCoverageComplete' : 'ownCoveragePartial',
              )}
            />
          </>
        )}
      </DashboardGate>
      <AppButton
        label={t('ownMoreDues')}
        variant="secondary"
        onPress={() => go('/gym/[gymId]/dues')}
      />
      {can('export.all') && (
        <>
          <AppText tone="muted">{t('ownReportExportHint')}</AppText>
          <AppButton
            label={t('ownMoreExport')}
            variant="outline"
            onPress={() => go('/gym/[gymId]/export')}
          />
        </>
      )}
    </Screen>
  );
}
