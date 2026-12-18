import { useCallback, useEffect, useState, type PropsWithChildren } from 'react';
import type { Session } from '@supabase/supabase-js';
import type { SetupStep } from '@fitlog/domain';
import { resumeStep } from '@/data/onboarding';
import { t } from '@/lib/i18n';
import { AppButton, Screen, StatePanel } from '@/ui';
import { AuthFrame } from './AuthParts';
import { EligibilityScreen } from './EligibilityScreen';
import { SetupStepScreen, type ActiveSetupStep } from './SetupStepScreen';
import { loadAccountSnapshot, type AccountSnapshot } from './onboarding-api';
import { isServerRefusal } from '@/data/session-outcome';
import { isNetworkFailure } from './auth-rules';
import { withDeadline } from './deadline';
import { deviceAdmits, firstRun, forgetAccount, signOutAndForget } from './session-actions';

type Load =
  | { status: 'loading' }
  | { status: 'error' }
  /** The server could not be reached, and this device has admitted the account before: open from the member cache. */
  | { status: 'offline_admitted' }
  | { status: 'ready'; snapshot: AccountSnapshot };

/**
 * Decides, from the live session, where a signed-in account belongs (MB-1 `resumeStep`): the notices and date of birth
 * before activation, the next unfinished personal setup step after it, or the app. The server's `setup_step` is the only
 * resume point after activation, so a kill, a reinstall or a second device resumes at the same step; before activation the
 * unfinished form is a device-local draft (EligibilityScreen). The app never mounts until this says `home`.
 */
export function OnboardingGate({ session, children }: PropsWithChildren<{ session: Session }>) {
  const userId = session.user.id;
  const emailVerified = Boolean(session.user.email_confirmed_at ?? session.user.phone_confirmed_at);
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const refresh = useCallback(() => {
    setLoad({ status: 'loading' });
    setAttempt((n) => n + 1);
  }, []);

  useEffect(() => {
    let active = true;
    withDeadline(loadAccountSnapshot({ userId, emailVerified })).then(
      (snapshot) => {
        if (!active) return;
        setLoad({ status: 'ready', snapshot });
        // Admitted only while the server says `home`; any other answer takes the device's admission back.
        const step = resumeStep(snapshot.state);
        if (step === 'home') void firstRun.markAdmitted(userId).catch(() => undefined);
        // A taken-back account (disabled, deletion pending, or no readable profile on an active one) outranks the cache (D17).
        else if (step === 'unavailable') void forgetAccount(userId).catch(() => undefined);
        else void firstRun.unmarkAdmitted(userId).catch(() => undefined);
      },
      async (failure: unknown) => {
        // Only a failure to reach the server may open the app from the cache. A server answer that is an error (a revoked
        // session, a refused read, a reply the app cannot parse) shows the error panel, never cached health data.
        // A superseded attempt (a Retry, a sign-out, another account) must not open that account's cache or its timer's result.
        if (!active) return;
        // A session the server refused (revoked, banned, deleted) takes the account's cache with it; the error panel stays.
        if (isServerRefusal(failure)) await forgetAccount(userId).catch(() => undefined);
        const admitted = isNetworkFailure(failure) && (await deviceAdmits(userId));
        if (active) setLoad({ status: admitted ? 'offline_admitted' : 'error' });
      },
    );
    return () => {
      active = false;
    };
  }, [userId, emailVerified, attempt]);

  async function saved(next: SetupStep) {
    // The body step is the last the server tracks. The first-run offers (targets, plan, done) start here, on this device.
    if (next === 'done') await firstRun.begin(userId).catch(() => undefined);
    refresh();
  }

  if (load.status === 'loading')
    return (
      <Screen>
        <StatePanel kind="loading" title={t('authCheckingAccount')} />
      </Screen>
    );
  if (load.status === 'offline_admitted') return <>{children}</>;
  if (load.status === 'error')
    return (
      <Screen>
        <StatePanel
          kind="error"
          title={t('errorTitle')}
          body={t('errorConnectionBody')}
          action={{ label: t('authRetry'), onPress: refresh }}
        />
      </Screen>
    );

  const { snapshot } = load;
  const step = resumeStep(snapshot.state);
  switch (step) {
    case 'home':
      return <>{children}</>;
    case 'sign_in':
    case 'verify_email':
    case 'unavailable':
      return (
        <AuthFrame title={t('authUnavailableTitle')} subtitle={t('authUnavailableBody')}>
          <AppButton
            label={t('authSignOut')}
            onPress={() => void signOutAndForget(userId).catch(() => undefined)}
          />
        </AuthFrame>
      );
    case 'eligibility':
      return <EligibilityScreen userId={userId} onActivated={refresh} />;
    default:
      return (
        <SetupStepScreen
          key={step}
          step={step as ActiveSetupStep}
          answers={snapshot.answers}
          onSaved={(next) => void saved(next)}
        />
      );
  }
}
