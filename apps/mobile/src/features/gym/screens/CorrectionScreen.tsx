import { useRef, useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as Crypto from 'expo-crypto';
import { parseRupees } from '@fitlog/domain';
import { gymCommand, loadGymAccount, type GymAccount } from '@/data/gym-api';
import { t, tf } from '@/lib/i18n';
import type { CopyKey } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Banner, Card, Choice, Field, Header, Screen, StatePanel } from '@/ui';
import { View } from 'react-native';
import { useGym } from '../GymProvider';
import { inr } from '../hooks';
import {
  chargesStillDue,
  previewReversal,
  previewWaiver,
  refundablePayments,
  type CorrectionAccount,
} from '../corrections/correction-plan';
import { commandErrorKey } from './command-error';
import { LoadGate, useLoad } from './use-load';

type Kind = 'payment.reverse' | 'payment.refund' | 'charge.waive';
const KINDS: readonly { kind: Kind; label: CopyKey; hint: CopyKey }[] = [
  { kind: 'payment.reverse', label: 'ownCorrectionReverse', hint: 'ownCorrectionReverseHint' },
  { kind: 'payment.refund', label: 'ownCorrectionRefund', hint: 'ownCorrectionRefundHint' },
  { kind: 'charge.waive', label: 'ownCorrectionWaive', hint: 'ownCorrectionWaiveHint' },
];

const toCorrectionAccount = (a: GymAccount): CorrectionAccount => ({
  charges: a.charges.map((c) => ({ id: c.id, amountPaise: c.amount_paise })),
  adjustments: a.adjustments.map((x) => ({ chargeId: x.charge_id, deltaPaise: x.delta_paise })),
  payments: a.payments.map((p) => ({ id: p.id, amountPaise: p.amount_paise })),
  allocations: a.allocations.map((x) => ({
    paymentId: x.payment_id,
    chargeId: x.charge_id,
    deltaPaise: x.delta_paise,
  })),
  principalEvents: a.principal.map((x) => ({
    paymentId: x.payment_id,
    start: x.start_paise,
    amountPaise: x.amount_paise,
  })),
});

function amountOf(text: string): number | null {
  try {
    const value = parseRupees(text);
    return value > 0 ? value : null;
  } catch {
    return null;
  }
}

