import type { ProviderConfiguration, ProviderSlot } from '@/data/identity-providers';

// LOCAL TEST SOURCE, never part of a normal build (see provider-sign-in.ts). It stands in for the native Google and
// Apple sheets in local journeys: it asks the local fake OpenID issuer for an ID token carrying the hashed nonce, and
// maps both providers to the fake issuer's slot in a disposable Supabase project (GoTrue's generic OIDC slot, which runs
// the same ID-token and nonce verification). Only a plain http URL is accepted, so it cannot be pointed at a real host.

const FAKE_AUTH_PROVIDER = 'keycloak';
// Only this machine as the emulator or a simulator sees it. Not a LAN address, which is another machine.
const LOCAL_URL = /^http:\/\/(?:10\.0\.2\.2|127\.0\.0\.1|localhost):\d{1,5}$/;

export function fakeProviderConfiguration(issuerUrl: string): ProviderConfiguration {
  if (!LOCAL_URL.test(issuerUrl))
    throw new Error('The fake issuer must be a local http://host:port URL');
  const slot: ProviderSlot = {
    authProvider: FAKE_AUTH_PROVIDER,
    async credential({ provider, hashedNonce }) {
      const response = await fetch(
        `${issuerUrl}/mint?provider=${encodeURIComponent(provider)}&nonce=${encodeURIComponent(hashedNonce)}`,
      );
      if (response.status === 204) return null; // the journey driver cancels the sheet
      if (!response.ok) throw new Error(`The fake issuer answered ${response.status}`);
      const body = (await response.json()) as { idToken?: unknown };
      if (typeof body.idToken !== 'string') throw new Error('The fake issuer sent no token');
      return { idToken: body.idToken };
    },
  };
  return { google: slot, apple: slot };
}
