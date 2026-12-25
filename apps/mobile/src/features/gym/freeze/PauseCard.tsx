import { useState } from 'react';
import { View } from 'react-native';
import * as Crypto from 'expo-crypto';
import { addDays, localDateAt } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { formatDate, t, tf, type CopyKey } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Card, Choice, Field } from '@/ui';
import { useGym } from '../GymProvider';
import { DayField } from '../member/DayField';
import type { Freeze, Pauses } from './use-pauses';

const STATUS: Readonly<Record<string, CopyKey>> = {
  pending: 'freezePending',
  approved: 'freezeApproved',
  rejected: 'freezeRejected',
};
interface CardProps {
  readonly freeze: Freeze;
  readonly pauses: Pauses;
}

/** One pause, and whatever this person may still do about it, asked in the same card. */
export function PauseCard({ freeze, pauses }: CardProps) {
  const { gym, can, role } = useGym();
  const { profile } = useMember();
  const [open, setOpen] = useState<'decide' | 'return' | null>(null);
  const today = localDateAt(new Date(), gym.timezone);
  const manager = can('membership.approve');
  // H1: reasons are staff text. The server already withholds them from a linked member; the screen never draws them for one either.
  const staffText = role !== 'member';
  const pending = freeze.status === 'pending';
  const running =
    freeze.status === 'approved' && freeze.starts_on <= today && today < freeze.ends_on;
  return (
    <Card>
      <AppText variant="title">
        {tf('deskDates', {
          start: formatDate(freeze.starts_on),
          end: formatDate(addDays(freeze.ends_on, -1)),
        })}
      </AppText>
      <AppText>{t(STATUS[freeze.status] ?? 'freezeCancelled')}</AppText>
      {staffText && <AppText tone="muted">{freeze.reason}</AppText>}
      {staffText && !!freeze.decision_reason && <AppText>{freeze.decision_reason}</AppText>}
      {pending && manager && open === null && (
        <AppButton
          label={t('reviewFreeze')}
          loading={pauses.busy}
          onPress={() => void pauses.preview(freeze, 'approve')}
        />
      )}
      {pending && (manager || freeze.actor_id === profile.id) && open === null && (
        <AppButton
          label={t(manager ? 'rejectRequest' : 'cancelRequest')}
          variant="outline"
          disabled={pauses.busy}
          onPress={() => setOpen('decide')}
        />
      )}
      {manager && running && open === null && (
        <AppButton
          label={t('earlyReturn')}
          variant="secondary"
          disabled={pauses.busy}
          onPress={() => setOpen('return')}
        />
      )}
      {open === 'decide' && (
        <Decide freeze={freeze} pauses={pauses} manager={manager} onClose={() => setOpen(null)} />
      )}
      {open === 'return' && (
        <EarlyReturn freeze={freeze} pauses={pauses} today={today} onClose={() => setOpen(null)} />
      )}
    </Card>
  );
}

function Decide(props: CardProps & { readonly manager: boolean; readonly onClose: () => void }) {
  const { freeze, pauses, manager, onClose } = props;
  const [operation] = useState(() => Crypto.randomUUID());
  const [reason, setReason] = useState('');
  async function decide() {
    const payload = {
      freezeId: freeze.id,
      requestRevision: freeze.revision,
      reason: reason.trim(),
    };
    if (await pauses.send(manager ? 'reject' : 'cancel', payload, operation)) onClose();
  }
  return (
    <>
      <Field label={t('decisionReason')} value={reason} onChangeText={setReason} />
      <AppButton
        label={t(manager ? 'rejectRequest' : 'cancelRequest')}
        variant="danger"
        loading={pauses.busy}
        disabled={reason.trim() === ''}
        onPress={() => void decide()}
      />
      <AppButton label={t('cancel')} variant="secondary" disabled={pauses.busy} onPress={onClose} />
    </>
  );
}

function EarlyReturn(props: CardProps & { readonly today: string; readonly onClose: () => void }) {
  const { freeze, pauses, today, onClose } = props;
  const { theme } = useTheme();
  const [returnOn, setReturnOn] = useState(today);
  const [reason, setReason] = useState('');
  const [shift, setShift] = useState(false);
  return (
    <>
      <DayField
        label={t('returnOn')}
        value={returnOn}
        onChange={setReturnOn}
        today={today}
        min={freeze.starts_on}
        max={today}
      />
      <Field label={t('freezeReason')} value={reason} onChangeText={setReason} />
      <View style={{ gap: theme.spacing.sm }}>
        <Choice label={t('keepRenewalDates')} selected={!shift} onPress={() => setShift(false)} />
        <Choice label={t('moveRenewalsEarlier')} selected={shift} onPress={() => setShift(true)} />
      </View>
      <AppButton
        label={t('reviewFreeze')}
        loading={pauses.busy}
        disabled={reason.trim() === ''}
        onPress={() =>
          void pauses.preview(freeze, 'unfreeze', {
            shiftRenewals: shift,
            returnOn,
            reason: reason.trim(),
          })
        }
      />
      <AppButton label={t('cancel')} variant="secondary" disabled={pauses.busy} onPress={onClose} />
    </>
  );
}
