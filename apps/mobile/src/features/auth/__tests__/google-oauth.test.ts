import { googleOAuthOffered, signInWithGoogleOAuth, type GoogleOAuthDeps } from '../google-oauth';

const REDIRECT = 'fitlog://auth/callback';
const GOOGLE_URL = 'https://staging.example.supabase.co/auth/v1/authorize?provider=google';

function deps(over: Partial<GoogleOAuthDeps> = {}) {
  const base = {
    platform: 'android' as const,
    redirectTo: REDIRECT,
    auth: {
      signInWithOAuth: jest.fn(async () => ({ data: { url: GOOGLE_URL }, error: null })),
    },
    openAuthSession: jest.fn(async () => ({ type: 'success', url: `${REDIRECT}?code=abc` })),
    finish: jest.fn(async () => true),
    hasSession: jest.fn(async () => false),
  };
  return { ...base, ...over } as typeof base;
}

describe('Google sign-in through Supabase Auth (PKCE, in-app browser)', () => {
  it('asks Supabase for the Google page with the app callback, without leaving the app, and the account picker', async () => {
    const d = deps();
    await signInWithGoogleOAuth(d);
    expect(d.auth.signInWithOAuth).toHaveBeenCalledWith({
      provider: 'google',
      options: {
        redirectTo: REDIRECT,
        skipBrowserRedirect: true,
        queryParams: { prompt: 'select_account' },
      },
    });
    expect(d.openAuthSession).toHaveBeenCalledWith(GOOGLE_URL, REDIRECT);
  });

  it('finishes the sign-in with the callback URL the browser came back with', async () => {
    const d = deps();
    await expect(signInWithGoogleOAuth(d)).resolves.toEqual({ status: 'signed_in' });
    expect(d.finish).toHaveBeenCalledWith(`${REDIRECT}?code=abc`);
  });

  it.each(['cancel', 'dismiss', 'locked'])(
    'a closed browser (%s) is a cancel: nothing is finished and nothing is said',
    async (type) => {
      const d = deps({ openAuthSession: jest.fn(async () => ({ type })) });
      await expect(signInWithGoogleOAuth(d)).resolves.toEqual({ status: 'cancelled' });
      expect(d.finish).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['in the query', `${REDIRECT}?error=server_error&error_description=Error+creating+identity`],
    [
      'in the fragment',
      `${REDIRECT}#error=server_error&error_code=unexpected_failure&error_description=Error%20creating%20identity`,
    ],
  ])(
    'the server refusing a second identity for a registered email (%s) is account_exists, never a merge',
    async (_where, url) => {
      const d = deps({ openAuthSession: jest.fn(async () => ({ type: 'success', url })) });
      await expect(signInWithGoogleOAuth(d)).resolves.toEqual({ status: 'account_exists' });
      expect(d.finish).not.toHaveBeenCalled();
    },
  );

  it.each(['access_denied', 'user_cancelled_login', 'user_cancelled_authorize'])(
    'cancelling on Google’s own page (%s) is a cancel too: nothing is said',
    async (code) => {
      const url = `${REDIRECT}?error=${code}&error_description=denied`;
      const d = deps({ openAuthSession: jest.fn(async () => ({ type: 'success', url })) });
      await expect(signInWithGoogleOAuth(d)).resolves.toEqual({ status: 'cancelled' });
      expect(d.finish).not.toHaveBeenCalled();
    },
  );

  // The person has just proved to Google that the address is theirs, so they may be told what happened to the account.
  it('a closed account is reported as closed, not as a cancel (Auth sends access_denied for both)', async () => {
    const url = `${REDIRECT}?error=access_denied&error_code=user_banned&error_description=User+is+banned`;
    const d = deps({ openAuthSession: jest.fn(async () => ({ type: 'success', url })) });
    await expect(signInWithGoogleOAuth(d)).resolves.toEqual({ status: 'closed' });
    expect(d.finish).not.toHaveBeenCalled();
  });

  it('any other error in the callback is a failure with its code, and nothing is finished', async () => {
    const url = `${REDIRECT}?error=server_error&error_description=Unexpected+failure`;
    const d = deps({ openAuthSession: jest.fn(async () => ({ type: 'success', url })) });
    await expect(signInWithGoogleOAuth(d)).resolves.toEqual({
      status: 'failed',
      reason: 'server_error',
    });
    expect(d.finish).not.toHaveBeenCalled();
  });

  it('is signed in when the app’s own deep-link listener exchanged the code first', async () => {
    const d = deps({ finish: jest.fn(async () => false), hasSession: jest.fn(async () => true) });
    await expect(signInWithGoogleOAuth(d)).resolves.toEqual({ status: 'signed_in' });
  });

  it('a closed browser after the listener already signed the member in still counts as signed in', async () => {
    const d = deps({
      openAuthSession: jest.fn(async () => ({ type: 'dismiss' })),
      hasSession: jest.fn(async () => true),
    });
    await expect(signInWithGoogleOAuth(d)).resolves.toEqual({ status: 'signed_in' });
  });

  it('fails when Supabase gives no page, refuses, or the code cannot be exchanged', async () => {
    const noUrl = deps({
      auth: { signInWithOAuth: jest.fn(async () => ({ data: { url: null }, error: null })) },
    });
    await expect(signInWithGoogleOAuth(noUrl)).resolves.toMatchObject({ status: 'failed' });
    expect(noUrl.openAuthSession).not.toHaveBeenCalled();
    const refused = deps({
      auth: {
        signInWithOAuth: jest.fn(async () => ({
          data: { url: null },
          error: { message: 'provider is not enabled', code: 'validation_failed' },
        })),
      },
    });
    await expect(signInWithGoogleOAuth(refused)).resolves.toEqual({
      status: 'failed',
      reason: 'validation_failed',
    });
    const unexchanged = deps({ finish: jest.fn(async () => false) });
    await expect(signInWithGoogleOAuth(unexchanged)).resolves.toEqual({
      status: 'failed',
      reason: 'exchange_failed',
    });
  });

  it('on the web hands the whole page to Supabase, which comes back to the callback route', async () => {
    const d = deps({ platform: 'web' });
    await expect(signInWithGoogleOAuth(d)).resolves.toEqual({ status: 'redirecting' });
    expect(d.auth.signInWithOAuth).toHaveBeenCalledWith({
      provider: 'google',
      options: { redirectTo: REDIRECT, queryParams: { prompt: 'select_account' } },
    });
    expect(d.openAuthSession).not.toHaveBeenCalled();
  });
});

describe('when Google is offered', () => {
  it('only where the backend is configured and the environment has Google set up', () => {
    expect(googleOAuthOffered(true, 'web-client.apps.googleusercontent.com')).toBe(true);
    expect(googleOAuthOffered(true, '  ')).toBe(false);
    expect(googleOAuthOffered(true, undefined)).toBe(false);
    expect(googleOAuthOffered(false, 'web-client.apps.googleusercontent.com')).toBe(false);
  });
});
