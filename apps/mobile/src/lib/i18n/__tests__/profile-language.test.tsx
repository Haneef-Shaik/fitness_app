/**
 * G14.app box 3: the language preference persists locally and through the profile contract.
 *
 * The contract on main (AR-1 §3.2 binding "direct profiles column update", owned by MB-1):
 *   - profiles.locale, text, check (locale in ('en','hi')), default 'en';
 *   - grant update(..., locale, ...) on public.profiles to authenticated, under an own-row policy;
 *   - complete_onboarding(p_locale) validates the same set;
 *   - the generated Database type exposes profiles.Row.locale and profiles.Update.locale.
 * These tests read that contract and drive the shipping code over it: the real MemberProvider, the
 * real member store over an in-memory cache, and the real screen where the member chooses the language.
 * Since SC-6 that screen is K-03 (units and language), which saves through MB-1's update_preferences_v1;
 * that RPC writes the same profiles.locale column server-side. Only the network and native modules are
 * faked; nothing touches a database.
 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Text } from 'react-native';
import type { Database } from '@/data/database.types';
import { MemberProvider } from '@/data/MemberProvider';
import { emptyMemberData, type LocalCache, type MemberData, type Profile } from '@/data/types';
import type { Operation } from '@fitlog/domain';
import { UnitsLanguageScreen } from '@/features/settings/UnitsLanguageScreen';
import {
  createLanguageStore,
  getCurrentLocale,
  languageStorageKey,
  LANGUAGE_NAMES,
  setCurrentLocale,
  SUPPORTED_LOCALES,
  t,
} from '..';
import { ThemeProvider } from '@/theme';
import { createPreferenceStore } from '@/theme/preference-store';

type ProfileUpdate = Database['public']['Tables']['profiles']['Update'];
type ProfileRow = Database['public']['Tables']['profiles']['Row'];

interface FsLike {
  readdirSync(path: string): string[];
  readFileSync(path: string, encoding: 'utf8'): string;
}
const fs = jest.requireActual<FsLike>('fs');
const path = jest.requireActual<{ join(...parts: string[]): string }>('path');
declare const __dirname: string;
const migrationsDir = path.join(
  __dirname,
  '..',
  '..',
  '..',
  '..',
  '..',
  '..',
  'supabase',
  'migrations',
);

/** Every migration, in the order the database applies them (timestamped names sort in time order). */
function migrations(): { name: string; sql: string }[] {
  return fs
    .readdirSync(migrationsDir)
    .filter((name) => name.endsWith('.sql'))
    .sort()
    .map((name) => ({ name, sql: fs.readFileSync(path.join(migrationsDir, name), 'utf8') }));
}
const quotedSet = (list: string) =>
  [...list.matchAll(/'([^']*)'/g)].map((match) => match[1]).sort();

const owner = '00000000-0000-4000-8000-000000000001';
const accountProfile: Profile = {
  id: owner,
  displayName: 'Fixture',
  timezone: 'Asia/Kolkata',
  locale: 'en',
  weightUnit: 'kg',
  lengthUnit: 'cm',
  weeklyGoal: 3,
};

interface ProfileWrite {
  table: string;
  patch: ProfileUpdate;
  column: string;
  value: string;
}
interface PreferencesCall {
  name: string;
  args: { p?: Record<string, unknown> } | undefined;
}
const mockBackend = {
  writes: [] as ProfileWrite[],
  preferenceCalls: [] as PreferencesCall[],
  failWrite: false,
  loadProfile: jest.fn<Promise<Profile | null>, []>(),
  cache: undefined as LocalCache | undefined,
  uuid: 100,
};

