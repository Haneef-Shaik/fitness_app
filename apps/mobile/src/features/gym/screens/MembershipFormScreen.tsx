import { useRef, useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as Crypto from 'expo-crypto';
import { addDays, localDateAt, membershipEndExclusive } from '@fitlog/domain';
import { gymCommand, loadGymAccount } from '@/data/gym-api';
import { formatDate, formatMoney, t, tf } from '@/lib/i18n';
import type { CopyKey } from '@/lib/i18n';
import { AppButton, AppText, Banner, Card, Choice, Field, Header, Screen } from '@/ui';
import { useGym } from '../GymProvider';
import { commandErrorKey } from './command-error';
import { defaultRenewalStart, renewalTarget } from './renewal';
import { LoadGate, useLoad } from './use-load';

/**
 * Renew a membership. The owner or manager issues it (O-08, `membership.renew`). Front desk prepares a REQUEST
 * instead (`membership.request`): a request is not a charge or an activation, and only an owner or manager
 * approves it (PRD 9, AC43). Both screens are this form; the route's action decides who ever sees which.
 */
export function MembershipFormScreen({ mode }: { readonly mode: 'renew' | 'request' }) {
  const { memberId = '' } = useLocalSearchParams<{ memberId: string }>();
  const { gym, plans } = useGym();
  const router = useRouter();
  const { state, reload } = useLoad(() => loadGymAccount(gym.id, memberId), [gym.id, memberId]);
  const today = localDateAt(new Date(), gym.timezone);
  const ids = useRef({ record: Crypto.randomUUID(), operation: Crypto.randomUUID() });
  const [planId, setPlanId] = useState('');
  const [startsOn, setStartsOn] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [problem, setProblem] = useState<CopyKey | null>(null);
  const open = plans.filter((p) => !p.archived);
  const plan = open.find((p) => p.id === planId);

  async function send(account: Awaited<ReturnType<typeof loadGymAccount>>, start: string) {
    if (!plan || busy) return;
    const target = renewalTarget(account.memberships);
    setBusy(true);
    setProblem(null);
    try {
      if (mode === 'renew') {
        await gymCommand(
          gym.id,
          'membership.issue',
          {
            memberId,
            expectedRevision: account.member.revision,
            membershipId: ids.current.record,
            planId: plan.id,
            planVersion: plan.version,
            startsOn: start,
            ...(target ? { renewalOf: target.id } : {}),
          },
          ids.current.operation,
        );
        router.back();
      } else {
        await gymCommand(
          gym.id,
          'request.prepare',
          {
            requestId: ids.current.record,
            memberId,
            type: target ? 'membership.renew' : 'membership.issue',
            planId: plan.id,
            planVersion: plan.version,
            startsOn: start,
            ...(target ? { renewalOf: target.id } : {}),
            reason: reason.trim(),
          },
          ids.current.operation,
        );
        setDone(true);
      }
    } catch (error) {
      const key = commandErrorKey(error);
      setProblem(key);
      // The member changed elsewhere: read the account again so the next try names the revision that is there now.
      if (key === 'ownErrChanged') reload();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen>
      <Header title={t(mode === 'renew' ? 'ownRenewTitle' : 'ownRequestTitle')} back />
      <LoadGate state={state} onRetry={reload}>
        {(account) => {
          const target = renewalTarget(account.memberships);
          const start = startsOn ?? defaultRenewalStart(target, today);
          let end = '';
          try {
            if (plan) {
              end =
                plan.duration_unit === 'days'
                  ? addDays(start, plan.duration_value)
                  : membershipEndExclusive(start, plan.duration_value);
            }
          } catch {
            // An unreadable date shows no preview and keeps the button off.
          }
          if (done) {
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
          return (
            <>
              <AppText variant="title">{`${account.member.name} · #${account.member.number}`}</AppText>
              {mode === 'request' && <AppText tone="muted">{t('ownRequestHint')}</AppText>}
              <AppText tone="muted">
                {target
                  ? tf('ownRenewFrom', { date: formatDate(addDays(target.ends_on, -1)) })
                  : t('ownRenewNone')}
              </AppText>
              {open.map((p) => (
                <Choice
                  key={p.id}
                  label={`${p.name} · ${formatMoney(p.fee_paise)}`}
                  selected={p.id === planId}
                  onPress={() => setPlanId(p.id)}
                />
              ))}
              <Field
                label={t('startsOn')}
                value={start}
                onChangeText={setStartsOn}
                autoCapitalize="none"
              />
              {plan && end !== '' && (
                <Card>
                  <AppText variant="title">
                    {tf('ownValidThrough', { date: formatDate(addDays(end, -1)) })}
                  </AppText>
                  <AppText>{`${t('fee')}: ${formatMoney(plan.fee_paise)}`}</AppText>
                </Card>
              )}
              {mode === 'request' && (
                <Field
                  label={t('ownRequestReason')}
                  value={reason}
                  onChangeText={setReason}
                  multiline
                />
              )}
              {problem && <Banner kind="error" message={t(problem)} />}
              <AppButton
                label={t(mode === 'renew' ? 'confirm' : 'ownRequestSend')}
                loading={busy}
                disabled={!plan || end === '' || (mode === 'request' && reason.trim() === '')}
                onPress={() => {
                  void send(account, start);
                }}
              />
            </>
          );
        }}
      </LoadGate>
    </Screen>
  );
}

export const RenewScreen = () => <MembershipFormScreen mode="renew" />;
export const RequestScreen = () => <MembershipFormScreen mode="request" />;
