import { requireNativeModule } from 'expo';
import type { ProviderSlot } from '@/data/identity-providers';

// The real Google credential source (MB-1.google). It is the platform part behind MB-1's CredentialSource seam: it asks
// the Android Credential Manager "Sign in with Google" sheet, through the local native module
// modules/fitlog-google-credential, for a Google ID token whose `nonce` claim is the hashed nonce the adapter gives it.
// Auth verifies the token and the raw nonce; nothing here reads or keeps a secret. The web client id is public by design
// (Android ID tokens carry it as their audience), and there is no client secret on the device.

/** What the native module offers. A cancelled sheet resolves to null; every other failure rejects with a coded error. */
export interface NativeGoogleCredential {
  signIn(webClientId: string, hashedNonce: string): Promise<string | null>;
}

/** The compiled native module; it exists only in an Android build made with it, and is loaded on first use. */
export function loadNativeGoogle(): NativeGoogleCredential {
  return requireNativeModule<NativeGoogleCredential>('FitlogGoogleCredential');
}

/** The Supabase Auth `google` slot backed by the native sheet. `load` is injectable so tests need no native code. */
export function googleProviderSlot(
  webClientId: string,
  load: () => NativeGoogleCredential = loadNativeGoogle,
): ProviderSlot {
  const clientId = webClientId.trim();
  if (!clientId) throw new Error('Google sign-in needs the web client id');
  return {
    authProvider: 'google',
    async credential({ provider, hashedNonce }) {
      if (provider !== 'google') throw new Error('This source serves Google only');
      const idToken = await load().signIn(clientId, hashedNonce);
      if (idToken === null) return null;
      if (typeof idToken !== 'string' || idToken.trim() === '')
        throw new Error('The Google sheet returned no token');
      return { idToken };
    },
  };
}
