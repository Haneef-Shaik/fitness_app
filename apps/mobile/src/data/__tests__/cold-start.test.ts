import { readStoredSession, isExpired } from '../stored-session';
import { resolveColdStart, COLD_START_WAIT_MS, type ColdStartDeps } from '../cold-start';

// MB-1.offline boxes 1 and 2: the start decision for a stored sign-in, with the renewal failing by network, by the server's
// refusal and by timeout. The real auth client's behaviour these rest on is pinned in auth-refresh-mechanism.test.ts.

const USER = '00000000-0000-4000-8000-000000000001';
const NOW = 1_800_000_000_000;
const HOUR_S = 3600;
const stored = (expiresInS: number) => ({ userId: USER, expiresAt: NOW / 1000 + expiresInS });
const session = { user: { id: USER } } as never;
const never = () => new Promise<never>(() => {});

function deps(over: Partial<ColdStartDeps> = {}): ColdStartDeps & { admits: jest.Mock } {
  return {
    readStored: async () => stored(-2 * HOUR_S),
    getSession: never,
    admits: jest.fn(async () => true),
    now: () => NOW,
    ...over,
  } as ColdStartDeps & { admits: jest.Mock };
}
const answer = (error: unknown, session: unknown = null) => ({ data: { session }, error }) as never;

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

describe('a stored sign-in more than one hour old and no network', () => {
  it('opens the admitted account offline when the renewal fails by network (answers after the library retries)', async () => {
    const d = deps({
      getSession: async () => answer({ name: 'AuthRetryableFetchError', status: 0 }),
    });
    const result = await resolveColdStart(d);
    expect(result).toMatchObject({ kind: 'offline', userId: USER });
  });

  it('opens it offline when the renewal does not answer within the wait (the 25 s library retry), and keeps the late answer', async () => {
    let late: (v: unknown) => void = () => {};
    const d = deps({ getSession: () => new Promise((resolve) => (late = resolve)) as never });
    const pending = resolveColdStart(d);
    await jest.advanceTimersByTimeAsync(COLD_START_WAIT_MS - 1);
    let state = 'waiting';
    void pending.then(() => (state = 'done'));
    await jest.advanceTimersByTimeAsync(0);
    expect(state).toBe('waiting');
    await jest.advanceTimersByTimeAsync(2);
    const result = await pending;
    expect(result.kind).toBe('offline');
    // the renewal that finishes later is reported through `settled`, so a refusal can still close the workspace
    late(answer({ status: 400, code: 'user_banned' }));
    const offline = result as Extract<typeof result, { kind: 'offline' }>;
    await expect(offline.settled).resolves.toEqual({ kind: 'refused' });
  });

  it('keeps the wait under the 3 s the phone gets to open Today', () => {
    expect(COLD_START_WAIT_MS).toBeLessThanOrEqual(1500);
  });

  it('a gateway error (5xx) is "could not ask" too: offline, not refused', async () => {
    const d = deps({
      getSession: async () => answer({ name: 'AuthRetryableFetchError', status: 503 }),
    });
    expect((await resolveColdStart(d)).kind).toBe('offline');
  });

  it('a server refusal is refused, with the stored account named so its cache can be cleared (D17)', async () => {
    const d = deps({
      getSession: async () => answer({ status: 400, code: 'refresh_token_not_found' }),
    });
    expect(await resolveColdStart(d)).toEqual({ kind: 'refused', userId: USER });
    expect(d.admits).not.toHaveBeenCalled();
  });

  it('a banned account (403) is refused, not opened from its cache', async () => {
    const d = deps({ getSession: async () => answer({ status: 403, code: 'user_banned' }) });
    expect(await resolveColdStart(d)).toEqual({ kind: 'refused', userId: USER });
  });

  it('an account this device never admitted is not opened from a cache: it is not_admitted, offline or not', async () => {
    const d = deps({
      getSession: async () => answer({ name: 'AuthRetryableFetchError', status: 0 }),
      admits: jest.fn(async () => false),
    });
    expect(await resolveColdStart(d)).toEqual({ kind: 'not_admitted', userId: USER });
    const slow = deps({ admits: jest.fn(async () => false) });
    const pending = resolveColdStart(slow);
    await jest.advanceTimersByTimeAsync(COLD_START_WAIT_MS + 1);
    expect(await pending).toEqual({ kind: 'not_admitted', userId: USER });
  });

  it('a failing admission check is "not admitted", never "admitted"', async () => {
    const d = deps({
      admits: jest.fn(async () => {
        throw new Error('keychain');
      }),
    });
    const pending = resolveColdStart(d);
    await jest.advanceTimersByTimeAsync(COLD_START_WAIT_MS + 1);
    expect(await pending).toEqual({ kind: 'not_admitted', userId: USER });
  });

  it('a renewal that succeeds in time is online with the new session', async () => {
    const d = deps({ getSession: async () => answer(null, session) });
    expect(await resolveColdStart(d)).toEqual({ kind: 'online', session });
  });
});

