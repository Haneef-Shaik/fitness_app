import { useRef, useState, useSyncExternalStore } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { View } from 'react-native';
import * as Crypto from 'expo-crypto';
import { parseRupees } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { useDraft } from '@/data/useDraft';
import {
  gymOperations,
  queueGymCommand,
  syncGymOutbox,
  type GymAuthority,
} from '@/data/gym-outbox';
import { formatMoney, t, tf } from '@/lib/i18n';
import type { CopyKey } from '@/lib/i18n';
import { ErrorState } from '@/states/ErrorState';
import { useTheme } from '@/theme';
import {
  AppButton,
  AppText,
  Banner,
  Card,
  Chip,
  Choice,
  Field,
  Header,
  Screen,
  StatePanel,
} from '@/ui';
import { useGym } from '../GymProvider';
import { inr } from '../hooks';
import { MemberPicker } from '../member/MemberPicker';
import { buildPaymentPayload, conflictKind, paymentPreview } from '../payment/payment-command';
import { RosterStaleError } from '../roster/roster-store';
import { paymentMethodLabel } from '../payment-method';
import { commandErrorKey } from './command-error';
import { usePaymentMember } from './use-payment-member';

const METHODS = ['cash', 'upi', 'bank', 'card_external', 'other'] as const;

function amountOf(text: string): number {
  try {
    return parseRupees(text);
  } catch {
    return 0;
  }
}

/** Paise as the amount field takes them: 150000 is "1500", 150050 is "1500.50". */
const rupeesText = (paise: number): string =>
  paise % 100 === 0 ? String(paise / 100) : (paise / 100).toFixed(2);

/**
 * O-09: record a payment received. Online it is confirmed by the server, which issues the one receipt. Offline
 * (from the downloaded roster, at most 24 hours old) the screen shows a provisional acknowledgement and nothing
 * else: no receipt, no "paid", until the server accepts the same operation. Front desk may record money against
 * existing dues or as credit; a duplicate payment reference is reviewed by an owner or manager, never by front desk.
 */
export function PaymentScreen() {
  const { memberId = '' } = useLocalSearchParams<{ memberId: string }>();
  return memberId === '' ? <WhoPaid /> : <PaymentForm key={memberId} memberId={memberId} />;
}

/** Record payment opened from Today or Money: the member is the first question, and choosing one replaces this step. */
function WhoPaid() {
  const { gym } = useGym();
  const router = useRouter();
  return (
    <Screen>
      <Header title={t('deskWhoPaid')} back />
      <MemberPicker
        onPick={(member) =>
          router.replace({
            pathname: '/gym/[gymId]/payment',
            params: { gymId: gym.id, memberId: member.id },
          })
        }
      />
    </Screen>
  );
}

