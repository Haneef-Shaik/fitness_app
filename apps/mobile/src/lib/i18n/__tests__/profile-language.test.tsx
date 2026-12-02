/**
 * G14.app box 3: the language preference persists locally and through the profile contract.
 *
 * The contract on main (AR-1 §3.2 binding "direct profiles column update", owned by MB-1):
 *   - profiles.locale, text, check (locale in ('en','hi')), default 'en';
 *   - grant update(..., locale, ...) on public.profiles to authenticated, under an own-row policy;
 *   - complete_onboarding(p_locale) validates the same set;
 *   - the generated Database type exposes profiles.Row.locale and profiles.Update.locale.
 * These tests read that contract and drive the shipping code over it: the real MemberProvider, the
 * real member store over an in-memory cache, and the real profile screen. Only the network and native
 * modules are faked; nothing touches a database.
 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Text } from 'react-native';
import type { Database } from '@/data/database.types';
import { MemberProvider } from '@/data/MemberProvider';
import { type LocalCache, type MemberData, type Profile } from '@/data/types';
import type { Operation } from '@fitlog/domain';
import { ProfileScreen } from '@/features/settings/ProfileScreen';
import { createLanguageStore, getCurrentLocale, languageStorageKey, LANGUAGE_NAMES, setCurrentLocale, SUPPORTED_LOCALES, t } from '..';
import { ThemeProvider } from '@/theme';
import { createPreferenceStore } from '@/theme/preference-store';

type ProfileUpdate = Database['public']['Tables']['profiles']['Update'];
type ProfileRow = Database['public']['Tables']['profiles']['Row'];

interface FsLike { readdirSync(path: string): string[]; readFileSync(path: string, encoding: 'utf8'): string }
const fs = jest.requireActual<FsLike>('fs');
const path = jest.requireActual<{ join(...parts: string[]): string }>('path');
declare const __dirname: string;
const migrationsDir = path.join(__dirname, '..', '..', '..', '..', '..', '..', 'supabase', 'migrations');

/** Every migration, in the order the database applies them (timestamped names sort in time order). */
function migrations(): { name: string; sql: string }[] {
  return fs.readdirSync(migrationsDir).filter((name) => name.endsWith('.sql')).sort()
    .map((name) => ({ name, sql: fs.readFileSync(path.join(migrationsDir, name), 'utf8') }));
}
const quotedSet = (list: string) => [...list.matchAll(/'([^']*)'/g)].map((match) => match[1]).sort();

const owner = '00000000-0000-4000-8000-000000000001';
const accountProfile: Profile = { id: owner, displayName: 'Fixture', timezone: 'Asia/Kolkata', locale: 'en', weightUnit: 'kg', lengthUnit: 'cm', weeklyGoal: 3 };

interface ProfileWrite { table: string; patch: ProfileUpdate; column: string; value: string }
const mockBackend = {
  writes: [] as ProfileWrite[],
  failWrite: false,
  loadProfile: jest.fn<Promise<Profile | null>, []>(),
  cache: undefined as LocalCache | undefined,
  uuid: 100,
};

jest.mock('@/lib/supabase', () => {
  const session = { user: { id: '00000000-0000-4000-8000-000000000001' } };
  const auth = {
    getSession: jest.fn(async () => ({ data: { session }, error: null })),
    onAuthStateChange: jest.fn(() => ({ data: { subscription: { unsubscribe: jest.fn() } } })),
    startAutoRefresh: jest.fn(), stopAutoRefresh: jest.fn(),
  };
  const backend = {
    auth,
    from: (table: string) => ({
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
  loadMemberData: async () => { throw new Error('Offline'); },
  sendOperation: async () => { throw new Error('Offline'); },
}));
jest.mock('@/data/cache', () => ({
  openCache: async () => {
    if (!mockBackend.cache) throw new Error('Test cache missing');
    return mockBackend.cache;
  },
}));
jest.mock('@/data/gym-outbox', () => ({ syncGymOutbox: async () => {} }));
jest.mock('@/lib/auth-callback', () => ({ AUTH_CALLBACK_PATH: '/auth/callback', createAuthCallbackHandler: () => async () => {} }));
jest.mock('expo-linking', () => ({ createURL: () => 'fitlog://auth/callback', getInitialURL: async () => null, addEventListener: () => ({ remove: () => {} }) }));
jest.mock('expo-crypto', () => ({ randomUUID: () => `00000000-0000-4000-8000-${String(mockBackend.uuid++).padStart(12, '0')}` }));
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => false }) }));
jest.mock('@react-native-async-storage/async-storage', () => ({ getItem: jest.fn(async () => null), setItem: jest.fn(async () => {}) }));
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);

