import { useRouter } from 'expo-router';
import { formatMoney, t } from '@/lib/i18n';
import { AppButton, AppText, Card, Header, Screen } from '@/ui';
import { DashboardGate } from './DashboardGate';
import { useDashboard, type Dashboard } from './dashboard';
import { useGym } from './GymProvider';
import { paymentMethodLabel } from './payment-method';

const whole = { wholeUnits: true } as const;

function MoneyReport({ money }: { money: NonNullable<Dashboard['money']> }) {
  const { gym } = useGym();
  const router = useRouter();
  return (
    <>
      <Card>
        <AppText variant="label">{t('dues')}</AppText>
        <AppText variant="number">{formatMoney(money.totalDue, whole)}</AppText>
        <AppText tone="muted">
          {t('ownCollectedAllTime')}: {formatMoney(money.collections, whole)}
        </AppText>
      </Card>
      {money.recentPayments.map((p) => (
        <Card key={p.id}>
          <AppText variant="title">{p.name}</AppText>
          <AppText>
            {formatMoney(p.amount_paise, whole)} · {paymentMethodLabel(p.method)}
          </AppText>
          <AppButton
            label={t('receipts')}
            variant="secondary"
            onPress={() =>
              router.push({
                pathname: '/gym/[gymId]/member',
                params: { gymId: gym.id, memberId: p.member_id },
              })
            }
          />
        </Card>
      ))}
    </>
  );
}

/**
 * Money. Owner and manager read the dues and collections report; front desk records received payments and
 * sees receipts (PRD 9) but is shown no totals, so the report is absent for it, not greyed out.
 */
export function GymMoneyScreen() {
  const { gym, can } = useGym();
  const router = useRouter();
  const canReport = can('report.view');
  // Front desk is shown no report, so it does not ask for one.
  const state = useDashboard(canReport, true);
  return (
    <Screen>
      <Header title={t('money')} />
      {canReport ? (
        <DashboardGate state={state}>
          {(data) => (data.money ? <MoneyReport money={data.money} /> : null)}
        </DashboardGate>
      ) : (
        <AppText tone="muted">{t('frontDeskMoneyNote')}</AppText>
      )}
      {canReport && (
        <>
          <AppButton
            label={t('ownMoreDues')}
            variant="secondary"
            onPress={() =>
              router.push({ pathname: '/gym/[gymId]/dues', params: { gymId: gym.id } })
            }
          />
          <AppButton
            label={t('ownMoreReports')}
            variant="secondary"
            onPress={() =>
              router.push({ pathname: '/gym/[gymId]/reports', params: { gymId: gym.id } })
            }
          />
        </>
      )}
      {can('payment.record') && (
        <AppButton
          label={t('ownMoreReconcile')}
          variant="outline"
          onPress={() =>
            router.push({ pathname: '/gym/[gymId]/reconcile', params: { gymId: gym.id } })
          }
        />
      )}
      {can('payment.record') && (
        <AppButton
          label={t('recordPayment')}
          onPress={() =>
            router.push({ pathname: '/gym/[gymId]/members', params: { gymId: gym.id } })
          }
        />
      )}
    </Screen>
  );
}
