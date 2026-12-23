import { useRef, useState } from 'react';
import * as Crypto from 'expo-crypto';
import { JOIN_MATCH_CODE_LENGTH, joinMatchCodeForm } from '@fitlog/domain';
import {
  confirmJoin,
  declineJoin,
  joinFailureHint,
  loadJoinRequests,
  type StaffJoinRequest,
} from '@/data/gym-join-api';
import { formatDate, t, tf, type CopyKey } from '@/lib/i18n';
import { AppButton, AppText, Card, Dialog, Field, Header, Screen, StatePanel } from '@/ui';
import { useGym } from '../GymProvider';
import { commandErrorKey } from './command-error';
import { LoadGate, useLoad } from './use-load';

const REFUSALS: Readonly<Record<string, CopyKey>> = {
  request_closed: 'joinReqErrClosed',
  request_expired: 'joinReqErrExpired',
  code_revoked: 'joinReqErrCode',
  register_changed: 'joinReqErrRegister',
  member_archived: 'joinReqErrArchived',
  already_linked: 'joinReqErrLinked',
  duplicate_identity: 'joinReqErrDuplicate',
  account_unavailable: 'joinReqErrAccount',
  self_confirmation: 'joinReqErrSelf',
};
const refusalKey = (error: unknown): CopyKey =>
  REFUSALS[joinFailureHint(error) ?? ''] ?? commandErrorKey(error);
const dayOf = (instant: string, timeZone: string) =>
  formatDate(new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date(instant)));

function RequestCard({
  request,
  gymId,
  timeZone,
  onDone,
}: {
  request: StaffJoinRequest;
  gymId: string;
  timeZone: string;
  onDone: (message: string) => void;
}) {
  const [code, setCode] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  // A retry of the same code must be the same command, so the server counts a wrong code once.
  const attempt = useRef<{ code: string; id: string } | null>(null);
  const sending = useRef(false);

  async function run(action: () => Promise<void>) {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setProblem(null);
    try {
      await action();
    } catch (error) {
      setProblem(t(refusalKey(error)));
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  const confirm = () => {
    const typed = joinMatchCodeForm(code);
    if (typed.length !== JOIN_MATCH_CODE_LENGTH) return setProblem(t('joinReqCodeShape'));
    if (attempt.current?.code !== typed) attempt.current = { code: typed, id: Crypto.randomUUID() };
    const { id } = attempt.current;
    void run(async () => {
      const out = await confirmJoin(gymId, request.requestId, typed, id);
      if (out.status === 'linked') onDone(tf('joinReqLinked', { name: request.memberName }));
      else if (out.status === 'code_mismatch') {
        if (out.attemptsLeft === 0) onDone(t('joinReqLocked'));
        else setProblem(tf('joinReqMismatch', { left: out.attemptsLeft }));
      }
    });
  };

  const decline = () => {
    setAsking(false);
    void run(async () => {
      await declineJoin(gymId, request.requestId);
      onDone(t('joinReqDeclined'));
    });
  };

  return (
    <Card>
      <AppText variant="title">
        {tf('joinReqMember', { name: request.memberName, number: request.memberNumber })}
      </AppText>
      <AppText tone="muted">
        {request.phoneHint ? tf('joinReqPhone', { phone: request.phoneHint }) : t('joinReqNoPhone')}
      </AppText>
      <AppText tone="muted">{tf('joinReqJoined', { date: formatDate(request.joinedOn) })}</AppText>
      <AppText tone="muted">
        {tf('joinReqAsked', { date: dayOf(request.requestedAt, timeZone) })}
      </AppText>
      {request.email && <AppText>{tf('joinReqEmail', { email: request.email })}</AppText>}
      <Field
        label={t('joinReqCodeLabel')}
        value={code}
        keyboardType="number-pad"
        autoComplete="off"
        maxLength={7}
        onChangeText={(value) => {
          setCode(value);
          setProblem(null);
        }}
        {...(problem ? { error: problem } : {})}
      />
      <AppButton
        label={tf('joinReqConfirm', { name: request.memberName })}
        loading={busy}
        disabled={busy}
        onPress={confirm}
      />
      <AppButton
        label={t('joinReqDecline')}
        variant="outline"
        disabled={busy}
        onPress={() => setAsking(true)}
      />
      <Dialog
        visible={asking}
        title={t('joinReqDeclineTitle')}
        message={t('joinReqDeclineBody')}
        confirmLabel={t('joinReqDeclineConfirm')}
        cancelLabel={t('joinReqKeep')}
        onConfirm={decline}
        onCancel={() => setAsking(false)}
      />
    </Card>
  );
}

/** Owner and manager: people waiting to be confirmed (G18.join). The code each shows on their own phone is typed, never read here. */
export function JoinRequestsScreen() {
  const { gym } = useGym();
  const { state, reload } = useLoad(() => loadJoinRequests(gym.id), [gym.id]);
  const [message, setMessage] = useState<string | null>(null);
  const done = (text: string) => {
    setMessage(text);
    reload();
  };
  return (
    <Screen>
      <Header title={t('joinReqTitle')} back />
      {message && <AppText accessibilityLiveRegion="polite">{message}</AppText>}
      <LoadGate state={state} onRetry={reload}>
        {(requests) =>
          requests.length === 0 ? (
            <StatePanel kind="empty" title={t('joinReqEmpty')} />
          ) : (
            <>
              <AppText tone="muted">{t('joinReqIntro')}</AppText>
              {requests.map((request) => (
                <RequestCard
                  key={request.requestId}
                  request={request}
                  gymId={gym.id}
                  timeZone={gym.timezone}
                  onDone={done}
                />
              ))}
            </>
          )
        }
      </LoadGate>
    </Screen>
  );
}
