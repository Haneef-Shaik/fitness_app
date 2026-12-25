// Google and Apple sign-in and linking behind one adapter (MB-1, PRD 5.1). A credential source is the platform part: the
// native Google or Apple SDK in the app, or the local fake issuer in tests. It returns the provider's ID token for a hashed
// nonce. The adapter sends the token and the raw nonce to Supabase Auth, which verifies both. No user-facing text lives
// here: callers map each status to a translated message.

export type SocialProvider = 'google' | 'apple';
export interface ProviderCredential {
  readonly idToken: string;
  readonly accessToken?: string;
}
/** Resolves to null when the member cancels the provider sheet. */
export type CredentialSource = (request: {
  provider: SocialProvider;
  hashedNonce: string;
}) => Promise<ProviderCredential | null>;
/** `authProvider` is the Supabase Auth provider slot: 'google' and 'apple' in the app; the local test configuration maps both to its fake issuer. */
export interface ProviderSlot {
  readonly authProvider: string;
  readonly credential: CredentialSource;
}
export type ProviderConfiguration = Readonly<Record<SocialProvider, ProviderSlot>>;
/** The providers a build can actually offer: a provider with no slot is unavailable, never faked. */
export type AvailableProviders = Readonly<Partial<Record<SocialProvider, ProviderSlot>>>;

interface AuthFailure {
  readonly message: string;
  readonly status?: number;
  readonly code?: string;
}
interface IdTokenCredentials {
  provider: string;
  token: string;
  nonce: string;
  access_token?: string;
}
/** The subset of the Supabase Auth client the adapter needs; the real client satisfies it. */
export interface ProviderAuthClient {
  signInWithIdToken(
    credentials: IdTokenCredentials,
  ): Promise<{ data: { session: unknown | null }; error: AuthFailure | null }>;
  linkIdentity(
    credentials: IdTokenCredentials,
  ): Promise<{ data: unknown; error: AuthFailure | null }>;
}
/** Records that this live session asked to link this provider account (public.begin_identity_link_v1(provider, subject)). */
export type BeginLink = (
  authProvider: string,
  subject: string,
) => Promise<{ error: AuthFailure | null }>;
export interface NonceTools {
  randomHex(bytes: number): string;
  sha256Hex(text: string): Promise<string>;
}

export type ProviderOutcome =
  | { readonly status: 'signed_in' | 'linked' | 'cancelled' }
  /** On the web the page itself has gone to the provider and will come back to the callback route. */
  | { readonly status: 'redirecting' }
  /** The provider's verified email already belongs to an account. Accounts are never merged automatically: the member
   * signs in to that account and links the provider from Security settings. */
  | { readonly status: 'account_exists' }
  /** The provider account is the member's, but their FitLog account was closed or switched off. */
  | { readonly status: 'closed' }
  | { readonly status: 'already_linked' | 'not_allowed' | 'failed'; readonly reason: string };

/** The provider account's subject (`sub`) from an ID token. Not a verification: Auth verifies the token itself, and the
 * server accepts the link only if the identity it creates has this subject. */
export function subjectOf(idToken: string): string | null {
  try {
    const payload = idToken.split('.')[1];
    if (!payload) return null;
    const json = JSON.parse(
      atob(
        payload
          .replace(/-/g, '+')
          .replace(/_/g, '/')
          .padEnd(Math.ceil(payload.length / 4) * 4, '='),
      ),
    ) as { sub?: unknown };
    return typeof json.sub === 'string' && json.sub.length > 0 && json.sub.length <= 255
      ? json.sub
      : null;
  } catch {
    return null;
  }
}

// Supabase Auth reports the server's link guard (private.guard_identity_link) as "Error creating identity".
const LINKING_REFUSED = /^error creating identity$/i;

function classify(error: AuthFailure): ProviderOutcome {
  if (error.status === 500 && LINKING_REFUSED.test(error.message))
    return { status: 'account_exists' };
  if (error.code === 'user_banned') return { status: 'closed' };
  return { status: 'failed', reason: error.code ?? error.message };
}

async function credentialFor(slot: ProviderSlot, provider: SocialProvider, nonce: NonceTools) {
  const raw = nonce.randomHex(32);
  const credential = await slot.credential({ provider, hashedNonce: await nonce.sha256Hex(raw) });
  return (
    credential && {
      provider: slot.authProvider,
      token: credential.idToken,
      nonce: raw,
      ...(credential.accessToken ? { access_token: credential.accessToken } : {}),
    }
  );
}

export const UNAVAILABLE: ProviderOutcome = { status: 'failed', reason: 'unavailable' };

export function createProviderAdapter(
  configuration: AvailableProviders,
  auth: ProviderAuthClient,
  beginLink: BeginLink,
  nonce: NonceTools,
) {
  return {
    /** Signs in, or creates a new account for a provider identity whose email is not already registered. */
    async signIn(provider: SocialProvider): Promise<ProviderOutcome> {
      const slot = configuration[provider];
      if (!slot) return UNAVAILABLE;
      const request = await credentialFor(slot, provider, nonce);
      if (!request) return { status: 'cancelled' };
      const { data, error } = await auth.signInWithIdToken(request);
      if (error) return classify(error);
      return data.session ? { status: 'signed_in' } : { status: 'failed', reason: 'no_session' };
    },
    /**
     * Links a provider account to the signed-in account. The member picks the provider account first; the server then
     * records a request for exactly that account, and accepts only an identity with that subject. A cancelled sheet
     * leaves no request behind.
     */
    async link(provider: SocialProvider): Promise<ProviderOutcome> {
      const slot = configuration[provider];
      if (!slot) return UNAVAILABLE;
      const request = await credentialFor(slot, provider, nonce);
      if (!request) return { status: 'cancelled' };
      const subject = subjectOf(request.token);
      if (!subject) return { status: 'failed', reason: 'invalid_token' };
      const intent = await beginLink(slot.authProvider, subject);
      if (intent.error)
        return intent.error.code === '23505'
          ? { status: 'already_linked', reason: intent.error.code }
          : { status: 'not_allowed', reason: intent.error.code ?? intent.error.message };
      const { error } = await auth.linkIdentity(request);
      if (!error) return { status: 'linked' };
      // An identity that belongs to another account is never moved: Auth refuses it (identity_already_exists).
      if (error.code === 'identity_already_exists')
        return { status: 'already_linked', reason: error.code };
      // Here the guard's refusal means the request expired or did not match: the member is already on their account.
      return classify(error).status === 'account_exists'
        ? { status: 'not_allowed', reason: 'link_request_expired' }
        : classify(error);
    },
  };
}
