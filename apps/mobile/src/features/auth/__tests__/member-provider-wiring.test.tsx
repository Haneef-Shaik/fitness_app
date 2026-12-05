import { act, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import type { Operation } from '@fitlog/domain';
import { MemberProvider } from '@/data/MemberProvider';
import type { LocalCache, MemberData, Profile } from '@/data/types';
import { setCurrentLocale, t } from '@/lib/i18n';
import { firstRun } from '../session-actions';
import { OWNER, renderThemed, settle } from './support';

// The real MemberProvider, gate and first-run offers: only the network, the native modules and the router are faked. The
// wiring is what is under test: the app mounts only after the gate, and the first-run offers sit in front of it.

const mockApp = {
  profileError: null as Error | null,
  cache: undefined as LocalCache | undefined,
};
const PROFILE: Profile = {
  id: OWNER,
  displayName: 'Arjun',
  timezone: 'Asia/Kolkata',
  locale: 'en',
  weightUnit: 'kg',
  lengthUnit: 'cm',
  weeklyGoal: 3,
};

jest.mock('react-native-reanimated', () =>
  jest.requireActual('@/motion/__tests__/reanimated-fake'),
);
jest.mock('@/lib/supabase', () => {
  const auth = {
    getSession: async () => ({
      data: {
        session: {
          user: {
            id: '00000000-0000-4000-8000-000000000001',
            email_confirmed_at: '2026-12-01T00:00:00Z',
          },
        },
      },
      error: null,
    }),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe: jest.fn() } } }),
    startAutoRefresh: jest.fn(),
    stopAutoRefresh: jest.fn(),
  };
  const backend = {
    auth,
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: {
              setup_step: 'done',
              setup_answers: {},
              display_name: 'Arjun',
              date_of_birth: '1990-01-01',
            },
            error: null,
          }),
        }),
      }),
    }),
    rpc: async () => ({ data: 'active', error: null }),
  };
  return { supabase: backend, backendConfigured: true, requireBackend: () => backend };
});
jest.mock('@/data/api', () => ({
  loadProfile: async () => {
    if (mockApp.profileError) throw mockApp.profileError;
    return {
      id: '00000000-0000-4000-8000-000000000001',
      displayName: 'Arjun',
      timezone: 'Asia/Kolkata',
      locale: 'en',
      weightUnit: 'kg',
      lengthUnit: 'cm',
      weeklyGoal: 3,
    };
  },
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
  addEventListener: () => ({ remove: () => {} }),
}));
jest.mock('expo-crypto', () => ({ randomUUID: () => '00000000-0000-4000-8000-000000000009' }));
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn() }),
  useRootNavigationState: () => ({ key: 'root' }),
}));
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
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => {}),
}));
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual('react-native-safe-area-context/jest/mock').default,
);
jest.mock('../provider-sign-in', () => ({
  providerConfiguration: () => null,
  signInWithProvider: jest.fn(),
  providerOutcomeKey: () => null,
}));

function memoryCache(withProfile: boolean): LocalCache {
  let saved: { data: MemberData; operations: Operation[]; drafts: Record<string, unknown> } | null =
    withProfile
      ? {
          data: {
            exercises: [],
            programmes: [],
            sessions: [],
            foods: [],
            meals: [],
            targets: [],
            body: [],
            goals: [],
            occurrences: [],
          },
          operations: [],
          drafts: { __profile: PROFILE },
        }
      : null;
  return {
    read: async () => saved,
    write: async (data, operations, drafts) => {
      saved = structuredClone({ data, operations, drafts });
    },
    close: async () => {},
    clear: async () => {
      saved = null;
    },
  };
}

async function open() {
  await renderThemed(
    <MemberProvider>
      <Text>The app</Text>
    </MemberProvider>,
  );
  await settle();
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
}

beforeEach(async () => {
  mockApp.profileError = null;
  mockApp.cache = memoryCache(false);
  setCurrentLocale('en');
  await firstRun.clear(OWNER);
});
afterEach(() => setCurrentLocale(undefined));

describe('how the provider wires the gate and the first-run offers around the app', () => {
  it('an account that finished setup with no first-run marker goes straight to the app', async () => {
    await open();
    expect(screen.getByText('The app')).toBeTruthy();
  });

  it('a first-run marker puts the target offer in front of the app', async () => {
    await firstRun.begin(OWNER);
    await open();
    expect(screen.getByText(t('authTargetsTitle'))).toBeTruthy();
    expect(screen.queryByText('The app')).toBeNull();
  });

  it('a profile that cannot be loaded shows fixed copy, never the server or database message', async () => {
    mockApp.profileError = new Error('RAW-DB-TEXT: relation profiles does not exist');
    await open();
    expect(screen.queryByText(/RAW-DB-TEXT/)).toBeNull();
    expect(screen.getByText(t('loadFailed'))).toBeTruthy();
  });

  it('a profile that cannot be loaded falls back to the cached one, as before the gate', async () => {
    mockApp.profileError = new Error('Network request failed');
    mockApp.cache = memoryCache(true);
    await open();
    expect(screen.getByText('The app')).toBeTruthy();
  });
});