function PaymentForm({ memberId }: { readonly memberId: string }) {
  const { gym, role } = useGym();
  const { store, profile } = useMember();
  const router = useRouter();
  const { theme } = useTheme();
  const source = usePaymentMember(gym.id, memberId);
  const draft = useDraft(`gym:${gym.id}:payment:${memberId}`, {
    id: Crypto.randomUUID(),
    operation: Crypto.randomUUID(),
    amount: '',
    method: 'cash',
    receivedAt: new Date().toISOString(),
    reference: '',
    note: '',
  });
  const [review, setReview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<CopyKey | null>(null);
  const [submitted, setSubmitted] = useState<string | null>(null);
  const sending = useRef(false);
  useSyncExternalStore(store.subscribe, store.getSnapshot);
  const operation = gymOperations(store).find((o) => o.id === submitted);
  const amount = amountOf(draft.value.amount);

  if (source.status === 'loading') {
    return (
      <Screen>
        <Header title={t('recordPayment')} back />
        <StatePanel kind="loading" title={t('loadingData')} />
      </Screen>
    );
  }
  if (source.status === 'stopped') {
    return (
      <Screen>
        <Header title={t('recordPayment')} back />
        <StatePanel kind="unauthorized" title={t('ownRosterStopped')} />
      </Screen>
    );
  }
  if (source.status === 'failed') {
    return (
      <Screen>
        <Header title={t('recordPayment')} back />
        <ErrorState
          referenceId={`payment:${memberId}`}
          error={source.error}
          onRetry={source.retry}
        />
      </Screen>
    );
  }
  const { member, balance } = source;
  const label = `${member.name} · #${member.number}`;
  const preview = paymentPreview(balance, amount);
  const staffRole = role === 'member' ? 'front_desk' : role;

  const setAmount = (text: string) => draft.setValue((d) => ({ ...d, amount: text }));

  async function save() {
    if (sending.current || amount <= 0) return;
    sending.current = true;
    setBusy(true);
    setProblem(null);
    const authority: GymAuthority =
      source.status === 'roster' ? { source: 'roster', userId: profile.id } : { source: 'server' };
    try {
      await queueGymCommand(
        store,
        gym.id,
        'payment.record',
        buildPaymentPayload(staffRole, {
          memberId,
          expectedRevision: member.revision,
          paymentId: draft.value.id,
          amountPaise: amount,
          method: draft.value.method,
          // When it was received is the moment of confirming, not when a draft was first opened.
          receivedAt: new Date().toISOString(),
          reference: draft.value.reference,
          note: draft.value.note,
        }),
        draft.value.operation,
        authority,
      );
      setSubmitted(draft.value.operation);
      await draft.clear();
    } catch (error) {
      setProblem(error instanceof RosterStaleError ? 'ownRosterStopped' : commandErrorKey(error));
      setReview(false);
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  if (submitted) {
    const result = operation?.result as { receipt?: string } | null | undefined;
    const attention = operation?.status === 'conflict' || operation?.status === 'rejected';
    return (
      <Screen>
        <Header
          title={t(operation?.status === 'confirmed' ? 'paymentConfirmed' : 'recordPayment')}
          back
        />
        {operation?.status === 'confirmed' && (
          <Card>
            <AppText variant="title">{result?.receipt ?? t('paymentConfirmed')}</AppText>
            <AppText tone="muted">{`${label} · ${inr(Number(operation.payload.amountPaise))}`}</AppText>
          </Card>
        )}
        {operation?.status === 'confirmed' && result?.receipt && (
          <AppButton
            label={t('deskOpenReceipt')}
            onPress={() =>
              router.push({
                pathname: '/gym/[gymId]/receipt',
                params: { gymId: gym.id, memberId, receiptNumber: result.receipt! },
              })
            }
          />
        )}
        {(!operation || operation.status === 'pending') && (
          <Card>
            <AppText variant="title">{t('ownOfflinePaymentTitle')}</AppText>
            <AppText>
              {tf('ownOfflinePaymentBody', {
                amount: formatMoney(Number(operation?.payload.amountPaise ?? amount)),
                name: member.name,
              })}
            </AppText>
          </Card>
        )}
        {attention && operation && (
          <Banner
            kind="warning"
            message={t(
              operation.status === 'conflict' &&
                conflictKind(operation.hint) === 'duplicate_reference'
                ? 'ownReconcileDuplicate'
                : operation.status === 'conflict'
                  ? 'ownReconcileStale'
                  : 'ownReconcileDenied',
            )}
            actionLabel={t('ownReconcileTitle')}
            onAction={() =>
              router.replace({ pathname: '/gym/[gymId]/reconcile', params: { gymId: gym.id } })
            }
          />
        )}
        {operation?.status !== 'confirmed' && (
          <AppButton
            label={t('syncNow')}
            onPress={() => {
              void syncGymOutbox(store).catch(() => setProblem('ownErrOffline'));
            }}
          />
        )}
        {problem && <Banner kind="error" message={t(problem)} />}
        <AppButton
          label={t('deskNextPayment')}
          variant="secondary"
          onPress={() =>
            router.replace({ pathname: '/gym/[gymId]/payment', params: { gymId: gym.id } })
          }
        />
        <AppButton label={t('done')} variant="outline" onPress={() => router.back()} />
      </Screen>
    );
  }

  if (review)
    return (
      <Screen>
        <Header title={t('deskCheckPayment')} back onBack={() => setReview(false)} />
        <Card tone="tonal">
          <AppText variant="title">{label}</AppText>
          <AppText variant="number">{inr(amount)}</AppText>
          <AppText>{paymentMethodLabel(draft.value.method)}</AppText>
          {draft.value.reference.trim() !== '' && <AppText>{draft.value.reference.trim()}</AppText>}
        </Card>
        <Card>
          <AppText variant="label">{t('deskAfterPayment')}</AppText>
          <AppText>
            {preview.dueAfter > 0
              ? tf('deskPayDueLeft', { amount: inr(preview.dueAfter) })
              : t('deskOwesNothing')}
          </AppText>
          {preview.creditAfter > 0 && (
            <AppText>{tf('deskPayCreditLeft', { amount: inr(preview.creditAfter) })}</AppText>
          )}
          <AppText tone="muted">{t('allocationHint')}</AppText>
        </Card>
        {source.status === 'roster' && (
          <Banner kind="offline" message={t('ownOfflinePaymentPre')} />
        )}
        <AppButton label={t('confirmPayment')} loading={busy} onPress={() => void save()} />
        <AppButton
          label={t('deskChangePayment')}
          variant="secondary"
          disabled={busy}
          onPress={() => setReview(false)}
        />
      </Screen>
    );

  return (
    <Screen>
      <Header title={t('recordPayment')} back />
      <Card tone="tonal">
        <AppText variant="title">{label}</AppText>
        <AppText variant="headlineSmall">
          {balance.due > 0 ? tf('deskOwes', { amount: inr(balance.due) }) : t('deskOwesNothing')}
        </AppText>
        {balance.credit > 0 && (
          <AppText>{tf('deskCreditLine', { amount: inr(balance.credit) })}</AppText>
        )}
      </Card>
      <AppText tone="muted">{t('receivedPaymentHint')}</AppText>
      <Field
        label={t('amount')}
        value={draft.value.amount}
        inputMode="decimal"
        onChangeText={setAmount}
        {...(draft.value.amount.trim() !== '' && amount <= 0
          ? { error: t('deskAmountNeeded') }
          : {})}
      />
      {balance.due > 0 && amount !== balance.due && (
        <Chip
          label={tf('deskPayAll', { amount: inr(balance.due) })}
          onPress={() => setAmount(rupeesText(balance.due))}
        />
      )}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}>
        {METHODS.map((method) => (
          <Choice
            key={method}
            label={paymentMethodLabel(method)}
            selected={draft.value.method === method}
            onPress={() => draft.setValue((d) => ({ ...d, method }))}
          />
        ))}
      </View>
      <Field
        label={t('reference')}
        value={draft.value.reference}
        onChangeText={(reference) => draft.setValue((d) => ({ ...d, reference }))}
      />
      {/* G18.api: a payment reference is free text a linked member reads on their receipt; the note never reaches them. */}
      <AppText variant="caption" tone="muted">
        {t('paymentReferenceMemberVisible')}
      </AppText>
      <Field
        label={tf('deskOptional', { label: t('notes') })}
        value={draft.value.note}
        onChangeText={(note) => draft.setValue((d) => ({ ...d, note }))}
      />
      <AppText variant="caption" tone="muted">
        {t('paymentNoteStaffOnly')}
      </AppText>
      {source.status === 'roster' && <Banner kind="offline" message={t('ownOfflinePaymentPre')} />}
      {problem && <Banner kind="error" message={t(problem)} />}
      <AppButton
        label={t('recordPayment')}
        disabled={amount <= 0}
        onPress={() => setReview(true)}
      />
    </Screen>
  );
}
