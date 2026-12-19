import { isErasure, isServerRefusal, outcomeOf } from '../session-outcome';

// What a failed renewal of the sign-in means (MB-1.offline, D15 and D17): only an answer from the server that takes the
// session back is a refusal. Everything else (no answer, a gateway error, a timeout, a reply nobody can read) is "could not
// ask", and never discards the session.

describe('isServerRefusal', () => {
  it.each([
    [
      'refresh token not found (400)',
      { name: 'AuthApiError', status: 400, code: 'refresh_token_not_found' },
    ],
    ['session not found (400)', { status: 400, code: 'session_not_found' }],
    ['banned user (403)', { status: 403, code: 'user_banned' }],
    ['user not found (403)', { status: 403, code: 'user_not_found' }],
    ['permission denied on a banned account (403, 42501)', { code: '42501', status: 403 }],
  ])('%s is a refusal', (_, error) => expect(isServerRefusal(error)).toBe(true));

  it.each([
    ['no HTTP answer (status 0)', { name: 'AuthRetryableFetchError', status: 0 }],
    ['a gateway 502', { name: 'AuthRetryableFetchError', status: 502 }],
    ['a server error 500', { status: 500 }],
    ['too many requests (429)', { status: 429, code: 'over_request_rate_limit' }],
    ['a request timeout (408)', { status: 408 }],
    ['a bare 401 from a gateway or a rotated key', { status: 401 }],
    [
      'a bad access token (401, bad_jwt): a wrong clock sends the same',
      { status: 401, code: 'bad_jwt' },
    ],
    ['no authorization header (401)', { status: 401, code: 'no_authorization' }],
    ['an expired token on PostgREST (PGRST301)', { status: 401, code: 'PGRST301' }],
    ['PostgREST JWT errors PGRST302 and PGRST303', { code: 'PGRST302' }],
    ['PostgREST claims check failed', { code: 'PGRST303' }],
    ['a bare 403 from a proxy or firewall', { status: 403 }],
    ['a bare 404 (a backend that has moved on from this build)', { status: 404 }],
    ['a missing function (404 PGRST202)', { status: 404, code: 'PGRST202' }],
    ['proxy authentication required (407)', { status: 407 }],
    ['a captive portal (511)', { status: 511 }],
    [
      'a refused write (403 42501 is the only 403 that counts, a 400 is not)',
      { status: 400, code: '42501' },
    ],
    ['an invalid request (400, validation_failed)', { status: 400, code: 'validation_failed' }],
    [
      'a refresh token used twice (a race, not a taking back)',
      { status: 400, code: 'refresh_token_already_used' },
    ],
    [
      "the auth client's own missing-session error",
      { name: 'AuthSessionMissingError', status: 400 },
    ],
    ['a raw network error', new TypeError('Network request failed')],
    ['our own wait running out', Object.assign(new Error('timed out'), { status: 0 })],
    ['an unknown shape', 'fetch failed'],
    ['nothing', null],
    ['an error with no status and no code', new Error('boom')],
  ])('%s is not a refusal', (_, error) => expect(isServerRefusal(error)).toBe(false));
});

describe('outcomeOf', () => {
  const session = { user: { id: 'u' } } as never;
  it('a session is a session', async () => {
    expect(await outcomeOf(Promise.resolve({ data: { session }, error: null }))).toEqual({
      kind: 'session',
      session,
    });
  });
  it('no session and no error is signed out', async () => {
    expect(await outcomeOf(Promise.resolve({ data: { session: null }, error: null }))).toEqual({
      kind: 'signed_out',
    });
  });
  it('a refusal is a refusal', async () => {
    expect(
      await outcomeOf(
        Promise.resolve({
          data: { session: null },
          error: { status: 400, code: 'refresh_token_not_found' },
        }),
      ),
    ).toEqual({ kind: 'refused' });
  });
  it('a network error is unreachable, never a refusal', async () => {
    expect(
      await outcomeOf(
        Promise.resolve({
          data: { session: null },
          error: { name: 'AuthRetryableFetchError', status: 0 },
        }),
      ),
    ).toEqual({ kind: 'unreachable' });
  });
  it('a call that throws is unreachable unless the throw is a refusal', async () => {
    expect(await outcomeOf(Promise.reject(new TypeError('Network request failed')))).toEqual({
      kind: 'unreachable',
    });
    expect(await outcomeOf(Promise.reject({ code: 'PGRST301' }))).toEqual({ kind: 'unreachable' });
    expect(await outcomeOf(Promise.reject({ code: 'session_not_found' }))).toEqual({
      kind: 'refused',
    });
  });
});

describe('isErasure (AC30): only user_not_found says the account no longer exists', () => {
  it('user_not_found is an erasure', () =>
    expect(isErasure({ status: 403, code: 'user_not_found' })).toBe(true));
  it.each([
    ['a disabled account', { status: 403, code: 'user_banned' }],
    ['a revoked session', { status: 400, code: 'session_not_found' }],
    [
      'a refresh token the server no longer knows (a deleted user and a revoked one read alike)',
      { status: 400, code: 'refresh_token_not_found' },
    ],
    ['no answer', { status: 0 }],
  ])('%s is not an erasure', (_, error) => expect(isErasure(error)).toBe(false));
  it('is false for anything that is not an object', () => {
    expect(isErasure(null)).toBe(false);
    expect(isErasure('user_not_found')).toBe(false);
  });
  it('a renewal refused with user_not_found says so; any other refusal does not', async () => {
    await expect(
      outcomeOf(
        Promise.resolve({
          data: { session: null },
          error: { status: 403, code: 'user_not_found' },
        }),
      ),
    ).resolves.toEqual({ kind: 'refused', erased: true });
    await expect(
      outcomeOf(
        Promise.resolve({ data: { session: null }, error: { status: 403, code: 'user_banned' } }),
      ),
    ).resolves.toEqual({ kind: 'refused' });
  });
});
