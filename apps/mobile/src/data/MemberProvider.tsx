import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type PropsWithChildren,
} from 'react';
import { AppState, ActivityIndicator } from 'react-native';
import * as Linking from 'expo-linking';
import * as Crypto from 'expo-crypto';
import { supabase } from '@/lib/supabase';
import { AUTH_CALLBACK_PATH, createAuthCallbackHandler } from '@/lib/auth-callback';
import { setCurrentLocale, t } from '@/lib/i18n';
import { markStartup } from '@/lib/startup-trace';
import { AppButton, AppText, Screen, StatePanel } from '@/ui';
import { useTheme } from '@/theme';
import { AccountRefused } from '@/features/auth/AccountRefused';
import { AuthFlow } from '@/features/auth/AuthFlow';
import { FirstRunOffers } from '@/features/auth/FirstRunOffers';
import { NewPasswordScreen } from '@/features/auth/NewPasswordScreen';
import { OnboardingGate } from '@/features/auth/OnboardingGate';
import { AdmissionContext, holdSessionDeps } from './admission';
import { openCache } from './cache';
import type { MemberStore } from './member-store';
import { settledData } from './settled-data';
import { currentUserId, loadMemberData, sendOperation } from './api';
import { loadProfileEarly } from './profile-prefetch';
import { openMemberStore } from './member-session';
import { startGymSync } from './gym-sync-loop';
import { gateSessionDeps, type Renewal } from './renewal';
import { afterRewrites, trackClose } from './store-closing';
import { isErasure, isServerRefusal } from './session-outcome';
import { useAccountSession } from './use-account-session';
import { CommitBenchmarkScreen } from './CommitBenchmarkScreen';

const MemberContext = createContext<MemberStore | null>(null);
function Loading() {
  const { theme } = useTheme();
  return (
    <Screen>
      <ActivityIndicator color={theme.colors.primary} accessibilityLabel={t('loadingData')} />
    </Screen>
  );
}

/** Set at build time only, for the MB-3 durable-commit measurement; every other build ignores it. */
const COMMIT_BENCHMARK = process.env.EXPO_PUBLIC_COMMIT_BENCHMARK === '1';

export function MemberProvider({ children }: PropsWithChildren) {
  return COMMIT_BENCHMARK ? (
    <CommitBenchmarkScreen />
  ) : (
    <SignedInProvider>{children}</SignedInProvider>
  );
}

function SignedInProvider({ children }: PropsWithChildren) {
  // A reset link signs the member in and says so with PASSWORD_RECOVERY: the new-password screen shows (A-05b) before anything else.
  const [recovery, setRecovery] = useState(false);
  const { state, dismissRefusal, retry, refuse } = useAccountSession(setRecovery);
  useEffect(() => {
    if (!supabase) return;
    const appState = AppState.addEventListener('change', (next) => {
      if (next === 'active') supabase?.auth.startAutoRefresh();
      else supabase?.auth.stopAutoRefresh();
    });
    const acceptUrl = createAuthCallbackHandler(
      supabase.auth,
      Linking.createURL(AUTH_CALLBACK_PATH),
    );
    void Linking.getInitialURL()
      .then(acceptUrl)
      .catch(() => {});
    const links = Linking.addEventListener('url', ({ url }) => {
      void acceptUrl(url);
    });
    return () => {
      appState.remove();
      links.remove();
    };
  }, []);
  if (state.phase === 'starting') return <Loading />;
  if (state.phase === 'refused')
    return (
      <AccountRefused
        erased={state.erased === true}
        later={state.gone !== undefined}
        onContinue={dismissRefusal}
      />
    );
  if (state.phase === 'not_admitted')
    return (
      <Screen>
        <StatePanel
          kind="error"
          title={t('errorTitle')}
          body={t('errorConnectionBody')}
          action={{ label: t('authRetry'), onPress: retry }}
        />
      </Screen>
    );
  // Opened from this phone's own data while the server cannot be asked (D15): the gate needs the server, so it is skipped.
  if (state.phase === 'offline')
    return (
      <MemberWorkspace
        key={state.userId}
        userId={state.userId}
        renewal={state.renewal}
        onRefused={refuse}
      >
        {children}
      </MemberWorkspace>
    );
  if (state.phase === 'signed_out') return <AuthFlow />;
  const { session } = state;
  if (recovery) return <NewPasswordScreen onDone={() => setRecovery(false)} />;
  // The gate sends the account to the notices, the next personal setup step or the app (MB-1 resumeStep): the app mounts only at `home`.
  return (
    <OnboardingGate key={session.user.id} session={session} onRefused={refuse}>
      <MemberWorkspace key={session.user.id} userId={session.user.id} onRefused={refuse}>
        {children}
      </MemberWorkspace>
    </OnboardingGate>
  );
}

