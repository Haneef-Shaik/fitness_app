/**
 * MB-3 and SC-5 meet in MemberProvider: the onboarding gate admits only an activated account, so an account with no
 * profile is a failure to load and never "a new member" (SC-5); a profile saved on this device still opens the workspace
 * when the backend cannot answer (MB-3, AC32). Only the network, native modules and the gate are faked.
 */
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import type { Operation } from '@fitlog/domain';
import { getCurrentLocale, setCurrentLocale, t } from '@/lib/i18n';
import { ThemeProvider } from '@/theme';
import type { Admission } from '../admission';
import { createAdmission } from '../admission';
import { MemberProvider } from '../MemberProvider';
import { afterStoreClosed } from '../store-closing';
import { discardProfile, prefetchProfile } from '../profile-prefetch';
import type { LocalCache, MemberData, Profile } from '../types';
import { emptyMemberData } from '../types';

const owner = '00000000-0000-4000-8000-000000000001';
const savedProfile: Profile = {
  id: owner,
  displayName: 'Saved on this phone',
  timezone: 'Asia/Kolkata',
  locale: 'en',
  weightUnit: 'kg',
  lengthUnit: 'cm',
  weeklyGoal: 3,
};

const mockApp = {
  loadProfile: async (): Promise<Profile | null> => null,
  cache: undefined as LocalCache | undefined,
  opened: 0,
  admission: null as Admission | null,
  gates: 0,
  load: jest.fn(async (): Promise<never> => {
    throw new Error('Offline');
  }),
};

jest.mock('react-native-reanimated', () =>
  jest.requireActual('@/motion/__tests__/reanimated-fake'),
);
jest.mock('@/lib/supabase', () => {
  const auth = {
    getSession: jest.fn(async () => ({
      data: { session: { user: { id: '00000000-0000-4000-8000-000000000001' } } },
      error: null,
    })),
    onAuthStateChange: jest.fn(() => ({ data: { subscription: { unsubscribe: jest.fn() } } })),
    startAutoRefresh: jest.fn(),
    stopAutoRefresh: jest.fn(),
  };
  return { supabase: { auth }, backendConfigured: true };
});
jest.mock('@/data/api', () => ({
  loadProfile: () => mockApp.loadProfile(),
  currentUserId: async () => '00000000-0000-4000-8000-000000000001',
  loadMemberData: () => mockApp.load(),
  sendOperation: async () => {
    throw new Error('Offline');
  },
}));
jest.mock('../cache', () => ({
  openCache: async () => {
    mockApp.opened += 1;
    if (!mockApp.cache) throw new Error('Test cache missing');
    return mockApp.cache;
  },
}));
jest.mock('../gym-outbox', () => ({ syncGymOutbox: async () => {} }));
jest.mock('@/lib/auth-callback', () => ({
  AUTH_CALLBACK_PATH: '/auth/callback',
  createAuthCallbackHandler: () => async () => {},
}));
jest.mock('expo-linking', () => ({
  createURL: () => 'fitlog://auth/callback',
  getInitialURL: async () => null,
  addEventListener: () => ({ remove: () => {} }),
}));
jest.mock('expo-crypto', () => ({ randomUUID: () => '00000000-0000-4000-8000-000000000999' }));
// The gate and the first-run offers have their own tests (SC-5); here they pass the app through.
jest.mock('@/features/auth/OnboardingGate', () => {
  const { AdmissionContext } = jest.requireActual<typeof import('../admission')>('../admission');
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  return {
    OnboardingGate: ({ children }: { children: React.ReactNode }) => {
      useEffect(() => {
        mockApp.gates += 1;
      }, []);
      return (
        <AdmissionContext.Provider value={mockApp.admission}>{children}</AdmissionContext.Provider>
      );
    },
  };
});
jest.mock('@/features/auth/FirstRunOffers', () => ({
  FirstRunOffers: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock('@/features/auth/AuthFlow', () => ({ AuthFlow: () => null }));
jest.mock('@/features/auth/NewPasswordScreen', () => ({ NewPasswordScreen: () => null }));
jest.mock('../CommitBenchmarkScreen', () => ({ CommitBenchmarkScreen: () => null }));
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => {}),
}));
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual('react-native-safe-area-context/jest/mock').default,
);

