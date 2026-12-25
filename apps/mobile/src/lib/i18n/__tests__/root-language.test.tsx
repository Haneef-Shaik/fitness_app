/**
 * G14.app box 3, device half: the real root layout keeps the language on the device before sign-in,
 * and a sign-up on a Hindi device saves Hindi to the account (PRD §5.3: the default follows the device).
 *
 * This file runs on a Hindi device: Intl reports hi-IN before anything reads the device language.
 * Only the network, native modules and the router's Stack are faked; the layout, providers, language
 * store, MemberProvider, the auth flow, the onboarding gate and the eligibility screen are the shipping code.
 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import RootLayout from '@/app/_layout';
import { takeColdStart } from '@/data/cold-start-session';
import type { LocalCache, MemberData, Profile } from '@/data/types';
import type { Operation } from '@fitlog/domain';
import { getCurrentLocale, languageStorageKey, setCurrentLocale, t } from '..';

const RealDateTimeFormat = Intl.DateTimeFormat;
jest.spyOn(Intl, 'DateTimeFormat').mockImplementation(((
  ...args: ConstructorParameters<typeof Intl.DateTimeFormat>
) =>
  args.length === 0
    ? {
        resolvedOptions: () => ({
          ...new RealDateTimeFormat().resolvedOptions(),
          locale: 'hi-IN',
          timeZone: 'Asia/Kolkata',
        }),
      }
    : new RealDateTimeFormat(...args)) as unknown as typeof Intl.DateTimeFormat);

const owner = '00000000-0000-4000-8000-000000000001';

const mockApp = {
  session: null as { user: { id: string; email_confirmed_at?: string } } | null,
  rpcs: [] as { name: string; args: Record<string, unknown> }[],
  profile: null as Profile | null,
  device: new Map<string, string>(),
  cache: undefined as LocalCache | undefined,
  uuid: 100,
};

// Reanimated needs its native worklets runtime, which Jest lacks; DS-3's deterministic fake stands in.
jest.mock('react-native-reanimated', () =>
  jest.requireActual('@/motion/__tests__/reanimated-fake'),
);
jest.mock('@/lib/supabase', () => {
  const auth = {
    getSession: jest.fn(async () => ({ data: { session: mockApp.session }, error: null })),
    onAuthStateChange: jest.fn(() => ({ data: { subscription: { unsubscribe: jest.fn() } } })),
    startAutoRefresh: jest.fn(),
    stopAutoRefresh: jest.fn(),
  };
  const backend = {
    auth,
    from: (table: string) => ({
      select: () => ({
        order: async () => ({
          data:
            table === 'notice_versions'
              ? [
                  { notice: 'terms', version: 'terms-test', published_at: '2026-10-17T00:00:00Z' },
                  {
                    notice: 'privacy',
                    version: 'privacy-test',
                    published_at: '2026-10-17T00:00:00Z',
                  },
                ]
              : [],
          error: null,
        }),
        eq: () => ({
          retry: () => ({
            maybeSingle: async () => ({
              data: mockApp.profile
                ? {
                    setup_step: 'done',
                    setup_answers: {},
                    display_name: mockApp.profile.displayName,
                    date_of_birth: '1990-01-01',
                  }
                : null,
              error: null,
            }),
          }),
        }),
      }),
    }),
    rpc: async (name: string, args: Record<string, unknown>) => {
      mockApp.rpcs.push({ name, args });
      if (name === 'account_status_v1')
        return { data: mockApp.profile ? 'active' : 'none', error: null };
      if (name === 'complete_onboarding_v1') {
        mockApp.profile = {
          id: '00000000-0000-4000-8000-000000000001',
          displayName: String(args.p_name),
          timezone: String(args.p_timezone),
          locale: args.p_locale as Profile['locale'],
          weightUnit: 'kg',
          lengthUnit: 'cm',
          weeklyGoal: 3,
        };
      }
      return { error: null };
    },
  };
  return { supabase: backend, backendConfigured: true, requireBackend: () => backend };
});
jest.mock('@/data/api', () => ({
  loadProfile: async () => mockApp.profile,
  loadMemberData: async () => {
    throw new Error('Offline');
  },
  sendOperation: async () => {
    throw new Error('Offline');
  },
}));
jest.mock('@/data/cache', () => ({
  openCache: async () => {
    if (!mockApp.cache) throw new Error('Test cache missing');
    return mockApp.cache;
  },
}));
jest.mock('@/data/gym-outbox', () => ({ syncGymOutbox: async () => {} }));
jest.mock('@/lib/auth-callback', () => ({
  AUTH_CALLBACK_PATH: '/auth/callback',
  createAuthCallbackHandler: () => async () => {},
}));
jest.mock('expo-linking', () => ({
  createURL: () => 'fitlog://auth/callback',
  getInitialURL: async () => null,
  getLinkingURL: () => null,
  addEventListener: () => ({ remove: () => {} }),
}));
jest.mock('expo-crypto', () => ({
  randomUUID: () => `00000000-0000-4000-8000-${String(mockApp.uuid++).padStart(12, '0')}`,
}));
jest.mock('expo-router', () => {
  const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    Stack: () => <Text>Member home</Text>,
    useRouter: () => ({ push: jest.fn() }),
    useRootNavigationState: () => ({ key: 'root' }),
  };
});
// The device's encrypted storage (the eligibility draft and the first-run position).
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
// The shell (DS-5) has its own tests; here it only passes children through.
jest.mock('@/shell/ShellProvider', () => ({
  ShellProvider: ({ children }: { children: React.ReactNode }) => children,
  useShell: () => ({ gyms: { status: 'ready' } }),
}));
jest.mock('@/shell/ShellGate', () => ({
  shellScreenLayout: ({ children }: { children: React.ReactNode }) => children,
}));
// AP-6's sweep of the gym copies reads the shell too; `roster-sweeper-shell.test.tsx` covers it.
jest.mock('@/features/gym/roster/RosterSweeper', () => ({ RosterSweeper: () => null }));
jest.mock('expo-font', () => ({ useFonts: () => [true, null] }));
jest.mock('expo-splash-screen', () => ({
  preventAutoHideAsync: async () => {},
  hideAsync: async () => {},
}));
jest.mock('expo-system-ui', () => ({ setBackgroundColorAsync: async () => {} }));
jest.mock('expo-status-bar', () => ({ StatusBar: () => null }));
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async (key: string) => mockApp.device.get(key) ?? null),
  setItem: jest.fn(async (key: string, value: string) => {
    mockApp.device.set(key, value);
  }),
}));
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual('react-native-safe-area-context/jest/mock').default,
);

function memoryCache(): LocalCache {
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
  };
}

async function launchApp() {
  const result = render(<RootLayout />);
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  return result;
}

const languageWrites = () =>
  jest
    .mocked(AsyncStorage.setItem)
    .mock.calls.filter(([key]) => key === languageStorageKey)
    .map(([, value]) => value);

beforeEach(() => {
  // Importing the layout began the app's cold start, before this test set its session: drop that start (QA-3.cold), so the
  // layout asks again for the session the test has.
  void takeColdStart();
  mockApp.session = null;
  mockApp.rpcs = [];
  mockApp.profile = null;
  mockApp.device = new Map();
  mockApp.cache = memoryCache();
  mockApp.uuid = 100;
});
afterEach(() => setCurrentLocale(undefined));

describe('the language through the real root layout', () => {
  it('signs a Hindi device up in Hindi and keeps Hindi on the device', async () => {
    mockApp.session = { user: { id: owner, email_confirmed_at: '2026-12-01T00:00:00Z' } };
    await launchApp();
    expect(await screen.findByText(t('authEligTitle', 'hi'))).toBeTruthy();

    fireEvent.changeText(screen.getByLabelText(t('authName', 'hi')), 'Fixture');
    fireEvent.press(screen.getByLabelText(new RegExp(`^${t('authDob', 'hi')}, `)));
    fireEvent.press(screen.getByLabelText('1990'));
    fireEvent.press(screen.getByLabelText('जनवरी'));
    fireEvent.press(screen.getByLabelText('1 जनवरी 1990'));
    fireEvent.press(await screen.findByLabelText(new RegExp(`^${t('authAcceptNotices', 'hi')}`)));
    await act(async () => {
      fireEvent.press(screen.getByText(t('continue', 'hi')));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    const onboarding = mockApp.rpcs.find(({ name }) => name === 'complete_onboarding_v1');
    expect(onboarding?.args.p_locale).toBe('hi');
    expect(await screen.findByText('Member home')).toBeTruthy();
    expect(getCurrentLocale()).toBe('hi');
    await waitFor(() => expect(languageWrites()).toEqual(['hi']));
    expect(mockApp.device.get(languageStorageKey)).toBe('hi');
  });

  it('opens signed out in the language saved on the device, over the device language', async () => {
    mockApp.device.set(languageStorageKey, 'en');
    await launchApp();
    expect(await screen.findByText(t('authWelcomeHeadline', 'en'))).toBeTruthy();
    expect(screen.queryByText(t('authWelcomeHeadline', 'hi'))).toBeNull();
    expect(getCurrentLocale()).toBe('en');
    expect(languageWrites()).toEqual([]);
  });

  it('opens signed out in the device language when nothing is saved', async () => {
    await launchApp();
    expect(await screen.findByText(t('authWelcomeHeadline', 'hi'))).toBeTruthy();
    expect(languageWrites()).toEqual([]);
  });
});