// Reanimated needs its native worklets runtime, which Jest lacks; DS-3's deterministic fake stands in.
jest.mock('react-native-reanimated', () =>
  jest.requireActual('@/motion/__tests__/reanimated-fake'),
);
jest.mock('@/lib/supabase', () => {
  const session = {
    user: {
      id: '00000000-0000-4000-8000-000000000001',
      email_confirmed_at: '2026-12-01T00:00:00Z',
    },
  };
  const auth = {
    getSession: jest.fn(async () => ({ data: { session }, error: null })),
    onAuthStateChange: jest.fn(() => ({ data: { subscription: { unsubscribe: jest.fn() } } })),
    startAutoRefresh: jest.fn(),
    stopAutoRefresh: jest.fn(),
  };
  const backend = {
    auth,
    // The onboarding gate (SC-5) asks the account status and the profile's setup step before the app mounts.
    // K-03 saves the language through update_preferences_v1 (MB-1), which returns the updated profile row.
    rpc: async (name: string, args?: { p?: Record<string, unknown> }) => {
      if (name !== 'update_preferences_v1') return { data: 'active', error: null };
      mockBackend.preferenceCalls.push({ name, args });
      if (mockBackend.failWrite) return { data: null, error: new Error('Network request failed') };
      return { data: { locale: args?.p?.locale, preferences: {} }, error: null };
    },
    from: (table: string) => ({
      select: () => ({
        eq: () => ({
          retry: () => ({
            maybeSingle: async () => ({
              data: {
                setup_step: 'done',
                setup_answers: {},
                display_name: 'Fixture',
                date_of_birth: '1990-01-01',
              },
              error: null,
            }),
          }),
        }),
      }),
      update: (patch: ProfileUpdate) => ({
        eq: async (column: string, value: string) => {
          if (mockBackend.failWrite) return { error: new Error('Network request failed') };
          mockBackend.writes.push({ table, patch, column, value });
          return { error: null };
        },
      }),
    }),
  };
  return { supabase: backend, backendConfigured: true, requireBackend: () => backend };
});
jest.mock('@/data/api', () => ({
  loadProfile: () => mockBackend.loadProfile(),
  loadMemberData: async () => {
    throw new Error('Offline');
  },
  sendOperation: async () => {
    throw new Error('Offline');
  },
}));
jest.mock('@/data/cache', () => ({
  openCache: async () => {
    if (!mockBackend.cache) throw new Error('Test cache missing');
    return mockBackend.cache;
  },
}));
// The device's encrypted storage (the first-run position).
jest.mock('expo-secure-store', () => {
  const kept = new Map<string, string>();
  return {
    getItemAsync: async (key: string) => kept.get(key) ?? null,
    setItemAsync: async (key: string, value: string) => {
      kept.set(key, value);
    },
    deleteItemAsync: async (key: string) => {
      kept.delete(key);
    },
  };
});
jest.mock('@/data/gym-outbox', () => ({ syncGymOutbox: async () => {} }));
jest.mock('@/lib/auth-callback', () => ({
  AUTH_CALLBACK_PATH: '/auth/callback',
  createAuthCallbackHandler: () => async () => {},
}));
jest.mock('expo-linking', () => ({
  createURL: () => 'fitlog://auth/callback',
  getInitialURL: async () => null,
  addEventListener: () => ({ remove: () => {} }),
}));
jest.mock('expo-crypto', () => ({
  randomUUID: () => `00000000-0000-4000-8000-${String(mockBackend.uuid++).padStart(12, '0')}`,
}));
jest.mock('expo-router', () => ({
  useRouter: () => ({
    push: jest.fn(),
    replace: jest.fn(),
    back: jest.fn(),
    canGoBack: () => false,
  }),
  useRootNavigationState: () => ({ key: 'root' }),
}));
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => {}),
}));
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual('react-native-safe-area-context/jest/mock').default,
);

/** The encrypted member cache, kept in memory: what a relaunch reads back. */
function memoryCache(): LocalCache & {
  saved(): { data: MemberData; operations: Operation[]; drafts: Record<string, unknown> } | null;
} {
  let saved: { data: MemberData; operations: Operation[]; drafts: Record<string, unknown> } | null =
    null;
  return {
    read: async () => saved,
    write: async (data, operations, drafts) => {
      saved = structuredClone({ data, operations, drafts });
    },
    close: async () => {},
    park: async () => 0,
    restoreParked: async () => 0,
    clear: async () => {
      saved = null;
    },
    saved: () => saved,
  };
}

function memoryStorage(initial: string | null = null) {
  let value: string | null = initial;
  return {
    getItem: jest.fn(async () => value),
    setItem: jest.fn(async (_key: string, next: string) => {
      value = next;
    }),
  };
}

