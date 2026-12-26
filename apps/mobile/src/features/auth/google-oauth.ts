import type { ProviderOutcome } from '@/data/identity-providers';

// Google sign-in and sign-up through Supabase Auth's own OAuth flow (owner's choice, 21 Dec 2026): Supabase sends the
// member to Google and back, with PKCE, so the app holds no Google SDK, no client secret and no signing-key tie-in. The
// Google page opens in an in-app browser tab; Supabase returns to the app's callback URL with a one-time code, and the
// same callback handler that finishes email links exchanges it (it accepts only a PKCE code this device started).
//
// Accounts are never merged (PRD 5.1): when the Google email already belongs to an account, the server's identity guard
// refuses the new identity and Supabase comes back with "Error creating identity"; the member is told to log in instead.

/** What the flow needs; the real pieces are wired in provider-sign-in.ts, tests pass fakes. */
export interface GoogleOAuthDeps {
  readonly platform: 'android' | 'ios' | 'web' | string;
  readonly redirectTo: string;
  readonly auth: {
    signInWithOAuth(credentials: {
      provider: 'google';
      options: {
        redirectTo: string;
        skipBrowserRedirect?: boolean;
        queryParams?: Record<string, string>;
      };
    }): Promise<{
      data: { url: string | null } | null;
      error: { message: string; code?: string | undefined } | null;
    }>;
  };
  /** Opens the page in an in-app browser and resolves when it returns to `redirectTo` or is closed. */
  openAuthSession(url: string, redirectTo: string): Promise<{ type: string; url?: string }>;
  /** Exchanges the callback's code for a session; false when the URL is not a valid callback. */
  finish(url: string): Promise<boolean>;
  /**
   * Whether a session exists now. On Android the app's own deep-link listener (MemberProvider) sees the same callback and
   * may exchange the code first; the sign-in then still succeeded, and this says so.
   */
  hasSession(): Promise<boolean>;
}

// Always show Google's account chooser, so a phone with two Google accounts can pick the right one.
const QUERY = { prompt: 'select_account' } as const;
const IDENTITY_REFUSED = /error creating identity/i;
// What Google and Supabase send back when the member cancels on Google's own page.
const CANCELLED = new Set(['access_denied', 'user_cancelled_login', 'user_cancelled_authorize']);

/** The error a callback URL carries, from its query or its fragment; null when it carries none. */
function callbackError(url: string): { code: string; detail: string; description: string } | null {
  const parts = url.split(/[?#]/).slice(1).join('&');
  const params = new URLSearchParams(parts);
  const code = params.get('error');
  if (!code) return null;
  return {
    code,
    detail: params.get('error_code') ?? '',
    description: params.get('error_description') ?? '',
  };
}

export async function signInWithGoogleOAuth(deps: GoogleOAuthDeps): Promise<ProviderOutcome> {
  const web = deps.platform === 'web';
  const { data, error } = await deps.auth.signInWithOAuth({
    provider: 'google',
    options: web
      ? { redirectTo: deps.redirectTo, queryParams: QUERY }
      : { redirectTo: deps.redirectTo, skipBrowserRedirect: true, queryParams: QUERY },
  });
  if (error) return { status: 'failed', reason: error.code ?? error.message };
  // On the web the page itself goes to Google and comes back to the callback route: nothing more happens here.
  if (web) return { status: 'redirecting' };
  if (!data?.url) return { status: 'failed', reason: 'no_url' };

  const result = await deps.openAuthSession(data.url, deps.redirectTo);
  if (result.type !== 'success' || !result.url)
    return (await deps.hasSession()) ? { status: 'signed_in' } : { status: 'cancelled' };
  const failure = callbackError(result.url);
  if (failure) {
    if (IDENTITY_REFUSED.test(failure.description)) return { status: 'account_exists' };
    // Before the cancels: Auth sends a closed account back as access_denied too.
    if (failure.detail === 'user_banned') return { status: 'closed' };
    return CANCELLED.has(failure.code)
      ? { status: 'cancelled' }
      : { status: 'failed', reason: failure.code };
  }
  if ((await deps.finish(result.url)) || (await deps.hasSession())) return { status: 'signed_in' };
  return { status: 'failed', reason: 'exchange_failed' };
}

/**
 * Google is offered where the build talks to a backend and its environment has Google set up. The public web client id
 * (`EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`) is that marker: it is set only for an environment whose Supabase project has the
 * Google provider enabled with it (staging today).
 */
export function googleOAuthOffered(backend: boolean, webClientId: string | undefined): boolean {
  return backend && Boolean(webClientId?.trim());
}
