import { useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { View } from 'react-native';
import * as Crypto from 'expo-crypto';
import { addDays, localDateAt } from '@fitlog/domain';
import { gymCommand, loadGymAccount, type GymAccount } from '@/data/gym-api';
import { useDraft } from '@/data/useDraft';
import { formatDate, formatMoney, t, tf } from '@/lib/i18n';
import type { CopyKey } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Banner, Card, Choice, Field, Header, Screen, StatePanel } from '@/ui';
import { useGym } from '../GymProvider';
import { DayField } from '../member/DayField';
import { pauseText, planEnd, planOption } from '../plans/plan-words';
import { commandErrorKey, isSavedBefore, readAgain } from './command-error';
import { defaultRenewalStart, overlapping, renewalTarget } from './renewal';
import { SavedBefore } from './SavedBefore';
import { LoadGate, useLoad } from './use-load';

type Mode = 'start' | 'renew' | 'request';
const WORDS = {
  start: { title: 'issueMembership', send: 'issueMembership' },
  renew: { title: 'ownRenewTitle', send: 'ownMembersRenew' },
  request: { title: 'ownRequestTitle', send: 'ownRequestSend' },
} as const satisfies Record<Mode, { title: CopyKey; send: CopyKey }>;

/**
 * Starts or renews a membership (O-08). The owner or manager issues it. Front desk prepares a REQUEST instead
 * (`membership.request`): a request is not a charge or an activation, and only an owner or manager approves it (PRD 9, AC43).
 * All three are this form; the route's action decides who ever sees which.
 */
export function MembershipFormScreen({ mode }: { readonly mode: Mode }) {
  const { memberId = '' } = useLocalSearchParams<{ memberId: string }>();
  const { gym } = useGym();
  const { state, reload } = useLoad(() => loadGymAccount(gym.id, memberId), [gym.id, memberId]);
  const first = state.status === 'ready' && renewalTarget(state.data.memberships) === null;
  return (
    <Screen>
      <Header
        title={t(mode === 'request' && first ? 'deskAskMembership' : WORDS[mode].title)}
        back
      />
      <LoadGate state={state} onRetry={reload}>
        {(account) => <MembershipForm account={account} mode={mode} reload={reload} />}
      </LoadGate>
    </Screen>
  );
}

