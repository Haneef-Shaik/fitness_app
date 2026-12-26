import { Platform } from 'react-native';
import * as Crypto from 'expo-crypto';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import {
  createProviderAdapter,
  UNAVAILABLE,
  type AvailableProviders,
  type BeginLink,
  type NonceTools,
  type ProviderAuthClient,
  type ProviderOutcome,
  type SocialProvider,
} from '@/data/identity-providers';
import { AUTH_CALLBACK_PATH, createAuthCallbackHandler } from '@/lib/auth-callback';
import { backendConfigured, supabase } from '@/lib/supabase';
import type { CopyKey } from '@/lib/i18n';
import { authFailureKey } from './auth-rules';
import type * as FakeCredentialsModule from './fake-credentials';
import { googleProviderSlot } from './google-credentials';
import { googleOAuthOffered, signInWithGoogleOAuth, type GoogleOAuthDeps } from './google-oauth';

// On the web, the in-app browser's popup reports back to the page that opened it.
WebBrowser.maybeCompleteAuthSession();

// Sign-in and sign-up with Google go through Supabase Auth's own OAuth flow on every platform (google-oauth.ts, the owner's
// choice on 21 Dec 2026): no Google SDK and no signing-key tie-in. Google is offered where the environment has it set up
// (EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID). Apple has no flow yet (iOS and OW-4 are out of scope), so its button is never drawn.
//
// `providerConfiguration()` is MB-1's ID-token adapter. It still backs linking Google from Security settings on Android
// (the native Credential Manager sheet), because the server's link guard needs the Google account's subject before the
// link is made, which the OAuth flow cannot give it.
//
// A build made with EXPO_PUBLIC_AUTH_FAKE_OIDC_URL=http://<host>:<port> gets a source that asks the local fake OpenID
// issuer (scripts/backend and docs/evidence/SC-5) for an ID token, mapped to the fake issuer's slot in a disposable local
// Supabase project, for both sign-in and linking. It is for local journeys only. The flag test below is a literal
// comparison the bundler folds, so a normal build drops the branch and the module inside it: the fake source never ships.

export function providerConfiguration(): AvailableProviders | null {
  if (process.env.EXPO_PUBLIC_AUTH_FAKE_OIDC_URL) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- required only inside the inline flag test, so normal builds drop the fake source
    const fake = require('./fake-credentials') as typeof FakeCredentialsModule;
    return fake.fakeProviderConfiguration(process.env.EXPO_PUBLIC_AUTH_FAKE_OIDC_URL);
  }
  // A literal property read, so the bundler inlines the public web client id of the build.
  const webClientId = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID?.trim();
  if (Platform.OS === 'android' && webClientId) return { google: googleProviderSlot(webClientId) };
  return null;
}

const nonceTools: NonceTools = {
  randomHex(bytes) {
    return Array.from(Crypto.getRandomBytes(bytes), (byte) =>
      byte.toString(16).padStart(2, '0'),
    ).join('');
  },
  sha256Hex: (text) => Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, text),
};

/** Records that this live session asked to link this provider account; Auth then accepts only that subject. */
const beginLink: BeginLink = async (authProvider, subject) => {
  if (!supabase) return { error: { message: 'unavailable' } };
  const { error } = await supabase.rpc('begin_identity_link_v1', {
    p_provider: authProvider,
    p_subject: subject,
  });
  return { error };
};

function adapter() {
  const configuration = providerConfiguration();
  if (!configuration || !supabase) return null;
  return createProviderAdapter(
    configuration,
    supabase.auth as unknown as ProviderAuthClient,
    beginLink,
    nonceTools,
  );
}

/** The one-tap sign-ins this build offers, in the order they are drawn. */
export function offeredSignIns(): readonly SocialProvider[] {
  if (process.env.EXPO_PUBLIC_AUTH_FAKE_OIDC_URL) {
    const fake = providerConfiguration();
    return (['google', 'apple'] as const).filter((name) => fake?.[name] !== undefined);
  }
  // Not on the web yet: the hosted redirect allow-list holds only the app's fitlog:// callback, so a web page could never
  // come back. Add the web origin's /auth/callback to the allow-list before offering it there.
  if (Platform.OS === 'web') return [];
  // A literal property read, so the bundler inlines the environment's value.
  return googleOAuthOffered(backendConfigured, process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID)
    ? ['google']
    : [];
}

function googleOAuthDeps(): GoogleOAuthDeps | null {
  if (!supabase) return null;
  const auth = supabase.auth;
  const redirectTo = Linking.createURL(AUTH_CALLBACK_PATH);
  return {
    platform: Platform.OS,
    redirectTo,
    auth: supabase.auth,
    openAuthSession: (url, back) => WebBrowser.openAuthSessionAsync(url, back),
    // The same handler that finishes email links: it takes only a PKCE code this device started, once.
    finish: createAuthCallbackHandler(supabase.auth, redirectTo),
    hasSession: async () => Boolean((await auth.getSession()).data.session),
  };
}

/** Signs in (or up) with a provider. A missing backend or flow is a failure. */
export async function signInWithProvider(provider: SocialProvider): Promise<ProviderOutcome> {
  if (process.env.EXPO_PUBLIC_AUTH_FAKE_OIDC_URL)
    return (await adapter()?.signIn(provider)) ?? UNAVAILABLE;
  const deps =
    provider === 'google' && offeredSignIns().includes('google') ? googleOAuthDeps() : null;
  return deps ? signInWithGoogleOAuth(deps) : UNAVAILABLE;
}

/** Links a provider account to the signed-in account (Security settings). A cancelled sheet links nothing. */
export async function linkWithProvider(provider: SocialProvider): Promise<ProviderOutcome> {
  return (await adapter()?.link(provider)) ?? UNAVAILABLE;
}

/** The copy for a sign-in that threw: the native Google module's "no account on this phone" code, otherwise the common failure copy. */
export function providerFailureKey(failure: unknown): CopyKey {
  const code = (failure as { code?: unknown } | null)?.code;
  return code === 'ERR_NO_ACCOUNT' ? 'authErrGoogleNoAccount' : authFailureKey(failure);
}

/** The copy for a provider outcome that is not a sign-in: null for signed_in and for a cancelled sheet. */
export function providerOutcomeKey(outcome: ProviderOutcome): CopyKey | null {
  switch (outcome.status) {
    case 'signed_in':
    case 'cancelled':
    case 'redirecting':
      return null;
    case 'account_exists':
      return 'authErrProviderExists';
    case 'closed':
      return 'authErrClosed';
    default:
      return 'authErrProviderFailed';
  }
}
