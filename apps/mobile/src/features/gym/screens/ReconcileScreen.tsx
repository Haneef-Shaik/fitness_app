import { useState } from 'react';
import { loadGymAccount } from '@/data/gym-api';
import {
  discardOperation,
  gymOperations,
  resubmitOperation,
  syncGymOutbox,
  type GymOperation,
} from '@/data/gym-outbox';
import { useMember } from '@/data/MemberProvider';
import { formatDateTime, formatMoney, t, tf } from '@/lib/i18n';
import type { CopyKey } from '@/lib/i18n';
import { AppButton, AppText, Banner, Card, Header, Screen, StatePanel } from '@/ui';
import { useGym } from '../GymProvider';
import { conflictKind } from '../payment/payment-command';
import { commandErrorKey } from './command-error';

function describe(
  operation: GymOperation,
  canReview: boolean,
): { key: CopyKey; action: 'again' | 'review' | 'ask' | 'none' } {
  if (operation.status === 'pending') return { key: 'ownReconcileProvisional', action: 'none' };
  if (operation.status === 'rejected') return { key: 'ownReconcileDenied', action: 'none' };
  if (conflictKind(operation.hint) === 'duplicate_reference') {
    return { key: 'ownReconcileDuplicate', action: canReview ? 'review' : 'ask' };
  }
  return { key: 'ownReconcileStale', action: 'again' };
}

function OperationCard({ operation, canReview }: { operation: GymOperation; canReview: boolean }) {
  const { gym, role } = useGym();
  const { store } = useMember();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: 'success' | 'error'; key: CopyKey } | null>(null);
  const info = describe(operation, canReview);
  const amount =
    typeof operation.payload.amountPaise === 'number' ? operation.payload.amountPaise : 0;
  const memberId = typeof operation.payload.memberId === 'string' ? operation.payload.memberId : '';

  async function sendAgain(review: boolean) {
    setBusy(true);
    setMessage(null);
    try {
      // The balance is read again first: nothing is applied to a stale one (PRD 20.1.1).
      const account = await loadGymAccount(gym.id, memberId);
      await resubmitOperation(store, operation.id, {
        // The live role, not a stored label: front desk never sends the duplicate review.
        role: role === 'member' ? 'front_desk' : role,
        expectedRevision: account.member.revision,
        ...(review ? { reviewDuplicateReference: true } : {}),
      });
      await syncGymOutbox(store);
      setMessage({ kind: 'success', key: 'ownReconcileSent' });
    } catch (error) {
      setMessage({ kind: 'error', key: commandErrorKey(error) });
    } finally {
      setBusy(false);
    }
  }

  async function discard() {
    setBusy(true);
    try {
      await discardOperation(store, operation.id);
    } catch (error) {
      setMessage({ kind: 'error', key: commandErrorKey(error) });
      setBusy(false);
    }
  }

  return (
    <Card>
      <AppText variant="title">{tf('ownReconcileAmount', { amount: formatMoney(amount) })}</AppText>
      <AppText tone={operation.status === 'pending' ? 'muted' : 'error'}>{t(info.key)}</AppText>
      <AppText variant="caption" tone="muted">
        {formatDateTime(operation.createdAt, gym.timezone)}
      </AppText>
      {info.action === 'again' && (
        <AppButton
          label={t('ownReconcileSendAgain')}
          loading={busy}
          onPress={() => {
            void sendAgain(false);
          }}
        />
      )}
      {info.action === 'review' && (
        <AppButton
          label={t('ownReconcileReviewDuplicate')}
          loading={busy}
          onPress={() => {
            void sendAgain(true);
          }}
        />
      )}
      {info.action === 'ask' && <AppText tone="muted">{t('ownReconcileAskManager')}</AppText>}
      {operation.status !== 'pending' && !confirming && (
        <AppButton
          label={t('ownReconcileDiscard')}
          variant="outline"
          onPress={() => setConfirming(true)}
        />
      )}
      {confirming && (
        <>
          <AppText tone="muted">{t('ownReconcileDiscardConfirm')}</AppText>
          <AppButton
            label={t('ownReconcileDiscardYes')}
            variant="outline"
            loading={busy}
            onPress={() => {
              void discard();
            }}
          />
        </>
      )}
      {message && <Banner kind={message.kind} message={t(message.key)} />}
    </Card>
  );
}

/**
 * Operations saved on this phone that the server has not accepted yet, or did not accept as sent. Received money is
 * never dropped: it stays here until someone sends it again. A duplicate payment reference can be reviewed only by an
 * owner or manager; front desk is told to ask one. The receipt is issued once, by the server, when it accepts it.
 */
export function ReconcileScreen() {
  const { gym, can } = useGym();
  const { store } = useMember();
  const operations = gymOperations(store).filter(
    (o) => o.gymId === gym.id && o.kind === 'payment.record' && o.status !== 'confirmed',
  );
  return (
    <Screen>
      <Header title={t('ownReconcileTitle')} back />
      <AppText tone="muted">{t('ownReconcileIntro')}</AppText>
      {operations.length === 0 && <StatePanel kind="empty" title={t('ownReconcileEmpty')} />}
      {operations.map((operation) => (
        <OperationCard key={operation.id} operation={operation} canReview={can('charge.adjust')} />
      ))}
    </Screen>
  );
}