function SaveLabel() {
  return <Text>{t('save')}</Text>;
}

async function launch(element: React.ReactElement) {
  const themeStore = createPreferenceStore({ getItem: async () => null, setItem: async () => {} });
  await themeStore.hydrate();
  const result = render(
    <ThemeProvider store={themeStore}>
      <MemberProvider>{element}</MemberProvider>
    </ThemeProvider>,
  );
  await settle();
  return result;
}

/** Lets pending reads, writes and state updates finish inside act. */
async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

beforeEach(() => {
  mockBackend.writes = [];
  mockBackend.preferenceCalls = [];
  mockBackend.failWrite = false;
  mockBackend.uuid = 100;
  mockBackend.loadProfile.mockReset();
  mockBackend.cache = memoryCache();
});
afterEach(() => setCurrentLocale(undefined));

describe('the profile contract for the language preference', () => {
  it('constrains profiles.locale to exactly the languages the catalog ships', () => {
    const definitions = migrations().flatMap(({ name, sql }) =>
      [...sql.matchAll(/\blocale\s+text\b[^,\n]*check\s*\(\s*locale\s+in\s*\(([^)]*)\)/gi)].map(
        (match) => ({ name, set: quotedSet(match[1] ?? '') }),
      ),
    );
    expect(definitions.length).toBeGreaterThan(0);
    const later = migrations().filter(({ sql }) =>
      /alter\s+table\s+(public\.)?profiles[^;]*\blocale\b/i.test(sql),
    );
    expect(later.map(({ name }) => name)).toEqual([]);
    expect(definitions.at(-1)?.set).toEqual([...SUPPORTED_LOCALES].sort());
  });

  it('lets a member update their own locale column, and onboarding validates the same set', () => {
    const all = migrations()
      .map(({ sql }) => sql)
      .join('\n');
    const lastRevoke = all.search(
      /revoke\s+all\s+on\s+all\s+tables\s+in\s+schema\s+public\s+from\s+anon,\s*authenticated/i,
    );
    const grants = [
      ...all.matchAll(
        /grant\s+update\s*\(([^)]*)\)\s+on\s+public\.profiles\s+to\s+authenticated/gi,
      ),
    ];
    const grantAfterRevoke = grants.filter((match) => (match.index ?? 0) > lastRevoke).at(-1);
    expect(grantAfterRevoke?.[1]?.split(',').map((column) => column.trim())).toContain('locale');
    expect(all).toMatch(
      /create policy profile_update on public\.profiles for update to authenticated using\s*\(\s*id\s*=\s*\(select auth\.uid\(\)\)/i,
    );
    const onboarding = [...all.matchAll(/p_locale\s+not\s+in\s*\(([^)]*)\)/gi)].at(-1);
    expect(quotedSet(onboarding?.[1] ?? '')).toEqual([...SUPPORTED_LOCALES].sort());
  });

  it('exposes locale on the generated profile row and update types', () => {
    const row: Pick<ProfileRow, 'locale'> = { locale: 'hi' };
    const update: ProfileUpdate = { locale: row.locale };
    expect(update).toEqual({ locale: 'hi' });
  });
});

const savedCache = () => (mockBackend.cache as ReturnType<typeof memoryCache>).saved();