function MembershipForm(props: {
  readonly account: GymAccount;
  readonly mode: Mode;
  readonly reload: () => void;
}) {
  const { account, mode, reload } = props;
  const { gym, plans, refresh } = useGym();
  const router = useRouter();
  const memberId = account.member.id;
  const today = localDateAt(new Date(), gym.timezone);
  // One operation for one membership, kept with the draft: a send that got no answer is safe to press again, even after a restart.
  const draft = useDraft(`gym:${gym.id}:membership:${mode}:${memberId}`, {
    record: Crypto.randomUUID(),
    operation: Crypto.randomUUID(),
    planId: '',
    startsOn: '',
    reason: '',
  });
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [savedBefore, setSavedBefore] = useState(false);
  const [problem, setProblem] = useState<CopyKey | null>(null);
  const target = renewalTarget(account.memberships);
  // The gym's records only take a renewal of a running membership from the day it ends, so there is no date to choose.
  const fixedStart = mode !== 'start' && target !== null && target.ends_on >= today;
  const start = fixedStart
    ? target.ends_on
    : draft.value.startsOn || defaultRenewalStart(target, today);
  const onSale = plans.filter((p) => !p.archived);
  // A gym that sells one plan has nothing to choose.
  const plan =
    onSale.find((p) => p.id === draft.value.planId) ??
    (onSale.length === 1 ? onSale[0] : undefined);
  const end = plan ? planEnd(plan, start) : null;
  const taken = end === null ? undefined : overlapping(account.memberships, start, end);
  const set = (patch: Partial<typeof draft.value>) => draft.setValue((d) => ({ ...d, ...patch }));

  async function send() {
    if (!plan || busy) return;
    setBusy(true);
    setProblem(null);
    const { record, operation, reason } = draft.value;
    const term = {
      memberId,
      planId: plan.id,
      planVersion: plan.version,
      startsOn: start,
      ...(mode !== 'start' && target ? { renewalOf: target.id } : {}),
    };
    try {
      if (mode === 'request') {
        const type = target ? 'membership.renew' : 'membership.issue';
        const request = { ...term, requestId: record, type, reason: reason.trim() };
        await gymCommand(gym.id, 'request.prepare', request, operation);
        setSent(true);
      } else {
        const issue = {
          ...term,
          membershipId: record,
          expectedRevision: account.member.revision,
        };
        await gymCommand(gym.id, 'membership.issue', issue, operation);
      }
      await draft.clear();
      if (mode !== 'request') router.back();
    } catch (error) {
      if (isSavedBefore(error)) {
        await draft.clear();
        return setSavedBefore(true);
      }
      const key = commandErrorKey(error);
      if (key !== 'ownErrChanged') return setProblem(key);
      // The member or the plan changed elsewhere: both are read again, so the next try names the ones that are there now.
      reload();
      setProblem((await readAgain(refresh)) ? 'deskChangedUpdated' : key);
    } finally {
      setBusy(false);
    }
  }

  if (savedBefore)
    return (
      <SavedBefore
        label={t('deskSavedSeeMember')}
        onOpen={() =>
          router.replace({
            pathname: '/gym/[gymId]/member',
            params: { gymId: gym.id, memberId },
          })
        }
      />
    );
  if (sent) return <RequestSent memberId={memberId} />;
  return (
    <>
      <AppText variant="title">{`${account.member.name} · #${account.member.number}`}</AppText>
      <AppText tone="muted">
        {t(mode === 'request' ? 'ownRequestHint' : 'membershipReviewHint')}
      </AppText>
      {mode !== 'start' && (
        <AppText tone="muted">
          {fixedStart
            ? tf('deskStartsFixed', { date: formatDate(start) })
            : target
              ? tf('cardMembershipEnded', { date: formatDate(addDays(target.ends_on, -1)) })
              : t('ownRenewNone')}
        </AppText>
      )}
      <PlanChoices selected={plan?.id ?? ''} onSelect={(planId) => set({ planId })} />
      {!fixedStart && (
        <DayField
          label={t('startsOn')}
          value={start}
          onChange={(startsOn) => set({ startsOn })}
          today={today}
        />
      )}
      {taken && (
        <Banner
          kind="warning"
          message={tf('deskDatesTaken', {
            start: formatDate(taken.starts_on),
            end: formatDate(addDays(taken.ends_on, -1)),
          })}
        />
      )}
      {plan && end !== null && !taken && (
        <Card tone="tonal">
          <AppText variant="title">
            {tf('ownValidThrough', { date: formatDate(addDays(end, -1)) })}
          </AppText>
          <AppText>{`${t('fee')}: ${formatMoney(plan.fee_paise, { wholeUnits: true })}`}</AppText>
          <AppText>{pauseText(plan.freeze_days)}</AppText>
        </Card>
      )}
      {mode === 'request' && (
        <Field
          label={t('ownRequestReason')}
          value={draft.value.reason}
          onChangeText={(reason) => set({ reason })}
          multiline
        />
      )}
      {problem && <Banner kind="error" message={t(problem)} />}
      <AppButton
        label={t(WORDS[mode].send)}
        loading={busy}
        disabled={
          !plan ||
          end === null ||
          !!taken ||
          (mode === 'request' && draft.value.reason.trim() === '')
        }
        onPress={() => void send()}
      />
    </>
  );
}

function PlanChoices(props: {
  readonly selected: string;
  readonly onSelect: (planId: string) => void;
}) {
  const { gym, plans, can } = useGym();
  const router = useRouter();
  const { theme } = useTheme();
  const open = plans.filter((p) => !p.archived);
  if (open.length === 0)
    return (
      <StatePanel
        kind="empty"
        title={t('planRequired')}
        {...(can('plan.manage')
          ? {
              action: {
                label: t('newPlan'),
                onPress: () =>
                  router.push({ pathname: '/gym/[gymId]/plans', params: { gymId: gym.id } }),
              },
            }
          : {})}
      />
    );
  return (
    <View style={{ gap: theme.spacing.sm }}>
      <AppText variant="label">{t('deskChoosePlan')}</AppText>
      {open.map((p) => (
        <Choice
          key={p.id}
          label={planOption(p)}
          selected={p.id === props.selected}
          onPress={() => props.onSelect(p.id)}
        />
      ))}
    </View>
  );
}

function RequestSent({ memberId }: { readonly memberId: string }) {
  const { gym } = useGym();
  const router = useRouter();
  return (
    <>
      <Banner kind="success" message={t('ownRequestSent')} />
      <AppButton
        label={t('ownRequestPay')}
        onPress={() =>
          router.replace({
            pathname: '/gym/[gymId]/payment',
            params: { gymId: gym.id, memberId },
          })
        }
      />
      <AppButton label={t('done')} variant="secondary" onPress={() => router.back()} />
    </>
  );
}

export const GymMembershipScreen = () => <MembershipFormScreen mode="start" />;
export const RenewScreen = () => <MembershipFormScreen mode="renew" />;
export const RequestScreen = () => <MembershipFormScreen mode="request" />;