describe('boundaries', () => {
  it('a refusal that answers before the wait is over is refused, not opened offline', async () => {
    const d = deps({
      getSession: () =>
        new Promise((resolve) =>
          setTimeout(() => resolve(answer({ status: 403, code: 'user_banned' })), 800),
        ),
    });
    const pending = resolveColdStart(d);
    await jest.advanceTimersByTimeAsync(COLD_START_WAIT_MS);
    expect(await pending).toEqual({ kind: 'refused', userId: USER });
  });

  it('a success that answers before the wait is over is online', async () => {
    const d = deps({
      getSession: () =>
        new Promise((resolve) => setTimeout(() => resolve(answer(null, session)), 1100)),
    });
    const pending = resolveColdStart(d);
    await jest.advanceTimersByTimeAsync(COLD_START_WAIT_MS);
    expect(await pending).toEqual({ kind: 'online', session });
  });

  it('a client call that throws is "could not ask"', async () => {
    const d = deps({
      getSession: () => {
        throw new Error('storage');
      },
    });
    expect((await resolveColdStart(d)).kind).toBe('offline');
  });

  it('a refusal with nothing stored is signed out, and "no session" with an account stored is signed out too', async () => {
    expect(
      await resolveColdStart(
        deps({
          readStored: async () => null,
          getSession: async () => answer({ status: 400, code: 'user_banned' }),
        }),
      ),
    ).toEqual({ kind: 'signed_out' });
    expect(await resolveColdStart(deps({ getSession: async () => answer(null) }))).toEqual({
      kind: 'signed_out',
    });
  });

  it('a phone clock far ahead makes the stored token look long expired: the start is offline, never a wipe or a refusal', async () => {
    const d = deps({
      readStored: async () => stored(-10 * 365 * 24 * 3600),
      getSession: () => new Promise(() => {}),
    });
    const pending = resolveColdStart(d);
    await jest.advanceTimersByTimeAsync(COLD_START_WAIT_MS + 1);
    expect((await pending).kind).toBe('offline');
  });

  it('a phone clock far behind makes the stored token look valid: the client answers from storage, online', async () => {
    const d = deps({
      readStored: async () => stored(10 * 365 * 24 * 3600),
      getSession: async () => answer(null, session),
    });
    expect(await resolveColdStart(d)).toEqual({ kind: 'online', session });
  });

  it('a stored token with 90 s left is not expired, one with 89.9 s left is', () => {
    expect(isExpired({ userId: USER, expiresAt: NOW / 1000 + 90 }, NOW)).toBe(false);
    expect(isExpired({ userId: USER, expiresAt: NOW / 1000 + 89.9 }, NOW)).toBe(true);
  });
});

