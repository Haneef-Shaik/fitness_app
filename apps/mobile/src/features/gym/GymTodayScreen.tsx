import { Pressable, View } from 'react-native';
import { useRouter } from 'expo-router';
import { formatDateTime, formatDate, formatMoney, formatNumber, t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Card, Header, Screen, ShapeBadge } from '@/ui';
import { DashboardGate } from './DashboardGate';
import { useDashboard, type Dashboard, type RecentPayment } from './dashboard';
import { useGym } from './GymProvider';
import { paymentMethodLabel } from './payment-method';
import { roleLabelKey } from './roles';

function Stat({ label, value }: { label: string; value: string }) {
  const { theme } = useTheme();
  return (
    <Card style={{ flex: 1, minWidth: theme.dimensions.summaryMinWidth }}>
      <AppText variant="caption" tone="muted">
        {label}
      </AppText>
      <AppText variant="headline">{value}</AppText>
    </Card>
  );
}

function PaymentRow({ payment, onOpen }: { payment: RecentPayment; onOpen: () => void }) {
  const { gym } = useGym();
  return (
    <Pressable accessibilityRole="button" onPress={onOpen}>
      <Card>
        <AppText variant="label">{payment.name}</AppText>
        <AppText>{formatMoney(payment.amount_paise, { wholeUnits: true })}</AppText>
        <AppText tone="muted" variant="caption">
          {paymentMethodLabel(payment.method)} · {formatDateTime(payment.received_at, gym.timezone)}
        </AppText>
      </Card>
    </Pressable>
  );
}

function TodayContent({ data }: { data: Dashboard }) {
  const { gym, can } = useGym();
  const router = useRouter();
  const { theme } = useTheme();
  const openMember = (memberId: string) =>
    router.push({ pathname: '/gym/[gymId]/member', params: { gymId: gym.id, memberId } });
  // Money is a report (PRD 9): shown only to a role that may read it, and only when the server sent it.
  const money = can('report.view') ? data.money : null;
  return (
    <>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.md }}>
        {money && (
          <Stat label={t('dues')} value={formatMoney(money.totalDue, { wholeUnits: true })} />
        )}
        <Stat label={t('visitsToday')} value={formatNumber(data.visitsToday)} />
        <Stat label={t('activeRegister')} value={formatNumber(data.activeMembers)} />
        {money && (
          <Stat
            label={t('ownCollectedAllTime')}
            value={formatMoney(money.collections, { wholeUnits: true })}
          />
        )}
      </View>
      {!money && <AppText tone="muted">{t('frontDeskTodayNote')}</AppText>}
      {money && money.recentPayments.length > 0 && (
        <>
          <AppText variant="title">{t('receipts')}</AppText>
          {money.recentPayments.map((p) => (
            <PaymentRow key={p.id} payment={p} onOpen={() => openMember(p.member_id)} />
          ))}
        </>
      )}
    </>
  );
}

export function GymTodayScreen() {
  const { gym, role, can } = useGym();
  const router = useRouter();
  const { theme } = useTheme();
  const state = useDashboard(true, can('report.view'));
  return (
    <Screen>
      <Header title={gym.name} action={t('workspaces')} onAction={() => router.push('/gyms')} />
      <AppText tone="muted" variant="caption">
        {state.data
          ? tf('roleAndDate', { role: t(roleLabelKey(role)), date: formatDate(state.data.date) })
          : t(roleLabelKey(role))}
      </AppText>
      {can('retention.follow_up') && (
        <Card tone="tonal">
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md }}>
            <ShapeBadge icon="notifications" shape="clover4" />
            <AppText style={{ flex: 1 }}>{t('gymCallsEntryBody')}</AppText>
          </View>
          <AppButton
            label={t('gymCallsEntry')}
            onPress={() =>
              router.push({ pathname: '/gym/[gymId]/calls', params: { gymId: gym.id } })
            }
          />
        </Card>
      )}
      <DashboardGate state={state}>{(data) => <TodayContent data={data} />}</DashboardGate>
      <AppButton
        label={t('members')}
        onPress={() => router.push({ pathname: '/gym/[gymId]/members', params: { gymId: gym.id } })}
      />
    </Screen>
  );
}
