import { useCallback, useEffect, useState, type PropsWithChildren } from 'react';
import { AppState } from 'react-native';
import type { Session } from '@supabase/supabase-js';
import type { SetupAnswers } from '@fitlog/domain';
import { resumeStep } from '@/data/onboarding';
import { AdmissionContext, createAdmission, type Admission } from '@/data/admission';
import { removalMark, removedSince } from '@/data/copy-removals';
import { discardProfile } from '@/data/profile-prefetch';
import { discardShellAccess } from '@/shell/access-prefetch';
import { t } from '@/lib/i18n';
import { markStartup } from '@/lib/startup-trace';
import { isAuthFailure } from '@/shell/access';
import { GYM_PILOT_ENABLED } from '@/shell/gym-pilot';
import { JoinGymFlow } from '@/features/gym/join/JoinGymFlow';
import { AppButton, Screen, StatePanel } from '@/ui';
import { AuthFrame } from './AuthParts';
import { forgetErasureRecord, forgetRefused } from './forget-refused';
import { EligibilityScreen } from './EligibilityScreen';
import { PersonalSetup } from './PersonalSetup';
import type { ActiveSetupStep } from './setup-plan';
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
  /** G19.cold: admitted recently, so the app opened before the server answered; the answer is taken behind it. */
  | { status: 'from_phone'; staffStart: boolean; admission: Admission }
  /** `skippedSetup`: gym staff with no register link, at a personal setup step: the app opens, in its gym workspace (D19). */
  | {
      status: 'ready';
      snapshot: AccountSnapshot;
      skippedSetup: boolean;
      /** Kept from a `from_phone` open, so the app's tree and what it holds stay the same. */
      admission: Admission | null;
    };

/** How long after a look that got no answer the next one is made, while the app is open on this phone's record. */
export const RECHECK_DELAYS_MS = [5_000, 15_000, 60_000] as const;

/** A server that is busy or failing has said nothing about the account: the open app stays and asks again. */
function saysNothing(failure: unknown): boolean {
  const status = (failure as { status?: unknown } | null)?.status;
  if (typeof status !== 'number') return false;
  return status >= 500 || status === 408 || status === 429;
}

/** This phone's record of a recent admission, or null when the app must wait for the server. */
async function recentAdmission(userId: string): Promise<{ staffStart: boolean } | null> {
  try {
    if (!(await firstRun.confirmedRecently(userId))) return null;
    return { staffStart: await firstRun.wasStaffSkip(userId).catch(() => false) };
  } catch {
    return null;
  }
}