/** The encrypted member cache, kept in memory: what a relaunch reads back. */
function memoryCache(): LocalCache & { saved(): { data: MemberData; operations: Operation[]; drafts: Record<string, unknown> } | null } {
  let saved: { data: MemberData; operations: Operation[]; drafts: Record<string, unknown> } | null = null;
  return {
    read: async () => saved,
    write: async (data, operations, drafts) => { saved = structuredClone({ data, operations, drafts }); },
    close: async () => {},
    clear: async () => { saved = null; },
    saved: () => saved,
  };
}

function memoryStorage() {
  let value: string | null = null;
  return { getItem: jest.fn(async () => value), setItem: jest.fn(async (_key: string, next: string) => { value = next; }) };
}

function SaveLabel() { return <Text>{t('save')}</Text>; }

async function launch(element: React.ReactElement) {
  const themeStore = createPreferenceStore({ getItem: async () => null, setItem: async () => {} });
  await themeStore.hydrate();
  const result = render(<ThemeProvider store={themeStore}><MemberProvider>{element}</MemberProvider></ThemeProvider>);
  // Let the session, profile and cache reads settle inside act, as the app would before first use.
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  return result;
}

beforeEach(() => {
  mockBackend.writes = []; mockBackend.failWrite = false; mockBackend.uuid = 100;
  mockBackend.loadProfile.mockReset();
  mockBackend.cache = memoryCache();
});
afterEach(() => setCurrentLocale(undefined));

describe('the profile contract for the language preference', () => {
  it('constrains profiles.locale to exactly the languages the catalog ships', () => {
    const definitions = migrations().flatMap(({ name, sql }) => [...sql.matchAll(/\blocale\s+text\b[^,\n]*check\s*\(\s*locale\s+in\s*\(([^)]*)\)/gi)]
      .map((match) => ({ name, set: quotedSet(match[1] ?? '') })));
    expect(definitions.length).toBeGreaterThan(0);
    const later = migrations().filter(({ sql }) => /alter\s+table\s+(public\.)?profiles[^;]*\blocale\b/i.test(sql));
    expect(later.map(({ name }) => name)).toEqual([]);
    expect(definitions.at(-1)?.set).toEqual([...SUPPORTED_LOCALES].sort());
  });

  it('lets a member update their own locale column, and onboarding validates the same set', () => {
    const all = migrations().map(({ sql }) => sql).join('\n');
    const lastRevoke = all.search(/revoke\s+all\s+on\s+all\s+tables\s+in\s+schema\s+public\s+from\s+anon,\s*authenticated/i);
    const grants = [...all.matchAll(/grant\s+update\s*\(([^)]*)\)\s+on\s+public\.profiles\s+to\s+authenticated/gi)];
    const grantAfterRevoke = grants.filter((match) => (match.index ?? 0) > lastRevoke).at(-1);
    expect(grantAfterRevoke?.[1]?.split(',').map((column) => column.trim())).toContain('locale');
    expect(all).toMatch(/create policy profile_update on public\.profiles for update to authenticated using\s*\(\s*id\s*=\s*\(select auth\.uid\(\)\)/i);
    const onboarding = [...all.matchAll(/p_locale\s+not\s+in\s*\(([^)]*)\)/gi)].at(-1);
    expect(quotedSet(onboarding?.[1] ?? '')).toEqual([...SUPPORTED_LOCALES].sort());
  });

  it('exposes locale on the generated profile row and update types', () => {
    const row: Pick<ProfileRow, 'locale'> = { locale: 'hi' };
    const update: ProfileUpdate = { locale: row.locale };
    expect(update).toEqual({ locale: 'hi' });
  });
});