function MemberWorkspace({
  children,
  userId,
  renewal,
  onRefused,
}: PropsWithChildren<{
  userId: string;
  /** Set when the account was opened offline: the server work waits for the renewal of its sign-in. */
  renewal?: Renewal;
  /** The server refused this account while its workspace opened (D17). */
  onRefused(userId: string, erased?: boolean): void;
}>) {
  const [store, setStore] = useState<MemberStore | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  // Off once the server said it has no profile for this account: a retry then asks it before opening.
  const useSaved = useRef(true);
  // Set when the gate opened the app before the server answered (G19.cold): sends wait for its admission.
  const admission = useContext(AdmissionContext);
  useEffect(() => {
    let active = true;
    let instance: MemberStore | undefined;
    const opening = (async () => {
      markStartup('workspace-mount');
      // A clearing of this account's file that is still running finishes first, so it never writes over the new store (AP-6).
      await afterRewrites(userId);
      const cache = await openCache(userId);
      markStartup('cache-open');
      if (!active) {
        await cache.close();
        return;
      }
      setError('');
      const deps = {
        // The first read may be the one asked for at sign-in, beside the account check (QA-3.cold).
        loadProfile: () => loadProfileEarly(userId),
        currentUserId,
        load: loadMemberData,
        send: sendOperation,
        uuid: Crypto.randomUUID,
      };
      const opened = await openMemberStore(
        userId,
        cache,
        renewal
          ? gateSessionDeps(deps, renewal)
          : admission
            ? holdSessionDeps(deps, admission)
            : deps,
        () => active,
        { useSaved: useSaved.current },
      );
      if (!opened) return;
      // The gate above admits only an activated account, so no profile here is a failure to load, never "a new member".
      // (`openMemberStore` has already closed the cache.) A profile saved on this phone never gets here: it opens offline.
      if (opened.kind === 'onboarding') throw new Error('No profile');
      instance = opened.store;
      markStartup('store-open');
      setCurrentLocale(opened.profile.locale);
      setStore(opened.store);
      return opened.confirm;
    })();
    const failed = (failure: unknown) => {
      // The server took the account back while its workspace opened: refused, never "could not load" (D17).
      if (active && isServerRefusal(failure)) return onRefused(userId, isErasure(failure));
      // Fixed copy: a server or database message is never shown to the member.
      if (active) setError(t('loadFailed'));
    };
    // Opened on the profile saved on this phone (G19.cold): the server is asked now, behind the screen. Outside `opening`,
    // which a closing store waits for: a read that never answers must not hold up a sign-out or a refusal.
    void opening
      .then(async (confirm) => {
        const answer = await confirm?.();
        if (!active || !answer) return;
        if (answer.kind === 'changed') setCurrentLocale(answer.profile.locale);
        if (answer.kind === 'missing') {
          useSaved.current = false;
          setStore(null);
          setError(t('loadFailed'));
        }
      })
      .catch(failed);
    return () => {
      active = false;
      // The opening itself is tracked, not only the store it yields: a refusal that lands while it is still running must
      // wait for its last cache write too, or the write would put the data back after the wipe.
      trackClose(
        userId,
        opening.then(
          () => instance?.close(),
          () => instance?.close(),
        ),
      );
    };
  }, [userId, attempt, renewal, admission, onRefused]);
  useEffect(() => {
    if (!store) return;
    const timer = setInterval(() => {
      void store.sync({ respectBackoff: true });
    }, 15_000);
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void store.sync();
    });
    // G19.app: queued gym work (staff commands and the member's own check-ins) goes out on the same beat, and at once on open.
    const stopGym = startGymSync(store, {
      onForeground: (listener) => {
        const gymSub = AppState.addEventListener('change', (state) => {
          if (state === 'active') listener();
        });
        return () => gymSub.remove();
      },
    });
    return () => {
      clearInterval(timer);
      sub.remove();
      stopGym();
    };
  }, [store]);
  if (error)
    return (
      <Screen>
        <AppText tone="error">{error}</AppText>
        <AppButton label={t('retry')} onPress={() => setAttempt((n) => n + 1)} />
      </Screen>
    );
  if (!store) return <Loading />;
  return (
    <MemberContext.Provider value={store}>
      <FirstRunOffers>{children}</FirstRunOffers>
    </MemberContext.Provider>
  );
}

export function useMember() {
  const store = useContext(MemberContext);
  if (!store) throw new Error('Member workspace is unavailable');
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  return { store, profile: store.profile, ...snapshot, data: settledData(snapshot.data) };
}