function memoryCache(
  seed: { data: MemberData; operations: Operation[]; drafts: Record<string, unknown> } | null,
): LocalCache {
  let saved = seed;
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
const withSavedProfile = () =>
  memoryCache({ data: emptyMemberData(), operations: [], drafts: { __profile: savedProfile } });

async function launch() {
  const result = render(
    <ThemeProvider>
      <MemberProvider>
        <Text>Member home</Text>
      </MemberProvider>
    </ThemeProvider>,
  );
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  return result;
}

beforeEach(() => {
  discardProfile();
  mockApp.opened = 0;
  mockApp.cache = memoryCache(null);
  mockApp.loadProfile = async () => null;
  mockApp.admission = null;
  mockApp.gates = 0;
});

describe('the member workspace opens over the gate (MB-3 with SC-5)', () => {
  it('opens offline from the profile saved on this phone', async () => {
    mockApp.cache = withSavedProfile();
    mockApp.loadProfile = async () => {
      throw new Error('Network request failed');
    };
    await launch();
    expect(screen.getByText('Member home')).toBeTruthy();
    expect(screen.queryByText(t('loadFailed'))).toBeNull();
  });

  it('shows the load-failed state, not onboarding, on a first-ever open with no cache and no network', async () => {
    mockApp.loadProfile = async () => {
      throw new Error('Network request failed');
    };
    await launch();
    expect(screen.getByText(t('loadFailed'))).toBeTruthy();
    expect(screen.queryByText('Member home')).toBeNull();
  });

  it('treats an account the server knows no profile for as a failure to load, never as a new member', async () => {
    mockApp.loadProfile = async () => null;
    await launch();
    expect(screen.getByText(t('loadFailed'))).toBeTruthy();
    expect(screen.queryByText('Member home')).toBeNull();
  });

  it('treats no profile the same when a saved profile belongs to another account', async () => {
    mockApp.cache = memoryCache({
      data: emptyMemberData(),
      operations: [],
      drafts: { __profile: { ...savedProfile, id: '00000000-0000-4000-8000-0000000000ff' } },
    });
    mockApp.loadProfile = async () => {
      throw new Error('Network request failed');
    };
    await launch();
    expect(screen.getByText(t('loadFailed'))).toBeTruthy();
    expect(screen.queryByText('Member home')).toBeNull();
  });

  it('never shows a server message: the copy is fixed', async () => {
    mockApp.loadProfile = async () => {
      throw new Error('relation "profiles" does not exist');
    };
    await launch();
    expect(screen.getByText(t('loadFailed'))).toBeTruthy();
    expect(screen.queryByText(/profiles/)).toBeNull();
  });

  it('Retry opens the workspace once the profile can be read', async () => {
    mockApp.loadProfile = async () => {
      throw new Error('Network request failed');
    };
    await launch();
    expect(screen.getByText(t('loadFailed'))).toBeTruthy();
    mockApp.loadProfile = async () => savedProfile;
    await act(async () => {
      fireEvent.press(screen.getByText(t('retry')));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(screen.getByText('Member home')).toBeTruthy();
    expect(mockApp.opened).toBe(2);
  });
});

describe('the profile asked at sign-in is the one the workspace opens with (QA-3.cold)', () => {
  it('asks the backend once, not again after the account check', async () => {
    let asked = 0;
    mockApp.loadProfile = async () => {
      asked += 1;
      return savedProfile;
    };
    prefetchProfile(owner);
    await launch();
    expect(screen.getByText('Member home')).toBeTruthy();
    expect(asked).toBe(1);
  });

  it('asks once when nothing was asked early', async () => {
    let asked = 0;
    mockApp.loadProfile = async () => {
      asked += 1;
      return savedProfile;
    };
    await launch();
    expect(screen.getByText('Member home')).toBeTruthy();
    expect(asked).toBe(1);
  });

  it('shows the load-failed state when the early read fails and nothing is saved, and Retry asks afresh', async () => {
    let asked = 0;
    mockApp.loadProfile = async () => {
      asked += 1;
      throw new Error('Network request failed');
    };
    prefetchProfile(owner);
    await launch();
    expect(screen.getByText(t('loadFailed'))).toBeTruthy();
    // the early read failed, so the workspace looked once more itself before it gave up
    expect(asked).toBe(2);
    mockApp.loadProfile = async () => savedProfile;
    await act(async () => {
      fireEvent.press(screen.getByText(t('retry')));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(screen.getByText('Member home')).toBeTruthy();
  });

  it('looks once more when the early read failed to reach the server, and opens with what that finds', async () => {
    let asked = 0;
    mockApp.loadProfile = async () => {
      asked += 1;
      if (asked === 1) throw new Error('Network request failed');
      return savedProfile;
    };
    prefetchProfile(owner);
    await launch();
    expect(screen.getByText('Member home')).toBeTruthy();
    expect(asked).toBe(2);
  });

  it('never opens the workspace of a member with the early read of another', async () => {
    mockApp.loadProfile = async () => ({ ...savedProfile, displayName: 'Another member' });
    prefetchProfile('00000000-0000-4000-8000-0000000000ee');
    mockApp.loadProfile = async () => savedProfile;
    await launch();
    expect(screen.getByText('Member home')).toBeTruthy();
    expect(screen.queryByText('Another member')).toBeNull();
  });
});

describe('a workspace opened on the saved profile, and what the server says behind it (G19.cold)', () => {
  it('a profile read that never answers holds nothing up: the store can still close', async () => {
    mockApp.cache = withSavedProfile();
    mockApp.loadProfile = () => new Promise(() => {});
    const view = await launch();
    expect(screen.getByText('Member home')).toBeTruthy();
    view.unmount();
    let closed = false;
    void afterStoreClosed(savedProfile.id).then(() => (closed = true));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(closed).toBe(true);
  });

  it('no profile on the server closes it, and Retry asks the server instead of the phone', async () => {
    mockApp.cache = withSavedProfile();
    mockApp.loadProfile = async () => null;
    await launch();
    expect(screen.getByText(t('loadFailed'))).toBeTruthy();
    // A server that does not answer: the saved profile would open the workspace at once if the phone were trusted again.
    mockApp.loadProfile = () => new Promise(() => {});
    await act(async () => {
      fireEvent.press(screen.getByText(t('retry')));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(screen.queryByText('Member home')).toBeNull();
  });

  it('a language changed elsewhere is applied when it arrives', async () => {
    mockApp.cache = withSavedProfile();
    mockApp.loadProfile = async () => ({ ...savedProfile, locale: 'hi' });
    await launch();
    expect(getCurrentLocale()).toBe('hi');
    setCurrentLocale('en');
  });

  it('sends and loads nothing while the admission is held', async () => {
    const admission = createAdmission();
    mockApp.admission = admission;
    mockApp.cache = withSavedProfile();
    mockApp.loadProfile = async () => savedProfile;
    mockApp.load.mockClear();
    await launch();
    expect(screen.getByText('Member home')).toBeTruthy();
    expect(mockApp.load).not.toHaveBeenCalled();
    await act(async () => {
      admission.admit();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(mockApp.load).toHaveBeenCalled();
  });
});

it('another account taking the session gets a gate of its own, never the first one’s decision (G19.cold)', async () => {
  const { supabase } = jest.requireMock('@/lib/supabase');
  mockApp.cache = withSavedProfile();
  mockApp.loadProfile = async () => savedProfile;
  await launch();
  expect(mockApp.gates).toBe(1);
  const [emit] = supabase.auth.onAuthStateChange.mock.calls.at(-1);
  await act(async () => {
    emit('SIGNED_IN', { user: { id: '00000000-0000-4000-8000-0000000000bb' } });
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  expect(mockApp.gates).toBe(2);
});

it('the same account signing in again, as a checked code does, keeps its screens mounted (QA-12)', async () => {
  const { supabase } = jest.requireMock('@/lib/supabase');
  mockApp.cache = withSavedProfile();
  mockApp.loadProfile = async () => savedProfile;
  mockApp.gates = 0;
  await launch();
  const [emit] = supabase.auth.onAuthStateChange.mock.calls.at(-1);
  await act(async () => {
    emit('SIGNED_IN', { user: { id: owner } });
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  expect(mockApp.gates).toBe(1);
  expect(mockApp.opened).toBe(1);
});
