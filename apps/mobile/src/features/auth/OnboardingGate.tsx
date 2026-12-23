import { useCallback, useEffect, useState, type PropsWithChildren } from 'react';
import type { Session } from '@supabase/supabase-js';
import type { SetupStep } from '@fitlog/domain';
import { resumeStep } from '@/data/onboarding';
import { discardProfile } from '@/data/profile-prefetch';
import { discardShellAccess } from '@/shell/access-prefetch';
import { t } from '@/lib/i18n';
import { markStartup } from '@/lib/startup-trace';
import { GYM_PILOT_ENABLED } from '@/shell/gym-pilot';
import { JoinGymFlow } from '@/features/gym/join/JoinGymFlow';
import { AppButton, Screen, StatePanel } from '@/ui';
import { AuthFrame } from './AuthParts';
import { forgetErasureRecord, forgetRefused } from './forget-refused';
import { EligibilityScreen } from './EligibilityScreen';
import { SetupStepScreen, type ActiveSetupStep } from './SetupStepScreen';
import { loadAccountSnapshot, type AccountSnapshot } from './onboarding-api';
import { identityOf, loadAccountSnapshotEarly } from './snapshot-prefetch';
import { isErasure, isServerRefusal } from '@/data/session-outcome';
import { isNetworkFailure } from './auth-rules';
import { withDeadline } from './deadline';
import { deviceAdmits, firstRun, forgetAccount, signOutAndForget } from './session-actions';
import { StaffSetupSkipProvider } from './StaffSetupSkip';
import { loadStaffSkip } from './staff-skip';

/** What was asked early for the member (QA-3.cold) goes with a refused account, the same as in `useAccountSession`. */
function dropEarlyReads(): void {
  discardProfile();
  discardShellAccess();
}

type Load =
  | { status: 'loading' }
  | { status: 'error' }
  /** The server could not be reached, and this device has admitted the account before: open from the member cache. */
  | { status: 'offline_admitted'; staffStart: boolean }
  /** `skippedSetup`: gym staff with no register link, at a personal setup step: the app opens, in its gym workspace (D19). */
  | { status: 'ready'; snapshot: AccountSnapshot; skippedSetup: boolean };

/**
 * Decides, from the live session, where a signed-in account belongs (MB-1 `resumeStep`): the notices and date of birth
 * before activation, the next unfinished personal setup step after it, or the app. The server's `setup_step` is the only
 * resume point after activation, so a kill, a reinstall or a second device resumes at the same step; before activation the
 * unfinished form is a device-local draft (EligibilityScreen). The app never mounts until this says `home`, except for gym
 * staff with no register link (D19): they skip the personal setup steps, never the notices or the date of birth.
 */