describe('other starts', () => {
  it('a stored sign-in the client no longer holds is reported lost, so its copies can go (G19.cold)', async () => {
    const lost = jest.fn();
    await resolveColdStart(deps({ getSession: async () => answer(null), lost }));
    expect(lost).toHaveBeenCalledWith(USER);
  });

  it('an unreachable or refused answer reports nothing lost', async () => {
    const lost = jest.fn();
    await resolveColdStart(
      deps({
        getSession: async () => answer({ name: 'AuthRetryableFetchError', status: 0 }),
        lost,
      }),
    );
    await resolveColdStart(
      deps({ getSession: async () => answer({ status: 400, code: 'user_banned' }), lost }),
    );
    expect(lost).not.toHaveBeenCalled();
  });

  it('a stored sign-in that has not expired is read from the client without a time limit', async () => {
    const d = deps({
      readStored: async () => stored(HOUR_S / 2),
      getSession: () =>
        new Promise((resolve) => setTimeout(() => resolve(answer(null, session)), 5000)),
    });
    const pending = resolveColdStart(d);
    await jest.advanceTimersByTimeAsync(5001);
    expect(await pending).toEqual({ kind: 'online', session });
  });

  it('nothing stored and no session is signed out', async () => {
    const d = deps({ readStored: async () => null, getSession: async () => answer(null) });
    expect(await resolveColdStart(d)).toEqual({ kind: 'signed_out' });
  });

  it('nothing stored and an unreachable answer is signed out, never an offline open of nobody', async () => {
    const d = deps({
      readStored: async () => null,
      getSession: async () => answer({ name: 'AuthRetryableFetchError', status: 0 }),
    });
    expect(await resolveColdStart(d)).toEqual({ kind: 'signed_out' });
  });

  it('an unreadable store is no stored session: the client decides alone', async () => {
    const d = deps({
      readStored: async () => {
        throw new Error('keychain');
      },
      getSession: async () => answer(null, session),
    });
    expect(await resolveColdStart(d)).toEqual({ kind: 'online', session });
  });
});

describe('stored session', () => {
  const read = (value: string | null) =>
    readStoredSession({ getItem: async () => value }, 'sb-x-auth-token');
  it('reads the account and expiry without keeping any token', async () => {
    const got = await read(
      JSON.stringify({
        access_token: 'a',
        refresh_token: 'r',
        expires_at: 123,
        user: { id: USER },
      }),
    );
    expect(got).toEqual({ userId: USER, expiresAt: 123 });
    expect(JSON.stringify(got)).not.toMatch(/"a"|"r"/);
  });
  it.each([
    ['nothing stored', null],
    ['not JSON', '{oops'],
    ['no user', JSON.stringify({ access_token: 'a', refresh_token: 'r', expires_at: 1 })],
    [
      'a user id that is not a uuid',
      JSON.stringify({ refresh_token: 'r', expires_at: 1, user: { id: '../x' } }),
    ],
    ['no refresh token', JSON.stringify({ expires_at: 1, user: { id: USER } })],
    [
      'an expiry that is not a number',
      JSON.stringify({ refresh_token: 'r', expires_at: 'soon', user: { id: USER } }),
    ],
  ])('%s is no stored session', async (_, value) => expect(await read(value)).toBeNull());

  it('expired means within the margin of the end, as the client counts it', () => {
    expect(isExpired({ userId: USER, expiresAt: NOW / 1000 + 100 }, NOW)).toBe(false);
    expect(isExpired({ userId: USER, expiresAt: NOW / 1000 + 5 }, NOW)).toBe(true);
    expect(isExpired({ userId: USER, expiresAt: NOW / 1000 - 1 }, NOW)).toBe(true);
  });
});

describe('a refusal that says the account was erased (AC30)', () => {
  it('carries the erasure to the start decision, and only then', async () => {
    const erased = await resolveColdStart(
      deps({ getSession: async () => answer({ status: 403, code: 'user_not_found' }) }),
    );
    expect(erased).toEqual({ kind: 'refused', userId: USER, erased: true });
    const banned = await resolveColdStart(
      deps({ getSession: async () => answer({ status: 403, code: 'user_banned' }) }),
    );
    expect(banned).toEqual({ kind: 'refused', userId: USER });
  });
});
