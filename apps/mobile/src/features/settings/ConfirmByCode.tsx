import { useEffect, useState } from 'react';
import {
  CODE_MAX_LENGTH,
  RESEND_SECONDS,
  afterWrongCode,
  codeDigits,
  codeProblem,
  codeStatus,
  newChallenge,
  type Challenge,
} from '@/features/auth/code-rules';
import { t, tf } from '@/lib/i18n';
import { AppButton, AppText, Field } from '@/ui';
import { failureKind, sendOwnCode, verifyOwnCode } from './account-api';
import { failedStatus, NO_STATUS, StatusLine, type ActionStatus } from './parts';

/**
 * Confirms it is the member by a code emailed to the account's own address: the way for an account with no stored
 * password, and for a member who does not remember it. A checked code is a new sign-in, which is what the server asks
 * for before a deletion. The code keeps the sign-in screen's rules (code-rules.ts). Nothing typed or received is logged.
 */
export function ConfirmByCode({
  email,
  intro,
  onConfirmed,
}: {
  email: string;
  intro: string;
  onConfirmed: () => void;
}) {
  const [challenge, setChallenge] = useState<Challenge | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<ActionStatus>(NO_STATUS);
  useEffect(() => {
    if (!challenge) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [challenge]);
  const sent = challenge !== null;
  const state = challenge ? codeStatus(challenge, now) : 'ready';
  // From the clock, not from counted ticks: a backgrounded app (reading the mail) does not run its timers.
  const seconds = challenge
    ? Math.max(0, Math.ceil((challenge.issuedAt + RESEND_SECONDS * 1000 - now) / 1000))
    : 0;
  const shown: ActionStatus =
    state === 'ready'
      ? status
      : {
          text: t(state === 'locked' ? 'authErrCodeLocked' : 'authErrCodeExpired'),
          tone: 'error',
        };

  async function send() {
    setBusy(true);
    setStatus(NO_STATUS);
    try {
      await sendOwnCode(email);
      setChallenge(newChallenge(Date.now()));
      setNow(Date.now());
      setCode('');
    } catch {
      setStatus(failedStatus(t('setActionFailed')));
    } finally {
      setBusy(false);
    }
  }

  async function verify() {
    // The clock may have moved since the last tick.
    if (!challenge || codeStatus(challenge, Date.now()) !== 'ready') return setNow(Date.now());
    const problem = codeProblem(code);
    if (problem) return setStatus({ text: t(problem), tone: 'error' });
    setBusy(true);
    setStatus(NO_STATUS);
    try {
      await verifyOwnCode(email, code);
      onConfirmed();
    } catch (failure) {
      // A wrong code costs a try; a lost connection or a server error does not.
      const wrong = failureKind(failure) === 'invalid';
      if (wrong) {
        setChallenge(afterWrongCode(challenge));
        setCode('');
      }
      setStatus(failedStatus(wrong ? t('authErrCodeWrong') : t('setActionFailed')));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <AppText tone="muted">{intro}</AppText>
      {sent && (
        <>
          <AppText accessibilityLiveRegion="polite">{tf('setCodeConfirmSent', { email })}</AppText>
          <Field
            label={t('authCodeLabel')}
            value={code}
            onChangeText={(text) => setCode(codeDigits(text))}
            inputMode="numeric"
            keyboardType="number-pad"
            autoComplete="one-time-code"
            textContentType="oneTimeCode"
            maxLength={CODE_MAX_LENGTH + 1}
          />
          <AppButton
            label={t('authCodeVerify')}
            loading={busy}
            disabled={state !== 'ready' || busy}
            onPress={() => void verify()}
          />
        </>
      )}
      <StatusLine text={shown.text} tone={shown.tone} reference={shown.reference} />
      <AppButton
        label={
          seconds > 0
            ? tf('authResendIn', { seconds })
            : t(sent ? 'authCodeResend' : 'setCodeConfirmSend')
        }
        variant="secondary"
        disabled={seconds > 0 || busy}
        onPress={() => void send()}
      />
    </>
  );
}
