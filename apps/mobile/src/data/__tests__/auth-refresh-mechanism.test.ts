import { createClient, type Session } from '@supabase/supabase-js';

// MB-1.offline: pins what the real auth client does on a cold start whose stored access token has run out and whose network
// is down. The cold-start logic (cold-start.ts) is built on these facts, so an upgrade of the library that changes any of
// them must fail here first. Nothing in this file is faked but the network (a fetch that fails) and the clock.

const URL = 'http://backend.invalid';
const OWNER = '00000000-0000-4000-8000-000000000001';

function memoryStorage(initial: Record<string, string>) {
  const kept = new Map(Object.entries(initial));
  return {
    kept,
    getItem: async (key: string) => kept.get(key) ?? null,
    setItem: async (key: string, value: string) => void kept.set(key, value),
    removeItem: async (key: string) => void kept.delete(key),
  };
}

const expiredSession = (): Session =>
  ({
    access_token: 'expired-access',
    refresh_token: 'refresh-1',
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) - 7200,
    user: { id: OWNER, email: 'a@example.com' },
  }) as unknown as Session;

function client(fetchImpl: typeof fetch, storage = memoryStorage({})) {
  const supabase = createClient(URL, 'anon', {
    auth: { storage, autoRefreshToken: false, persistSession: true, detectSessionInUrl: false },
    global: { fetch: fetchImpl },
  });
  return { supabase, storage };
}

const KEY = 'sb-backend-auth-token';
const noNetwork = jest.fn(async () => {
  throw new TypeError('Network request failed');
});

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

describe('a stored session whose access token ran out, with no network (library 2.118)', () => {
  it('getSession keeps waiting through the library retries (about 25 s), then answers no session with a retryable status-0 error', async () => {
    const storage = memoryStorage({ [KEY]: JSON.stringify(expiredSession()) });
    const { supabase } = client(noNetwork as unknown as typeof fetch, storage);
    let settled: unknown = 'pending';
    void supabase.auth.getSession().then((answer) => (settled = answer));
    await jest.advanceTimersByTimeAsync(10_000);
    expect(settled).toBe('pending');
    await jest.advanceTimersByTimeAsync(30_000);
    const answer = settled as {
      data: { session: unknown };
      error: { name: string; status: number };
    };
    expect(answer.data.session).toBeNull();
    expect(answer.error).toMatchObject({ name: 'AuthRetryableFetchError', status: 0 });
    // The library does not discard the session: the stored copy is what an offline start can still use.
    expect(JSON.parse(storage.kept.get(KEY) as string).refresh_token).toBe('refresh-1');
  });

  it('the initial auth event says signed out too, after the same wait', async () => {
    const storage = memoryStorage({ [KEY]: JSON.stringify(expiredSession()) });
    const { supabase } = client(noNetwork as unknown as typeof fetch, storage);
    const events: [string, boolean][] = [];
    supabase.auth.onAuthStateChange((event, next) => void events.push([event, next !== null]));
    await jest.advanceTimersByTimeAsync(10_000);
    expect(events).toEqual([]);
    await jest.advanceTimersByTimeAsync(30_000);
    expect(events).toEqual([['INITIAL_SESSION', false]]);
  });

  it('every other request waits behind the same retries, so nothing the app asks the server answers sooner', async () => {
    const storage = memoryStorage({ [KEY]: JSON.stringify(expiredSession()) });
    const { supabase } = client(noNetwork as unknown as typeof fetch, storage);
    let settled = false;
    void supabase
      .from('profiles')
      .select('*')
      .then(() => (settled = true));
    await jest.advanceTimersByTimeAsync(10_000);
    expect(settled).toBe(false);
    await jest.advanceTimersByTimeAsync(30_000);
    expect(settled).toBe(true);
  });

  it('a server refusal of the refresh token removes the stored session', async () => {
    const storage = memoryStorage({ [KEY]: JSON.stringify(expiredSession()) });
    const refused = jest.fn(
      async () =>
        new Response(JSON.stringify({ error_code: 'refresh_token_not_found', msg: 'gone' }), {
          status: 400,
          headers: { 'content-type': 'application/json' },
        }),
    );
    const { supabase } = client(refused as unknown as typeof fetch, storage);
    const answer = await supabase.auth.getSession();
    await jest.advanceTimersByTimeAsync(1000);
    expect(answer.data.session).toBeNull();
    expect(answer.error).toMatchObject({ status: 400, code: 'refresh_token_not_found' });
    expect(storage.kept.has(KEY)).toBe(false);
  });
});