/** Chooses Hindi on the real units-and-language screen (K-03) and saves. */
async function chooseHindiOnLanguageScreen() {
  await screen.findByText(LANGUAGE_NAMES.hi);
  fireEvent.press(screen.getByText(LANGUAGE_NAMES.hi));
  await act(async () => {
    fireEvent.press(screen.getByText(t('setSavePreferences', 'en')));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

describe('the language preference in the shipping app (profile contract and encrypted member cache)', () => {
  it('is written through the profile contract, applied, and kept in the member cache on the device', async () => {
    mockBackend.loadProfile.mockResolvedValue(accountProfile);
    await launch(<UnitsLanguageScreen />);
    expect(getCurrentLocale()).toBe('en');
    await chooseHindiOnLanguageScreen();
    await waitFor(() => expect(mockBackend.preferenceCalls).toHaveLength(1));
    // One call of the member's own preferences RPC carrying the language (it updates profiles.locale for auth.uid()),
    // and no direct table write beside it.
    expect(mockBackend.preferenceCalls[0]).toMatchObject({
      name: 'update_preferences_v1',
      args: { p: { locale: 'hi' } },
    });
    expect(mockBackend.writes).toEqual([]);
    await waitFor(() => expect(getCurrentLocale()).toBe('hi'));
    await waitFor(() =>
      expect(savedCache()?.drafts.__profile).toMatchObject({ id: owner, locale: 'hi' }),
    );
    await settle();
  });

  it('comes back from the member cache after a relaunch with no network', async () => {
    await mockBackend.cache?.write(emptyMemberData(), [], {
      __profile: { ...accountProfile, locale: 'hi' },
    });
    mockBackend.loadProfile.mockRejectedValue(new Error('Network request failed'));
    await launch(<SaveLabel />);
    expect(await screen.findByText(t('save', 'hi'))).toBeTruthy();
    expect(getCurrentLocale()).toBe('hi');
  });

  it('applies the account language when the profile loads online, over the cached copy', async () => {
    await mockBackend.cache?.write(emptyMemberData(), [], {
      __profile: { ...accountProfile, locale: 'en' },
    });
    mockBackend.loadProfile.mockResolvedValue({ ...accountProfile, locale: 'hi' });
    await launch(<SaveLabel />);
    expect(await screen.findByText(t('save', 'hi'))).toBeTruthy();
    expect(savedCache()?.drafts.__profile).toMatchObject({ locale: 'hi' });
  });

  it('keeps the old language everywhere when the profile write fails', async () => {
    mockBackend.loadProfile.mockResolvedValue(accountProfile);
    mockBackend.failWrite = true;
    await launch(<UnitsLanguageScreen />);
    await chooseHindiOnLanguageScreen();
    expect(await screen.findByText(t('setSaveOffline', 'en'))).toBeTruthy();
    // The write was tried once, and refused.
    expect(mockBackend.preferenceCalls).toHaveLength(1);
    expect(getCurrentLocale()).toBe('en');
    expect(savedCache()?.drafts.__profile).toMatchObject({ locale: 'en' });
    await settle();
  });
});

/**
 * The device copy for signed-out screens (language-store.ts). LanguageProvider is NOT mounted in the app
 * yet: the root layout belongs to S3 and the mount waits on onboarding sending the device language
 * (handoff, requests). These tests start the store as the mounted provider would, around MemberProvider.
 */
describe('the device language copy, once LanguageProvider is mounted (S3 request)', () => {
  it('mirrors the language saved on the language screen and restores it signed out', async () => {
    mockBackend.loadProfile.mockResolvedValue(accountProfile);
    const deviceStorage = memoryStorage();
    const deviceStore = createLanguageStore(deviceStorage);
    const stopDevice = deviceStore.start();
    try {
      await deviceStore.hydrate();
      await launch(<UnitsLanguageScreen />);
      await chooseHindiOnLanguageScreen();
      await waitFor(() => expect(getCurrentLocale()).toBe('hi'));
      await deviceStore.settled();
      expect(deviceStorage.setItem).toHaveBeenLastCalledWith(languageStorageKey, 'hi');
      await settle();
    } finally {
      stopDevice();
    }
    setCurrentLocale(undefined);
    await act(async () => {
      await createLanguageStore(deviceStorage).hydrate();
    });
    expect(getCurrentLocale()).toBe('hi');
  });

  it('lets the account language override an older device choice (D-G14-5)', async () => {
    mockBackend.loadProfile.mockResolvedValue(accountProfile);
    const deviceStorage = memoryStorage('hi');
    const deviceStore = createLanguageStore(deviceStorage);
    const stopDevice = deviceStore.start();
    try {
      await deviceStore.hydrate();
      expect(getCurrentLocale()).toBe('hi');
      await launch(<SaveLabel />);
      expect(await screen.findByText(t('save', 'en'))).toBeTruthy();
      await deviceStore.settled();
      expect(deviceStorage.setItem).toHaveBeenLastCalledWith(languageStorageKey, 'en');
    } finally {
      stopDevice();
    }
  });
});
