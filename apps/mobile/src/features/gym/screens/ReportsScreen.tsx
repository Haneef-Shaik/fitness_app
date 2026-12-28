import { useRouter } from 'expo-router';
import { formatDate, formatNumber, t, tf } from '@/lib/i18n';
import { AppButton, AppText, Header, Screen } from '@/ui';
import { DashboardGate } from '../DashboardGate';
import { useDashboard } from '../dashboard';
import { useGym } from '../GymProvider';
import { inr } from '../hooks';
import { useGymOpen } from '../use-gym-open';
import { StatTile, StatTiles } from '../StatTile';

/**
 * O-17: the gym at a glance for the owner and manager: members, visits, collections and open dues. Whether every
 * visit is recorded is said with them, so a low count is never read as an empty gym.
 */
export function ReportsScreen() {
  const { gym, can } = useGym();
  const router = useRouter();
  const open = useGymOpen();
  const state = useDashboard(true, true);
  return (
    <Screen>
      <Header title={t('ownReportsTitle')} back />
      <DashboardGate state={state}>
        {(data) => (
          <>
            <AppText tone="muted">{tf('ownReportDate', { date: formatDate(data.date) })}</AppText>
            <StatTiles>
              <StatTile
                label={t('ownReportVisits')}
                value={formatNumber(data.visitsToday)}
                onPress={() => open.screen('visits')}
              />
              <StatTile
                label={t('ownReportActive')}
                value={formatNumber(data.activeMembers)}
                onPress={() => open.screen('members')}
              />
              {data.money && (
                <>
                  <StatTile
                    label={t('ownReportOpenDues')}
                    value={inr(data.money.totalDue)}
                    onPress={() => open.screen('dues')}
                  />
                  <StatTile label={t('ownCollectedAllTime')} value={inr(data.money.collections)} />
                </>
              )}
            </StatTiles>
            <AppText tone="muted">
              {t(
                gym.coverage_mode === 'complete'
                  ? 'ownReportVisitsComplete'
                  : 'ownReportVisitsPartial',
              )}
            </AppText>
          </>
        )}
      </DashboardGate>
      {can('export.all') && (
        <>
          <AppText tone="muted">{t('ownReportExportHint')}</AppText>
          <AppButton
            label={t('ownMoreExport')}
            variant="outline"
            onPress={() =>
              router.push({ pathname: '/gym/[gymId]/export', params: { gymId: gym.id } })
            }
          />
        </>
      )}
    </Screen>
  );
}