function Form({
  account,
  onDone,
  onChanged,
}: {
  account: GymAccount;
  onDone: () => void;
  onChanged: () => void;
}) {
  const { gym } = useGym();
  const { theme } = useTheme();
  const view = toCorrectionAccount(account);
  const [kind, setKind] = useState<Kind>('payment.reverse');
  const [targetId, setTargetId] = useState('');
  const [text, setText] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<CopyKey | null>(null);
  const operation = useRef(Crypto.randomUUID());
  const waive = kind === 'charge.waive';
  const payments = refundablePayments(view);
  const charges = chargesStillDue(view);
  const amount = amountOf(text);
  const reversal = !waive && amount !== null ? previewReversal(view, targetId, amount) : null;
  const waiver = waive && amount !== null ? previewWaiver(view, targetId, amount) : null;
  const valid = reason.trim() !== '' && (reversal !== null || waiver !== null);

  async function confirm() {
    if (!valid || amount === null || busy) return;
    setBusy(true);
    setProblem(null);
    try {
      const base = {
        memberId: account.member.id,
        expectedRevision: account.member.revision,
        amountPaise: amount,
        reason: reason.trim(),
      };
      await gymCommand(
        gym.id,
        kind,
        waive
          ? { ...base, chargeId: targetId }
          : {
              ...base,
              paymentId: targetId,
              principalStartPaise: reversal?.principalStartPaise ?? 0,
            },
        operation.current,
      );
      onDone();
    } catch (error) {
      const key = commandErrorKey(error);
      setProblem(key);
      // The member changed elsewhere: read the account again so the next try names the revision that is there now.
      if (key === 'ownErrChanged') onChanged();
    } finally {
      setBusy(false);
    }
  }

  const empty = waive ? charges.length === 0 : payments.length === 0;
  return (
    <>
      <AppText variant="title">{`${account.member.name} · #${account.member.number}`}</AppText>
      <AppText tone="muted">{t('ownCorrectionIntro')}</AppText>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}>
        {KINDS.map((k) => (
          <Choice
            key={k.kind}
            label={t(k.label)}
            selected={kind === k.kind}
            onPress={() => {
              setKind(k.kind);
              setTargetId('');
            }}
          />
        ))}
      </View>
      {KINDS.map((k) => k.kind === kind && <AppText key={k.kind}>{t(k.hint)}</AppText>)}
      {empty && (
        <StatePanel
          kind="empty"
          title={t(waive ? 'ownCorrectionNoFee' : 'ownCorrectionNoPayment')}
        />
      )}
      {!waive &&
        payments.map((p) => (
          <Choice
            key={p.id}
            label={
              p.remainingPaise === p.amountPaise
                ? tf('ownCorrectionPayment', { amount: inr(p.amountPaise) })
                : tf('ownCorrectionPaymentLeft', {
                    amount: inr(p.amountPaise),
                    left: inr(p.remainingPaise),
                  })
            }
            selected={targetId === p.id}
            onPress={() => setTargetId(p.id)}
          />
        ))}
      {waive &&
        charges.map((c) => (
          <Choice
            key={c.id}
            label={tf('ownCorrectionCharge', { due: inr(c.duePaise) })}
            selected={targetId === c.id}
            onPress={() => setTargetId(c.id)}
          />
        ))}
      {!empty && (
        <>
          <Field
            label={t('ownCorrectionAmount')}
            value={text}
            onChangeText={setText}
            inputMode="decimal"
          />
          <Field
            label={t('ownCorrectionReason')}
            value={reason}
            onChangeText={setReason}
            multiline
          />
        </>
      )}
      {targetId !== '' && amount !== null && reversal === null && waiver === null && (
        <Banner kind="error" message={t('ownCorrectionInvalid')} />
      )}
      {reversal && (
        <Card tone="high">
          <AppText>
            {tf('ownCorrectionPreview', {
              before: inr(reversal.dueBeforePaise),
              after: inr(reversal.dueAfterPaise),
              creditBefore: inr(reversal.creditBeforePaise),
              creditAfter: inr(reversal.creditAfterPaise),
            })}
          </AppText>
        </Card>
      )}
      {waiver && (
        <Card tone="high">
          <AppText>
            {tf('ownCorrectionWaivePreview', {
              before: inr(waiver.dueBeforePaise),
              after: inr(waiver.dueAfterPaise),
            })}
          </AppText>
        </Card>
      )}
      {problem && <Banner kind="error" message={t(problem)} />}
      {!empty && (
        <AppButton
          label={t('ownCorrectionConfirm')}
          loading={busy}
          disabled={!valid}
          onPress={() => {
            void confirm();
          }}
        />
      )}
    </>
  );
}

/** Reverse, refund or waive, with a preview of the dues and credit afterwards. Owner and manager only (`charge.reverse`). */
export function CorrectionScreen() {
  const { memberId = '' } = useLocalSearchParams<{ memberId: string }>();
  const { gym } = useGym();
  const router = useRouter();
  const { state, reload } = useLoad(() => loadGymAccount(gym.id, memberId), [gym.id, memberId]);
  const [done, setDone] = useState(false);
  return (
    <Screen>
      <Header title={t('ownCorrectionTitle')} back />
      {done ? (
        <>
          <Banner kind="success" message={t('ownCorrectionDone')} />
          <AppButton label={t('done')} onPress={() => router.back()} />
        </>
      ) : (
        <LoadGate state={state} onRetry={reload}>
          {(account) => <Form account={account} onDone={() => setDone(true)} onChanged={reload} />}
        </LoadGate>
      )}
    </Screen>
  );
}
