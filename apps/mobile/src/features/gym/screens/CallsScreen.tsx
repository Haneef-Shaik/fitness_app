import { useCallback, useRef, useState } from 'react';
import { View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import type { RetentionAlert } from '@fitlog/domain';
import { formatNumber, t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppText, Banner, ButtonGroup, Card, Header, Screen, ShapeBadge, StatePanel } from '@/ui';
import { useGym } from '../GymProvider';
import { AbsenceCard, PraiseCard, RenewalCard } from '../calls/CallCards';
import { loadCalls, type TodaysCalls } from '../calls/calls-api';
import { CoverageCard } from '../calls/CoverageCard';
import { OutcomeSheet } from '../calls/OutcomeSheet';
import { PagedList } from '../calls/PagedList';
import { useAlertCommands } from '../calls/use-alert-commands';
import { LoadGate, useLoad } from './use-load';

type Tab = 'renewals' | 'drifting' | 'praise';

function Heading({ children }: { readonly children: string }) {
  return (
    <AppText variant="title" accessibilityRole="header">
      {children}
    </AppText>
  );
}

function Empty({ title }: { readonly title: string }) {
  return <StatePanel kind="empty" title={title} />;
}

function CallsBody({ data, reload }: { data: TodaysCalls; reload: () => void }) {
  const { gym } = useGym();
  const { theme } = useTheme();
  const router = useRouter();
  const { calls, members } = data;
  const { overdueRenewals, absenceHigh, absenceLow, praise } = calls;
  const drifting = absenceHigh.length + absenceLow.length;
  const [chosen, setChosen] = useState<Tab | null>(null);
  const [logging, setLogging] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const commands = useAlertCommands(gym.id);

  // Renewals, then absence, then praise (PRD 15.2): the screen opens on the first list with someone in it.
  const tab: Tab =
    chosen ??
    (overdueRenewals.length
      ? 'renewals'
      : drifting
        ? 'drifting'
        : praise.length
          ? 'praise'
          : 'renewals');
  const people = new Set(
    [...overdueRenewals, ...absenceHigh, ...absenceLow, ...praise].map((entry) => entry.memberId),
  ).size;
  const loggingAlert = [...absenceHigh, ...absenceLow].find((alert) => alert.id === logging);

  const openMember = (memberId: string) =>
    router.push({ pathname: '/gym/[gymId]/member', params: { gymId: gym.id, memberId } });

  async function run(request: Parameters<typeof commands.send>[0]) {
    setSaved(false);
    if (await commands.send(request)) reload();
  }

  const actions = (alert: RetentionAlert) => ({
    busy: commands.busy,
    onSnooze: () => {
      void run({ kind: 'alert.snooze', payload: { alertId: alert.id, days: 7 } });
    },
    onClose: () => {
      void run({ kind: 'alert.resolve', payload: { alertId: alert.id } });
    },
    onOpenMember: () => openMember(alert.memberId),
  });

  const absenceCard = (alert: RetentionAlert) => (
    <AbsenceCard
      key={alert.id}
      alert={alert}
      member={members.get(alert.memberId)}
      onLog={() => {
        setSaved(false);
        commands.clearProblem();
        setLogging(alert.id);
      }}
      {...actions(alert)}
    />
  );

  const segment = (key: Tab, label: string) => ({
    key,
    label,
    selected: tab === key,
    onPress: () => setChosen(key),
  });

  return (
    <>
      <Card tone="accent" radius="hero">
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md }}>
          <ShapeBadge icon="notifications" shape="cookie12" tone="neutral" />
          <AppText variant="titleLarge" style={{ flex: 1, color: theme.colors.onPrimaryContainer }}>
            {tf('gymCallsToFollowUp', { count: formatNumber(people) })}
          </AppText>
        </View>
      </Card>
      <ButtonGroup
        label={t('gymCallsTabsLabel')}
        selection="single"
        items={[
          segment(
            'renewals',
            tf('gymCallsTabRenewals', { count: formatNumber(overdueRenewals.length) }),
          ),
          segment('drifting', tf('gymCallsTabDrifting', { count: formatNumber(drifting) })),
          segment('praise', tf('gymCallsTabPraise', { count: formatNumber(praise.length) })),
        ]}
      />
      {saved && <Banner kind="success" message={t('gymCallsSaved')} />}
      {!loggingAlert && commands.problem && <Banner kind="error" message={t(commands.problem)} />}
      {tab === 'renewals' &&
        (overdueRenewals.length === 0 ? (
          <Empty title={t('gymCallsRenewalsEmpty')} />
        ) : (
          <PagedList
            items={overdueRenewals}
            render={(renewal) => (
              <RenewalCard
                key={renewal.membershipId}
                renewal={renewal}
                member={members.get(renewal.memberId)}
                onOpenMember={() => openMember(renewal.memberId)}
              />
            )}
          />
        ))}
      {tab === 'drifting' && (
        <>
          {calls.coverage.mode === 'partial' && (
            <AppText tone="muted">{t('gymCallsPartialGym')}</AppText>
          )}
          {drifting === 0 && <Empty title={t('gymCallsDriftingEmpty')} />}
          {absenceHigh.length > 0 && (
            <>
              <Heading>{t('gymCallsHigh')}</Heading>
              <PagedList items={absenceHigh} render={absenceCard} />
            </>
          )}
          {absenceLow.length > 0 && (
            <>
              <Heading>{t('gymCallsLow')}</Heading>
              <PagedList items={absenceLow} render={absenceCard} />
            </>
          )}
          {calls.coverage.mode === 'complete' && calls.coverage.days.length > 0 && (
            <CoverageCard
              days={calls.coverage.days}
              busy={commands.busy}
              onMark={(date, state) => {
                void run({ kind: 'coverage.mark', payload: { date, state } });
              }}
            />
          )}
        </>
      )}
      {tab === 'praise' &&
        (praise.length === 0 ? (
          <Empty title={t('gymCallsPraiseEmpty')} />
        ) : (
          <PagedList
            items={praise}
            render={(alert) => (
              <PraiseCard
                key={alert.id}
                alert={alert}
                member={members.get(alert.memberId)}
                {...actions(alert)}
              />
            )}
          />
        ))}
      {loggingAlert && (
        <OutcomeSheet
          key={loggingAlert.id}
          alert={loggingAlert}
          member={members.get(loggingAlert.memberId)}
          captureComplete={
            calls.coverage.mode === 'complete' && loggingAlert.coverageGaps.length === 0
          }
          busy={commands.busy}
          problem={commands.problem}
          onDismiss={() => {
            commands.clearProblem();
            setLogging(null);
          }}
          onSave={(payload) => {
            void commands.send({ kind: 'alert.outcome', payload }).then((done) => {
              if (!done) return;
              setLogging(null);
              setSaved(true);
              reload();
            });
          }}
        />
      )}
    </>
  );
}

function CallsList() {
  const { gym } = useGym();
  const { state, reload } = useLoad(() => loadCalls(gym.id), [gym.id]);
  // Coming back to the screen reads the lists again; the first focus is the load that is already running.
  const focused = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (focused.current) reload();
      focused.current = true;
    }, [reload]),
  );
  return (
    <LoadGate state={state} onRetry={reload}>
      {(data) => <CallsBody data={data} reload={reload} />}
    </LoadGate>
  );
}

/** O-14, today's calls (G20.app): overdue renewals, members drifting and praise, for the owner and managers. */
export function CallsScreen() {
  const { can } = useGym();
  return (
    <Screen>
      <Header title={t('gymCallsTitle')} back />
      {can('retention.follow_up') ? (
        <>
          <AppText variant="caption" tone="muted">
            {t('gymCallsOpenNote')}
          </AppText>
          <CallsList />
        </>
      ) : (
        <StatePanel kind="unauthorized" title={t('gymUnavailableTitle')} />
      )}
    </Screen>
  );
}
