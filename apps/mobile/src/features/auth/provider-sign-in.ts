import * as Crypto from 'expo-crypto';
import {
  createProviderAdapter,
  type NonceTools,
  type ProviderAuthClient,
  type ProviderConfiguration,
  type ProviderOutcome,
  type SocialProvider,
} from '@/data/identity-providers';
import { supabase } from '@/lib/supabase';
import type { CopyKey } from '@/lib/i18n';
import type * as FakeCredentialsModule from './fake-credentials';

// Google and Apple sign-in (MB-1's adapter) behind the welcome screen's buttons. The native Google and Apple SDK calls
// need native dependencies and real provider credentials, which belong to the owner (OW) and the platform lane: until
// they exist the app has no credential source, `providerConfiguration()` is null and the buttons are not drawn.
//
// A build made with EXPO_PUBLIC_AUTH_FAKE_OIDC_URL=http://<host>:<port> gets a source that asks the local fake OpenID
// issuer (scripts/backend and docs/evidence/SC-5) for an ID token, mapped to the fake issuer's slot in a disposable local
// Supabase project. It is for local journeys only. The flag test below is a literal comparison the bundler folds, so a
// normal build drops the branch and the module inside it: the fake source never ships.

export const FAKE_ISSUER_URL = process.env.EXPO_PUBLIC_AUTH_FAKE_OIDC_URL;

export function providerConfiguration(): ProviderConfiguration | null {
  if (process.env.EXPO_PUBLIC_AUTH_FAKE_OIDC_URL) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- required only inside the inline flag test, so normal builds drop the fake source
    const { fakeProviderConfiguration } =
      require('./fake-credentials') as typeof FakeCredentialsModule;
    return fakeProviderConfiguration(process.env.EXPO_PUBLIC_AUTH_FAKE_OIDC_URL);
  }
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

/** Signs in (or up) with a provider. Resolves to the adapter's outcome; a missing backend or source is a failure. */
export async function signInWithProvider(provider: SocialProvider): Promise<ProviderOutcome> {
  const configuration = providerConfiguration();
  if (!configuration || !supabase) return { status: 'failed', reason: 'unavailable' };
  const adapter = createProviderAdapter(
    configuration,
    supabase.auth as unknown as ProviderAuthClient,
    () => Promise.resolve({ error: null }),
    nonceTools,
  );
  return adapter.signIn(provider);
}

/** The copy for a provider outcome that is not a sign-in: null for signed_in and for a cancelled sheet. */
export function providerOutcomeKey(outcome: ProviderOutcome): CopyKey | null {
  switch (outcome.status) {
    case 'signed_in':
    case 'cancelled':
      return null;
    case 'account_exists':
      return 'authErrProviderExists';
    default:
      return 'authErrProviderFailed';
  }
}
