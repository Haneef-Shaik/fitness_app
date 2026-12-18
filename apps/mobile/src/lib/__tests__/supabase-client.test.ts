// The app's real client (supabase.ts), made from the build's environment: its stored-session key is the one the cold start
// reads, and every sign-out it performs is marked as the member's own (D17).
const OWNER = '00000000-0000-4000-8000-000000000001';
const mockKept = new Map<string, string>();

jest.mock('../auth-storage', () => ({
  authStorage: {
    getItem: async (key: string) => mockKept.get(key) ?? null,
    setItem: async (key: string, value: string) => void mockKept.set(key, value),
    removeItem: async (key: string) => void mockKept.delete(key),
  },
}));

function load() {
  process.env.EXPO_PUBLIC_SUPABASE_URL = 'http://backend.invalid';
  process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY = 'anon';
  let loaded: typeof import('../supabase') | undefined;
  let intent: typeof import('../sign-out-intent') | undefined;
  let evidence: typeof import('../refusal-evidence') | undefined;
  jest.isolateModules(() => {
    loaded = jest.requireActual('../supabase');
    // the same module registry as the client under test, or the mark it reads is another copy's
    intent = jest.requireActual('../sign-out-intent');
    evidence = jest.requireActual('../refusal-evidence');
  });
  return {
    ...(loaded as typeof import('../supabase')),
    intent: intent as typeof import('../sign-out-intent'),
    evidence: evidence as typeof import('../refusal-evidence'),
  };
}

afterEach(() => {
  delete process.env.EXPO_PUBLIC_SUPABASE_URL;
  delete process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  mockKept.clear();
});

describe('the app client', () => {
  it('keeps its session under the exported key', async () => {
    const { supabase, authStorageKey } = load();
    expect(authStorageKey).toBe('sb-backend-auth-token');
    expect((supabase?.auth as unknown as { storageKey: string }).storageKey).toBe(authStorageKey);
  });

  it('has no key and no client without a backend', () => {
    delete process.env.EXPO_PUBLIC_SUPABASE_URL;
    let loaded: typeof import('../supabase') | undefined;
    jest.isolateModules(() => {
      loaded = jest.requireActual('../supabase');
    });
    expect(loaded?.supabase).toBeNull();
    expect(loaded?.authStorageKey).toBeNull();
  });

  it('marks its own signOut as deliberate while the SIGNED_OUT event is delivered', async () => {
    const realFetch = global.fetch;
    global.fetch = (async () => new Response(null, { status: 204 })) as unknown as typeof fetch;
    try {
      const { supabase, intent } = load();
      const { signOutIsDeliberate } = intent;
      mockKept.set(
        'sb-backend-auth-token',
        JSON.stringify({
          access_token: 'a',
          refresh_token: 'r',
          token_type: 'bearer',
          expires_in: 3600,
          expires_at: Math.floor(Date.now() / 1000) + 7200,
          user: { id: OWNER },
        }),
      );
      const seen: boolean[] = [];
      supabase?.auth.onAuthStateChange((event) => {
        if (event === 'SIGNED_OUT') seen.push(signOutIsDeliberate());
      });
      await supabase?.auth.getSession();
      await supabase?.auth.signOut();
      expect(seen).toEqual([true]);
    } finally {
      global.fetch = realFetch;
    }
  });

  it('notes a refused renewal through its own fetch, so a later SIGNED_OUT can be told from an unexplained one', async () => {
    const realFetch = global.fetch;
    global.fetch = (async () =>
      new Response(JSON.stringify({ error_code: 'user_banned', msg: 'x' }), {
        status: 403,
        headers: { 'content-type': 'application/json' },
      })) as unknown as typeof fetch;
    try {
      const { supabase, evidence } = load();
      mockKept.set(
        'sb-backend-auth-token',
        JSON.stringify({
          access_token: 'a',
          refresh_token: 'r',
          token_type: 'bearer',
          expires_in: 3600,
          expires_at: Math.floor(Date.now() / 1000) - 7200,
          user: { id: OWNER },
        }),
      );
      await supabase?.auth.getSession();
      expect(evidence.takeRefusal()).toBe(true);
    } finally {
      global.fetch = realFetch;
    }
  });
});