describe('a language chosen on the profile screen', () => {
  it('is written through the profile contract and kept on the device, then restored offline after a relaunch', async () => {
    mockBackend.loadProfile.mockResolvedValue(accountProfile);
    const deviceStorage = memoryStorage();
    const deviceStore = createLanguageStore(deviceStorage);
    const stopDevice = deviceStore.start();
    await deviceStore.hydrate();

    const first = await launch(<ProfileScreen />);
    await screen.findByText(LANGUAGE_NAMES.hi);
    expect(getCurrentLocale()).toBe('en');
    fireEvent.press(screen.getByText(LANGUAGE_NAMES.hi));
    fireEvent.press(screen.getByText(t('save', 'en')));
    await waitFor(() => expect(mockBackend.writes).toHaveLength(1));

    // Through the profile contract: one own-row update of profiles carrying the language.
    const [write] = mockBackend.writes;
    expect(write).toMatchObject({ table: 'profiles', column: 'id', value: owner, patch: { locale: 'hi' } });
    // Applied now, saved in the member cache, and saved on the device for before sign-in.
    await waitFor(() => expect(getCurrentLocale()).toBe('hi'));
    await deviceStore.settled();
    expect(deviceStorage.setItem).toHaveBeenLastCalledWith(languageStorageKey, 'hi');
    await waitFor(() => expect((mockBackend.cache as ReturnType<typeof memoryCache>).saved()?.drafts.__profile).toMatchObject({ locale: 'hi' }));
    first.unmount();
    stopDevice();

    // Relaunch with no network: the cached account profile brings the language back.
    setCurrentLocale(undefined);
    mockBackend.loadProfile.mockRejectedValue(new Error('Network request failed'));
    await launch(<SaveLabel />);
    expect(await screen.findByText(t('save', 'hi'))).toBeTruthy();
    expect(getCurrentLocale()).toBe('hi');

    // Relaunch signed out: the device copy alone restores it.
    setCurrentLocale(undefined);
    await act(async () => { await createLanguageStore(deviceStorage).hydrate(); });
    expect(getCurrentLocale()).toBe('hi');
  });

  it('applies the account language when the profile loads, so the account is the source of truth', async () => {
    mockBackend.loadProfile.mockResolvedValue({ ...accountProfile, locale: 'hi' });
    const deviceStorage = memoryStorage();
    const deviceStore = createLanguageStore(deviceStorage);
    const stopDevice = deviceStore.start();
    await launch(<SaveLabel />);
    expect(await screen.findByText(t('save', 'hi'))).toBeTruthy();
    await deviceStore.settled();
    expect(deviceStorage.setItem).toHaveBeenLastCalledWith(languageStorageKey, 'hi');
    stopDevice();
  });

  it('keeps the old language everywhere when the profile write fails', async () => {
    mockBackend.loadProfile.mockResolvedValue(accountProfile);
    mockBackend.failWrite = true;
    const deviceStorage = memoryStorage();
    const deviceStore = createLanguageStore(deviceStorage);
    const stopDevice = deviceStore.start();
    await launch(<ProfileScreen />);
    await screen.findByText(LANGUAGE_NAMES.hi);
    await deviceStore.settled();
    deviceStorage.setItem.mockClear();
    fireEvent.press(screen.getByText(LANGUAGE_NAMES.hi));
    fireEvent.press(screen.getByText(t('save', 'en')));
    expect(await screen.findByText('Network request failed')).toBeTruthy();
    expect(getCurrentLocale()).toBe('en');
    await deviceStore.settled();
    expect(deviceStorage.setItem).not.toHaveBeenCalled();
    expect((mockBackend.cache as ReturnType<typeof memoryCache>).saved()?.drafts.__profile).toMatchObject({ locale: 'en' });
    stopDevice();
  });
});
