import { useEffect, useState } from 'react';
import { widgetPublisher } from '@/features/widgets/publish';
import { useLocale } from '@/lib/i18n';
import type { CodeTarget } from './auth-requests';
import { CodeEntry } from './CodeEntry';
import { RESEND_SECONDS } from './code-rules';
import { ResetRequest, VerifyEmail } from './EmailLinkScreens';
import { LogInScreen } from './LogInScreen';
import { DEFAULT_METHOD, type Method } from './MethodChoice';
import { SignUpScreen } from './SignUpScreen';
import { WelcomeScreen } from './WelcomeScreen';

type Mode =
  | 'welcome'
  | 'signup'
  | 'login'
  | 'reset'
  | 'reset_sent'
  | 'verify'
  | 'verify_unsent'
  | 'code';
export { RESEND_SECONDS };

/**
 * The signed-out screens: welcome (A-02), sign up (A-03), log in (A-04), reset request (A-05a), verify email (A-06) and, for
 * an emailed one-time code (A-12). Sign-in is by email only: Google, a password or a code. The chosen method and the email survive
 * moving between sign up, log in and the code screen.
 */
export function AuthFlow() {
  useLocale();
  // Signed out, however it happened (a lost session included): no figure stays on the home-screen widgets (AP-8).
  useEffect(() => {
    widgetPublisher.clear().catch(() => undefined);
  }, []);
  const [mode, setMode] = useState<Mode>('welcome');
  const [email, setEmail] = useState('');
  const [method, setMethod] = useState<Method>(DEFAULT_METHOD);
  const [target, setTarget] = useState<CodeTarget | null>(null);
  const [origin, setOrigin] = useState<'signup' | 'login'>('signup');
  const go = (next: Mode) => setMode(next);
  const choice = { method, onMethod: setMethod };
  const openCode = (from: 'signup' | 'login') => (next: CodeTarget) => {
    setOrigin(from);
    setTarget(next);
    go('code');
  };
  switch (mode) {
    case 'welcome':
      return <WelcomeScreen onSignUp={() => go('signup')} onLogin={() => go('login')} />;
    case 'signup':
      return (
        <SignUpScreen
          email={email}
          onEmail={setEmail}
          {...choice}
          onCode={openCode('signup')}
          onBack={() => go('welcome')}
          onSent={() => go('verify')}
          onLogin={() => go('login')}
        />
      );
    case 'login':
      return (
        <LogInScreen
          email={email}
          onEmail={setEmail}
          {...choice}
          onCode={openCode('login')}
          onBack={() => go('welcome')}
          onForgot={() => go('reset')}
          onUnverified={() => go('verify_unsent')}
          onSignUp={() => go('signup')}
        />
      );
    case 'reset':
    case 'reset_sent':
      return (
        <ResetRequest
          email={email}
          onEmail={setEmail}
          sent={mode === 'reset_sent'}
          onSent={() => go('reset_sent')}
          onBack={() => go('login')}
        />
      );
    case 'verify':
    case 'verify_unsent':
      return (
        <VerifyEmail
          email={email}
          sent={mode === 'verify'}
          onChangeEmail={() => go(mode === 'verify' ? 'signup' : 'login')}
        />
      );
    case 'code':
      return target && <CodeEntry key={target.email} target={target} onChange={() => go(origin)} />;
  }
}
