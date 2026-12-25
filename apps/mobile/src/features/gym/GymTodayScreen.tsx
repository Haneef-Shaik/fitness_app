import { useRouter } from 'expo-router';
import { Pressable, View } from 'react-native';
import { formatDate, formatNumber, t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Card, Header, ListRow, Screen, ShapeBadge } from '@/ui';
import { DashboardGate } from './DashboardGate';
import { useDashboard, type Dashboard } from './dashboard';
import { useGym } from './GymProvider';
import { inr } from './hooks';
import { PaymentRows } from './PaymentRows';
import { roleLabelKey } from './roles';
import { SetupSteps } from './today/SetupSteps';
import { useGymOpen } from './use-gym-open';

const RECENT = 3;

/** A total that opens the list behind it. */
function Stat(props: {
  readonly label: string;
  readonly value: string;
  readonly onPress: () => void;
}) {
  const { theme } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${props.label}, ${props.value}`}
      onPress={props.onPress}
      style={({ pressed }) => ({
        // As wide as its figure: a long amount takes a row of its own instead of breaking in two.
        flexGrow: 1,
        flexBasis: 'auto',
        maxWidth: '100%',
        minWidth: theme.dimensions.summaryMinWidth,
        opacity: pressed ? 0.8 : 1,
      })}
    >
      <Card>
        <AppText variant="caption" tone="muted">
          {props.label}
        </AppText>
        <AppText variant="headline">{props.value}</AppText>
      </Card>
    </Pressable>
  );
}

/** The jobs done at the desk all day, one tap from the first screen. */
function DeskActions() {
  const { can } = useGym();
  const open = useGymOpen();
  return (
    <>
      {can('visit.mark') && (
        <AppButton label={t('markVisit')} onPress={() => open.screen('mark-visit')} />
      )}
      {can('payment.record') && (
        <AppButton
          label={t('recordPayment')}
          variant="secondary"
          onPress={() => open.screen('payment')}
        />
      )}
      {can('member.create') && (
        <AppButton label={t('addMember')} variant="secondary" onPress={open.newMember} />
      )}
    </>
  );
}

function TodayContent({ data }: { data: Dashboard }) {
  const { plans, can } = useGym();
  const open = useGymOpen();
  const { theme } = useTheme();
  // Money is a report (PRD 9): shown only to a role that may read it, and only when the server sent it.
  const money = can('report.view') ? data.money : null;
  const settingUp =
    can('plan.manage') &&
    money !== null &&
    (plans.every((p) => p.archived) || money.recentPayments.length === 0);
  return (
    <>
      {settingUp ? (
        <SetupSteps data={data}>
          <DeskActions />
        </SetupSteps>
      ) : (
        <DeskActions />
      )}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.md }}>
        <Stat
          label={t('visitsToday')}
          value={formatNumber(data.visitsToday)}
          onPress={() => open.screen('visits')}
        />
        <Stat
          label={t('activeRegister')}
          value={formatNumber(data.activeMembers)}
          onPress={() => open.screen('members')}
        />
        {money && (
          <>
            <Stat
              label={t('dues')}
              value={inr(money.totalDue)}
              onPress={() => open.screen('dues')}
            />
            <Stat
              label={t('ownCollectedAllTime')}
              value={inr(money.collections)}
              onPress={() => open.screen('reports')}
            />
          </>
        )}
      </View>
      {!money && <AppText tone="muted">{t('frontDeskTodayNote')}</AppText>}
      {can('retention.follow_up') && (
        <ListRow
          leading={<ShapeBadge icon="notifications" shape="clover4" />}
          title={t('gymCallsEntry')}
          supporting={t('gymCallsEntryBody')}
          onPress={() => open.screen('calls')}
        />
      )}
      {money && money.recentPayments.length > 0 && (
        <>
          <AppText variant="title">{t('deskRecentPayments')}</AppText>
          <PaymentRows payments={money.recentPayments.slice(0, RECENT)} />
        </>
      )}
    </>
  );
}

/** O-02: what the gym needs today. The desk's jobs first, then the figures, each opening the list it counts. */
export function GymTodayScreen() {
  const { gym, role, can } = useGym();
  const router = useRouter();
  const state = useDashboard(true, can('report.view'));
  return (
    <Screen>
      <Header title={gym.name} action={t('workspaces')} onAction={() => router.push('/gyms')} />
      <AppText tone="muted" variant="caption">
        {state.data
          ? tf('roleAndDate', { role: t(roleLabelKey(role)), date: formatDate(state.data.date) })
          : t(roleLabelKey(role))}
      </AppText>
      {/* With no figures the desk still works: marking a visit and taking money do not wait for them. */}
      {!state.data && <DeskActions />}
      <DashboardGate state={state}>{(data) => <TodayContent data={data} />}</DashboardGate>
    </Screen>
  );
}
