import { useEffect, useState } from 'react';
import { AppButton, AppText, Field } from '@/ui';
import { t, tf } from '@/lib/i18n';
import { AuthFrame, ErrorLine } from './AuthParts';
import { authFailureKey } from './auth-rules';
import { confirmCode, sendCode, type CodeTarget } from './auth-requests';
import {
  RESEND_SECONDS,
  afterWrongCode,
  attemptsLeft,
  codeDigits,
  codeProblem,
  codeStatus,
  maskPhone,
  newChallenge,
} from './code-rules';

/**
 * A-12: type the six-digit code sent to a phone or an address. The app keeps the five-minute life and the five-attempt cap
 * (code-rules.ts), because Auth tells a wrong code from an old one by neither and caps no attempts. A wrong code costs a try; a
 * lost connection or a server error does not. Nothing typed or received is logged.
 */
export type CodeNotice = 'authErrPhoneNotVerified';

export function CodeEntry({
  target,
  notice,
  onChange,
}: {
  target: CodeTarget;
  /** Why this screen opened, when the member did not ask for a code: an unverified phone that tried to log in by password. */
  notice?: CodeNotice | undefined;
  onChange: () => void;
}) {
  const [code, setCode] = useState('');
  const [challenge, setChallenge] = useState(() => newChallenge(Date.now()));
  const [now, setNow] = useState(() => Date.now());
  const [resendAt, setResendAt] = useState(() => Date.now() + RESEND_SECONDS * 1000);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState(() => (notice ? t(notice) : ''));
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const status = codeStatus(challenge, now);
  // From the clock, not from counted ticks: a backgrounded app (reading the mail) does not run its timers.
  const seconds = Math.max(0, Math.ceil((resendAt - now) / 1000));
  const phone = target.kind === 'phone';
  const shown =
    status === 'locked'
      ? t('authErrCodeLocked')
      : status === 'expired'
        ? t('authErrCodeExpired')
        : error;

  async function verify() {
    if (status !== 'ready' || busy) return;
    const problem = codeProblem(code);
    if (problem) return setError(t(problem));
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await confirmCode(target, code);
    } catch (failure) {
      if ((failure as { code?: unknown } | null)?.code === 'otp_expired') {
        setChallenge(afterWrongCode(challenge));
        setCode('');
      }
      setError(t(authFailureKey(failure, target.kind)));
    } finally {
      setBusy(false);
    }
  }

  async function resend() {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await sendCode(target);
      setChallenge(newChallenge(Date.now()));
      setNow(Date.now());
      setCode('');
      setResendAt(Date.now() + RESEND_SECONDS * 1000);
      setMessage(t('authCodeResent'));
    } catch (failure) {
      setError(t(authFailureKey(failure, target.kind)));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthFrame
      title={t('authCodeTitle')}
      subtitle={tf(phone ? 'authCodeBodyPhone' : 'authCodeBodyEmail', {
        target: target.kind === 'phone' ? maskPhone(target.phone) : target.email,
      })}
      onBack={onChange}
    >
      <Field
        label={t('authCodeLabel')}
        value={code}
        onChangeText={(text) => setCode(codeDigits(text))}
        inputMode="numeric"
        keyboardType="number-pad"
        autoComplete="sms-otp"
        textContentType="oneTimeCode"
        maxLength={7}
        editable={status === 'ready' && !busy}
      />
      <ErrorLine message={shown} />
      {challenge.wrong > 0 && status === 'ready' && (
        <AppText tone="muted" variant="caption" accessibilityLiveRegion="polite">
          {tf('authCodeTriesLeft', { count: attemptsLeft(challenge) })}
        </AppText>
      )}
      {!!message && <AppText accessibilityLiveRegion="polite">{message}</AppText>}
      <AppButton
        label={t('authCodeVerify')}
        loading={busy}
        disabled={status !== 'ready' || busy}
        onPress={() => void verify()}
      />
      <AppButton
        label={seconds > 0 ? tf('authResendIn', { seconds }) : t('authCodeResend')}
        variant="secondary"
        disabled={seconds > 0 || busy}
        onPress={() => void resend()}
      />
      <AppButton
        label={t(phone ? 'authChangePhone' : 'authChangeEmail')}
        variant="outline"
        onPress={onChange}
      />
    </AuthFrame>
  );
}