export function OnboardingGate({
  session,
  onRefused,
  children,
}: PropsWithChildren<{
  session: Session;
  /** The server took the account back: the caller says so (sign in again, or erased) and forgets it. Must be stable. */
  onRefused?: (userId: string, erased?: boolean) => void;
}>) {
  const { userId, emailVerified } = identityOf(session);
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  /** G18.app: the member is entering a gym invite code at a setup step (A-13). */
  const [joining, setJoining] = useState(false);
  const refresh = useCallback(() => {
    setLoad({ status: 'loading' });
    setAttempt((n) => n + 1);
  }, []);

  useEffect(() => {
    let active = true;
    // The first look may be the one asked for when the sign-in became known (QA-3.cold); its wait is still this gate's ten seconds.
    const look = attempt === 0 ? loadAccountSnapshotEarly : loadAccountSnapshot;
    withDeadline(look({ userId, emailVerified })).then(
      async (snapshot) => {
        const step = resumeStep(snapshot.state);
        // Only for a personal setup step; a failed or slow roles read answers false (the member setup, as before).
        const skip = await loadStaffSkip(userId, step);
        if (!active) return;
        const skippedSetup = skip === true;
        markStartup('gate-ready');
        // The profile asked when the sign-in became known is the one before any setup: a member who finishes the notices or the
        // setup now would open the workspace on it. Only a member who is ready for the app keeps it.
        if (step !== 'home') discardProfile();
        setLoad({ status: 'ready', snapshot, skippedSetup });
        const keep = (write: Promise<void>) => void write.catch(() => undefined);
        // A taken-back account (disabled, deletion pending, or no readable profile on an active one) outranks the cache (D17).
        if (step === 'unavailable') {
          dropEarlyReads();
          // Parked, and cleared only if the server says it was erased (PL-11): then the caller says that instead.
          return keep(
            forgetRefused(userId, false).then((erased) => {
              if (erased) onRefused?.(userId, true);
            }),
          );
        }
        // An active account is not an erased one: an old record of it must neither clear nor announce it (PL-11).
        if (snapshot.state.accountStatus === 'active') keep(forgetErasureRecord(userId));
        // Roles that could not be read (`null`) show the member setup, but change nothing the device remembers.
        if (skip === null) return;
        // Admitted only while the server says `home` or the account skips setup as staff; any other answer takes the
        // device's admission back. The staff start is remembered only with an admission.
        const admitted = step === 'home' || skippedSetup;
        keep(admitted ? firstRun.markAdmitted(userId) : firstRun.unmarkAdmitted(userId));
        keep(skippedSetup ? firstRun.markStaffSkip(userId) : firstRun.unmarkStaffSkip(userId));
      },
      async (failure: unknown) => {
        // Only a failure to reach the server may open the app from the cache. A server answer that is an error (a revoked
        // session, a refused read, a reply the app cannot parse) shows the error panel, never cached health data.
        // A superseded attempt (a Retry, a sign-out, another account) must not open that account's cache or its timer's result.
        if (!active) return;
        // A session the server refused (revoked, banned, deleted) takes the account's cache with it; the error panel stays.
        if (isServerRefusal(failure)) {
          dropEarlyReads();
          // As for a refusal found anywhere else: the member is told why, and to sign in again or that it is gone (PL-11).
          if (onRefused) return onRefused(userId, isErasure(failure));
          await forgetAccount(userId, { erased: isErasure(failure) }).catch(() => undefined);
        }
        const admitted = isNetworkFailure(failure) && (await deviceAdmits(userId));
        const staffStart = admitted && (await firstRun.wasStaffSkip(userId).catch(() => false));
        if (active)
          setLoad(admitted ? { status: 'offline_admitted', staffStart } : { status: 'error' });
      },
    );
    return () => {
      active = false;
    };
  }, [userId, emailVerified, attempt, onRefused]);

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
  if (load.status === 'offline_admitted')
    return <StaffSetupSkipProvider value={load.staffStart}>{children}</StaffSetupSkipProvider>;
  if (load.status === 'error')
    return (
      <Screen>
        <StatePanel
          kind="error"
          title={t('errorTitle')}
          body={t('errorConnectionBody')}
          action={{ label: t('authRetry'), onPress: refresh }}
        />
        {/* A member who cannot get past this panel (no connection, or a server that cannot answer yet) can still leave. */}
        <AppButton
          label={t('authSignOut')}
          variant="outline"
          onPress={() => void signOutAndForget(userId).catch(() => undefined)}
        />
      </Screen>
    );

  const { snapshot, skippedSetup } = load;
  if (skippedSetup) return <StaffSetupSkipProvider value>{children}</StaffSetupSkipProvider>;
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
      // An invited adult enters the gym code before any fitness setup (AC07). A claim links the account, and the gate's next
      // look at the account's gyms opens the app on the gym; declining returns to the same step and saves nothing.
      if (joining)
        return (
          <JoinGymFlow
            onLinked={() => {
              setJoining(false);
              refresh();
            }}
            onDecline={() => setJoining(false)}
          />
        );
      return (
        <SetupStepScreen
          key={step}
          step={step as ActiveSetupStep}
          answers={snapshot.answers}
          onSaved={(next) => void saved(next)}
          onGymInvite={GYM_PILOT_ENABLED ? () => setJoining(true) : undefined}
        />
      );
  }
}
