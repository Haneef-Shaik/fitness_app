import { isServerRefusal, outcomeOf } from '../session-outcome';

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
    ['unauthorised (401)', { status: 401 }],
    [
      'the missing-session error of the auth client',
      { name: 'AuthSessionMissingError', status: 400 },
    ],
    ['an expired or rejected token on PostgREST', { code: 'PGRST301' }],
    ['permission denied on a banned or disabled account', { code: '42501', status: 403 }],
  ])('%s is a refusal', (_, error) => expect(isServerRefusal(error)).toBe(true));

  it.each([
    ['no HTTP answer (status 0)', { name: 'AuthRetryableFetchError', status: 0 }],
    ['a gateway 502', { name: 'AuthRetryableFetchError', status: 502 }],
    ['a server error 500', { status: 500 }],
    ['too many requests (429)', { status: 429, code: 'over_request_rate_limit' }],
    ['a request timeout (408)', { status: 408 }],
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
    expect(await outcomeOf(Promise.reject({ status: 401 }))).toEqual({ kind: 'refused' });
  });
});
