import { useEffect, useState } from 'react';
import { AppButton, AppText, Field } from '@/ui';
import { t, tf, type CopyKey } from '@/lib/i18n';
import { AuthFrame, ErrorLine } from './AuthParts';
import { authFailureKey, isRefusedCode } from './auth-rules';
import { confirmCode, sendCode, type CodeTarget } from './auth-requests';
import {
  CODE_LIFE_SECONDS,
  CODE_MAX_LENGTH,
  RESEND_SECONDS,
  afterWrongCode,
  attemptsLeft,
  codeDigits,
  codeProblem,
  codeStatus,
  newChallenge,
} from './code-rules';

/** The words of the screen: the body takes {email} or {target}, the address the code went to. */
interface CodeCopy {
  readonly titleKey: CopyKey;
  readonly bodyKey: CopyKey;
  /** The body before any code was sent. */
  readonly unsentKey?: CopyKey;
  readonly resendKey: CopyKey;
  readonly resentKey: CopyKey;
}
const CODE_COPY: CodeCopy = {
  titleKey: 'authCodeTitle',
  bodyKey: 'authCodeBodyEmail',
  resendKey: 'authCodeResend',
  resentKey: 'authCodeResent',
};

/**
 * A-12: type the code sent to an address. The app keeps the five-minute life and the five-attempt cap
 * (code-rules.ts), because Auth tells a wrong code from an old one by neither and caps no attempts. A wrong code costs a try; a
 * lost connection or a server error does not. Nothing typed or received is logged.
 */
export function CodeEntry({
  target,
  onChange,
  onResend = () => sendCode(target),
  copy = CODE_COPY,
  lifeSeconds = CODE_LIFE_SECONDS,
  sent = true,
}: {
  target: CodeTarget;
  onChange: () => void;
  /** Asks for another code, when it is not the sign-in code (A-06 confirms a new address). */
  onResend?: () => Promise<void>;
  copy?: CodeCopy;
  lifeSeconds?: number;
  /** False when no code was sent on the way here: one is asked for first, so opening the screen again gives no new tries. */
  sent?: boolean;
}) {
  const [code, setCode] = useState('');
  const [asked, setAsked] = useState(sent);
  const [challenge, setChallenge] = useState(() => newChallenge(Date.now()));
  const [now, setNow] = useState(() => Date.now());
  const [resendAt, setResendAt] = useState(() => (sent ? Date.now() + RESEND_SECONDS * 1000 : 0));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const status = asked ? codeStatus(challenge, now, lifeSeconds) : 'expired';
  // From the clock, not from counted ticks: a backgrounded app (reading the mail) does not run its timers.
  const seconds = Math.max(0, Math.ceil((resendAt - now) / 1000));
  const shown =
    status === 'locked'
      ? t('authErrCodeLocked')
      : asked && status === 'expired'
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
      const refused = isRefusedCode(failure);
      if (refused) {
        setChallenge(afterWrongCode(challenge));
        setCode('');
      }
      setError(t(refused ? 'authErrCodeWrong' : authFailureKey(failure)));
    } finally {
      setBusy(false);
    }
  }

  async function resend() {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await onResend();
      setAsked(true);
      setChallenge(newChallenge(Date.now()));
      setNow(Date.now());
      setCode('');
      setResendAt(Date.now() + RESEND_SECONDS * 1000);
      setMessage(t(copy.resentKey));
    } catch (failure) {
      setError(t(authFailureKey(failure)));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthFrame
      title={t(copy.titleKey)}
      subtitle={tf(asked ? copy.bodyKey : (copy.unsentKey ?? copy.bodyKey), {
        target: target.email,
        email: target.email,
      })}
      onBack={onChange}
    >
      <Field
        label={t('authCodeLabel')}
        value={code}
        onChangeText={(text) => setCode(codeDigits(text))}
        inputMode="numeric"
        keyboardType="number-pad"
        autoComplete="one-time-code"
        textContentType="oneTimeCode"
        // One more than the longest code, so that a pasted code with a space in it is not cut.
        maxLength={CODE_MAX_LENGTH + 1}
        editable={status === 'ready' && !busy}
        onSubmitEditing={() => void verify()}
        returnKeyType="go"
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
        label={seconds > 0 ? tf('authResendIn', { seconds }) : t(copy.resendKey)}
        variant="secondary"
        disabled={seconds > 0 || busy}
        onPress={() => void resend()}
      />
      <AppButton label={t('authChangeEmail')} variant="outline" onPress={onChange} />
    </AuthFrame>
  );
}
