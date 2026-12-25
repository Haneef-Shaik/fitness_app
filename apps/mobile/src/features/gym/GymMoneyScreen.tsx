import { Pressable } from 'react-native';
import { t } from '@/lib/i18n';
import { AppButton, AppText, Card, Header, ListRow, Screen, StatePanel } from '@/ui';
import { DashboardGate } from './DashboardGate';
import { useDashboard, type Dashboard } from './dashboard';
import { useGym } from './GymProvider';
import { inr } from './hooks';
import { PaymentRows } from './PaymentRows';
import { useGymOpen } from './use-gym-open';

function MoneyReport({ money }: { money: NonNullable<Dashboard['money']> }) {
  const open = useGymOpen();
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${t('dues')}, ${inr(money.totalDue)}`}
        onPress={() => open.screen('dues')}
        style={({ pressed }) => ({ opacity: pressed ? 0.8 : 1 })}
      >
        <Card tone="tonal" radius="hero">
          <AppText variant="label">{t('dues')}</AppText>
          <AppText variant="number">{inr(money.totalDue)}</AppText>
          <AppText>
            {t('ownCollectedAllTime')}: {inr(money.collections)}
          </AppText>
        </Card>
      </Pressable>
      <AppText variant="title">{t('deskRecentPayments')}</AppText>
      {money.recentPayments.length === 0 ? (
        <StatePanel kind="empty" title={t('deskNoPayments')} />
      ) : (
        <PaymentRows payments={money.recentPayments} />
      )}
    </>
  );
}

/**
 * Money. Taking a payment comes first, for every role that may. Owner and manager read the dues and collections report under
 * it; front desk records received payments and sees receipts (PRD 9) but is shown no totals, so the report is absent for it, not
 * greyed out.
 */
export function GymMoneyScreen() {
  const { can } = useGym();
  const open = useGymOpen();
  const canReport = can('report.view');
  // Front desk is shown no report, so it does not ask for one.
  const state = useDashboard(canReport, true);
  return (
    <Screen>
      <Header title={t('money')} />
      {can('payment.record') && (
        <AppButton label={t('recordPayment')} onPress={() => open.screen('payment')} />
      )}
      {canReport ? (
        <DashboardGate state={state}>
          {(data) => (data.money ? <MoneyReport money={data.money} /> : null)}
        </DashboardGate>
      ) : (
        <AppText tone="muted">{t('frontDeskMoneyNote')}</AppText>
      )}
      {canReport && <ListRow title={t('ownMoreReports')} onPress={() => open.screen('reports')} />}
      {can('payment.record') && (
        <ListRow title={t('ownMoreReconcile')} onPress={() => open.screen('reconcile')} />
      )}
    </Screen>
  );
}