/**
 * Decides, from the live session, where a signed-in account belongs (MB-1 `resumeStep`): the notices and date of birth
 * before activation, the next unfinished personal setup step after it, or the app. The server's `setup_step` is the only
 * resume point after activation, so a kill, a reinstall or a second device resumes at the same step; before activation the
 * unfinished form is a device-local draft (EligibilityScreen). The app never mounts until this says `home`, except for gym
 * staff with no register link (D19): they skip the personal setup steps, never the notices or the date of birth.
 *
 * An account the server admitted on this phone within the last week opens before it answers (G19.cold, NF-03). The answer is
 * still asked: anything but `home` closes the app again, a refusal goes to `onRefused` (which closes the store before anything
 * is cleared), and no answer is asked again. Nothing staff opens on this: gym roles come only from their own live read.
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
    /** The server has spoken (or failed to): this phone's record decides nothing any more. */
    let answered = false;
    let fromPhone: { staffStart: boolean } | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let unanswered = 0;
    let waiting = false;
    const mark = removalMark();
    const admission = createAdmission();

    if (attempt === 0 && emailVerified) {
      void recentAdmission(userId).then((record) => {
        if (!active || answered || !record || removedSince(mark, userId)) return;
        fromPhone = record;
        markStartup('gate-from-phone');
        markStartup('gate-ready');
        setLoad({ status: 'from_phone', staffStart: record.staffStart, admission });
      });
    }

    const refuseOpenApp = (erased: boolean) => {
      admission.giveUp();
      dropEarlyReads();
      if (onRefused) return onRefused(userId, erased);
      // With nobody to tell, the app still closes before anything is cleared.
      setLoad({ status: 'error' });
      void forgetAccount(userId, { erased }).catch(() => undefined);
    };

    const keep = (write: Promise<void>) => void write.catch(() => undefined);

    const decide = async (snapshot: AccountSnapshot) => {
      if (!active) return;
      answered = true;
      waiting = false;
      markStartup('gate-server');
      const step = resumeStep(snapshot.state);
      // An active account is not an erased one: an old record of it must neither clear nor announce it (PL-11). Not when the
      // account's copies were removed meanwhile: a newer refusal may have just written that record.
      const notErased = snapshot.state.accountStatus === 'active' && step !== 'unavailable';
      if (notErased && !removedSince(mark, userId)) keep(forgetErasureRecord(userId));
      // Only for a personal setup step; a failed or slow roles read answers false (the member setup, as before).
      const skip = await loadStaffSkip(userId, step);
      if (!active) return;
      // Open for staff on this phone's record, and the roles cannot be read now: nothing says it is no longer staff-only.
      if (fromPhone?.staffStart && skip === null) {
        admission.giveUp();
        return askLater();
      }
      const skippedSetup = skip === true;
      markStartup('gate-ready');
      // The profile asked when the sign-in became known is the one before any setup: a member who finishes the notices or the
      // setup now would open the workspace on it. Only a member who is ready for the app keeps it.
      if (step !== 'home') discardProfile();
      if (step === 'unavailable' && fromPhone) return refuseOpenApp(false);
      // Admitted only while the server says `home` or the account skips setup as staff.
      const admitted = step === 'home' || skippedSetup;
      if (admitted) admission.admit();
      else admission.giveUp();
      setLoad({ status: 'ready', snapshot, skippedSetup, admission: fromPhone && admission });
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
      // Roles that could not be read (`null`) show the member setup, but change nothing the device remembers.
      if (skip === null) return;
      // Any other answer takes the device's admission back, whatever else happened meanwhile. A new admission is not written
      // for a session that has ended since it was asked. The staff start is remembered only with an admission.
      if (!admitted) keep(firstRun.unmarkAdmitted(userId));
      else if (!removedSince(mark, userId))
        keep(firstRun.markAdmitted(userId, Date.now, () => !removedSince(mark, userId)));
      else return;
      keep(skippedSetup ? firstRun.markStaffSkip(userId) : firstRun.unmarkStaffSkip(userId));
    };

    const failed = async (failure: unknown) => {
      // Only a failure to reach the server may open the app from the cache. A server answer that is an error (a revoked
      // session, a refused read, a reply the app cannot parse) shows the error panel, never cached health data.
      // A superseded attempt (a Retry, a sign-out, another account) must not open that account's cache or its timer's result.
      if (!active) return;
      answered = true;
      if (fromPhone) {
        if (isServerRefusal(failure)) return refuseOpenApp(isErasure(failure));
        admission.giveUp();
        if (!isAuthFailure(failure) && (isNetworkFailure(failure) || saysNothing(failure)))
          return askLater();
        // The server answered with an error: the app closes, and the next start asks before it opens.
        await firstRun.unconfirm(userId).catch(() => undefined);
        if (active) setLoad({ status: 'error' });
        return;
      }
      // A session the server refused (revoked, banned, deleted): the member is told why, and to sign in again or that the
      // account is gone (PL-11). The caller forgets it.
      if (isServerRefusal(failure)) {
        dropEarlyReads();
        if (onRefused) return onRefused(userId, isErasure(failure));
        await forgetAccount(userId, { erased: isErasure(failure) }).catch(() => undefined);
      }
      const admitted = isNetworkFailure(failure) && (await deviceAdmits(userId));
      const staffStart = admitted && (await firstRun.wasStaffSkip(userId).catch(() => false));
      if (active)
        setLoad(admitted ? { status: 'offline_admitted', staffStart } : { status: 'error' });
    };

    // The first look may be the one asked for when the sign-in became known (QA-3.cold); its wait is still this gate's ten seconds.
    const ask = (look: typeof loadAccountSnapshot) => {
      clearTimeout(timer);
      waiting = false;
      withDeadline(look({ userId, emailVerified })).then(decide, failed);
    };
    function askLater() {
      waiting = true;
      const wait = RECHECK_DELAYS_MS[Math.min(unanswered, RECHECK_DELAYS_MS.length - 1)];
      unanswered += 1;
      timer = setTimeout(() => ask(loadAccountSnapshot), wait);
    }
    const appState = AppState.addEventListener('change', (next) => {
      if (next === 'active' && waiting) ask(loadAccountSnapshot);
    });
    ask(attempt === 0 ? loadAccountSnapshotEarly : loadAccountSnapshot);
    return () => {
      active = false;
      clearTimeout(timer);
      appState.remove();
      admission.giveUp();
    };
  }, [userId, emailVerified, attempt, onRefused]);

  async function setupDone() {
    // The server tracks nothing after its last step. The first-run offers (targets, plan, done) start here, on this device.
    await firstRun.begin(userId).catch(() => undefined);
    refresh();
  }
  /** Keeps what the server now holds, so leaving the setup for the gym code and coming back resumes at the same place. */
  const setupSaved = (setupStep: ActiveSetupStep, saved: SetupAnswers) =>
    setLoad((now) =>
      now.status === 'ready'
        ? {
            ...now,
            snapshot: {
              ...now.snapshot,
              state: { ...now.snapshot.state, profile: { setupStep } },
              answers: { ...now.snapshot.answers, ...saved },
            },
          }
        : now,
    );

  if (load.status === 'loading')
    return (
      <Screen>
        <StatePanel kind="loading" title={t('authCheckingAccount')} />
      </Screen>
    );
  // Every way the app is open renders the same tree, so an answer that confirms it never mounts it again.
  const app = (staffStart: boolean, admission: Admission | null) => (
    <AdmissionContext.Provider value={admission}>
      <StaffSetupSkipProvider value={staffStart}>{children}</StaffSetupSkipProvider>
    </AdmissionContext.Provider>
  );
  if (load.status === 'offline_admitted') return app(load.staffStart, null);
  if (load.status === 'from_phone') return app(load.staffStart, load.admission);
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

  const { snapshot, skippedSetup, admission } = load;
  if (skippedSetup) return app(true, admission);
  const step = resumeStep(snapshot.state);
  switch (step) {
    case 'home':
      return app(false, admission);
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
        <PersonalSetup
          step={step}
          answers={snapshot.answers}
          onProgress={setupSaved}
          onDone={() => void setupDone()}
          onGymInvite={GYM_PILOT_ENABLED ? () => setJoining(true) : undefined}
        />
      );
  }
}
