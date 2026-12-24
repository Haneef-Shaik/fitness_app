import { act, fireEvent, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import type { SetupStep } from '@fitlog/domain';
import type { AccountStatus } from '@/data/onboarding';
import type { GymAccess } from '@/shell/deep-link';
import { setCurrentLocale, t } from '@/lib/i18n';
import { OnboardingGate } from '../OnboardingGate';
import { createFirstRun } from '../first-run';
import { useStaffSkippedSetup } from '../StaffSetupSkip';
import { OWNER, memoryStore, renderThemed, settle } from './support';

// SC-5.staff, box 1 and box 2 at the gate: gym staff with no register link skip the member setup and reach the app;
// a new member, and an account that is both staff and member, still meet it; the notices, the date of birth, the under-18
// refusal and the resume point are not touched.

const GYM = '11111111-1111-4111-8111-111111111111';
const mockApi = {
  loadAccountSnapshot: jest.fn(),
  saveSetupStep: jest.fn(),
  loadCurrentNotices: jest.fn(),
  activateMember: jest.fn(),
};
const mockAccess = { read: jest.fn() };
const mockDevice = memoryStore();
const mockCache = { hasProfile: false };

jest.mock('react-native-reanimated', () =>
  jest.requireActual('@/motion/__tests__/reanimated-fake'),
);
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => {}),
}));
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual('react-native-safe-area-context/jest/mock').default,
);
jest.mock('@/lib/supabase', () => ({
  backendConfigured: true,
  supabase: null,
  requireBackend: () => ({}),
}));
jest.mock('@/shell/access', () => ({
  loadGymAccess: (...args: unknown[]) => mockAccess.read(...args),
}));
jest.mock('../onboarding-api', () => ({
  providerName: jest.fn(async () => null),
  loadAccountSnapshot: (...args: unknown[]) => mockApi.loadAccountSnapshot(...args),
  saveSetupStep: (...args: unknown[]) => mockApi.saveSetupStep(...args),
  loadCurrentNotices: (...args: unknown[]) => mockApi.loadCurrentNotices(...args),
  activateMember: (...args: unknown[]) => mockApi.activateMember(...args),
}));
jest.mock('../session-actions', () => {
  const { createFirstRun: make } =
    jest.requireActual<typeof import('../first-run')>('../first-run');
  const store = {
    getItem: (key: string) => mockDevice.getItem(key),
    setItem: (key: string, value: string) => mockDevice.setItem(key, value),
    removeItem: (key: string) => mockDevice.removeItem(key),
  };
  const first = make(store);
  return {
    deviceAdmits: async (userId: string) =>
      (await first.wasAdmitted(userId)) || mockCache.hasProfile,
    firstRun: first,
    eligibilityDrafts: {
      load: async () => ({}),
      save: async (_: string, d: object) => d,
      clear: async () => {},
    },
    signOutAndForget: jest.fn(),
    forgetAccount: async (userId: string) => {
      await first.markRefused(userId);
      await first.unmarkAdmitted(userId);
      await first.unmarkStaffSkip(userId);
    },
  };
});

const session = { user: { id: OWNER, email_confirmed_at: '2026-12-01T00:00:00Z' } } as never;
function snapshot(over: { accountStatus?: AccountStatus; setupStep: SetupStep | null }) {
  const { accountStatus = 'active', setupStep } = over;
  return {
    state: {
      session: { userId: OWNER, emailVerified: true },
      accountStatus,
      profile: setupStep === null ? null : { setupStep },
    },
    answers: {},
    displayName: 'Arjun',
    dateOfBirth: '1990-01-01',
  };
}
const access = (roles: Record<string, string>, linked: Record<string, string> = {}): GymAccess => ({
  roles: new Map(Object.entries(roles)),
  linked: new Map(Object.entries(linked)),
});
const STAFF = access({ [GYM]: 'front_desk' });

/** The app, which also shows whether the gate told the shell that setup was skipped. */
function App() {
  return <Text>{useStaffSkippedSetup() ? 'The app, staff start' : 'The app'}</Text>;
}
async function open() {
  await renderThemed(
    <OnboardingGate session={session}>
      <App />
    </OnboardingGate>,
  );
  await settle();
}

beforeEach(() => {
  mockCache.hasProfile = false;
  setCurrentLocale('en');
  mockDevice.kept.clear();
  mockAccess.read.mockReset();
  mockAccess.read.mockResolvedValue(access({}));
  mockApi.loadCurrentNotices.mockResolvedValue({ terms: 'terms-v2', privacy: 'privacy-v3' });
});
afterEach(() => {
  jest.useRealTimers();
  setCurrentLocale(undefined);
});

describe('gym staff skip the member setup (box 1)', () => {
  it.each(['units', 'experience', 'schedule', 'goal', 'body'] as const)(
    'a staff-only account at the %s step opens the app, with no setup step shown',
    async (step) => {
      mockAccess.read.mockResolvedValue(STAFF);
      mockApi.loadAccountSnapshot.mockResolvedValue(snapshot({ setupStep: step }));
      await open();
      expect(screen.getByText('The app, staff start')).toBeTruthy();
      expect(screen.queryByText(t('authUnitsTitle'))).toBeNull();
      expect(screen.queryByText(t('authExpTitle'))).toBeNull();
      expect(mockAccess.read).toHaveBeenCalledWith(OWNER);
    },
  );

  it('writes nothing to the server to skip: no setup step is saved', async () => {
    mockAccess.read.mockResolvedValue(STAFF);
    mockApi.loadAccountSnapshot.mockResolvedValue(snapshot({ setupStep: 'units' }));
    await open();
    expect(mockApi.saveSetupStep).not.toHaveBeenCalled();
    expect(mockApi.activateMember).not.toHaveBeenCalled();
  });

  it('shows "Checking your account" while the roles are read, then the member setup if they never arrive', async () => {
    jest.useFakeTimers();
    mockAccess.read.mockReturnValue(new Promise(() => {}));
    mockApi.loadAccountSnapshot.mockResolvedValue(snapshot({ setupStep: 'units' }));
    await renderThemed(
      <OnboardingGate session={session}>
        <App />
      </OnboardingGate>,
    );
    await act(async () => {});
    expect(screen.getByText(t('authCheckingAccount'))).toBeTruthy();
    expect(screen.queryByText(t('authUnitsTitle'))).toBeNull();
    await act(async () => {
      await jest.advanceTimersByTimeAsync(3500);
    });
    expect(screen.getByText(t('authUnitsTitle'))).toBeTruthy();
    expect(screen.queryByText(/The app/)).toBeNull();
  });
});

describe('everyone else still meets the member setup (box 2)', () => {
  it('a new member (no role, no link) at the first setup step', async () => {
    mockApi.loadAccountSnapshot.mockResolvedValue(snapshot({ setupStep: 'units' }));
    await open();
    expect(screen.getByText(t('authUnitsTitle'))).toBeTruthy();
    expect(screen.queryByText('The app')).toBeNull();
  });

  it('an account that is both staff and member (linked to a register row) still gets setup', async () => {
    mockAccess.read.mockResolvedValue(access({ [GYM]: 'owner' }, { [GYM]: 'row-1' }));
    mockApi.loadAccountSnapshot.mockResolvedValue(snapshot({ setupStep: 'experience' }));
    await open();
    expect(screen.getByText(t('authExpTitle'))).toBeTruthy();
    expect(screen.queryByText(/The app/)).toBeNull();
  });

  it('a linked member with no staff role opens the app without the setup (G18.app, AC07)', async () => {
    mockAccess.read.mockResolvedValue(access({}, { [GYM]: 'row-1' }));
    mockApi.loadAccountSnapshot.mockResolvedValue(snapshot({ setupStep: 'schedule' }));
    await open();
    expect(screen.getByText('The app, staff start')).toBeTruthy();
    expect(screen.queryByText(t('authDaysTitle'))).toBeNull();
  });

  it('an account that is both staff and a linked member still gets the setup', async () => {
    mockAccess.read.mockResolvedValue(access({ [GYM]: 'owner' }, { [GYM]: 'row-1' }));
    mockApi.loadAccountSnapshot.mockResolvedValue(snapshot({ setupStep: 'schedule' }));
    await open();
    expect(screen.getByText(t('authDaysTitle'))).toBeTruthy();
  });

  it('resume after a kill is the server step, for a member, unchanged', async () => {
    mockApi.loadAccountSnapshot.mockResolvedValue(snapshot({ setupStep: 'goal' }));
    await open();
    expect(screen.getByText(t('authGoalTitle'))).toBeTruthy();
  });

  it('staff with no profile yet (the notices and date of birth) still see them: the age check is never skipped', async () => {
    mockAccess.read.mockResolvedValue(STAFF);
    mockApi.loadAccountSnapshot.mockResolvedValue(
      snapshot({ accountStatus: 'none', setupStep: null }),
    );
    await open();
    expect(screen.getByText(t('authEligTitle'))).toBeTruthy();
    expect(mockAccess.read).not.toHaveBeenCalled();
  });

  it.each(['disabled', 'deletion_pending'] as const)(
    'a %s staff account is still refused',
    async (status) => {
      mockAccess.read.mockResolvedValue(STAFF);
      mockApi.loadAccountSnapshot.mockResolvedValue(
        snapshot({ accountStatus: status, setupStep: 'units' }),
      );
      await open();
      expect(screen.getByText(t('authUnavailableTitle'))).toBeTruthy();
      expect(screen.queryByText(/The app/)).toBeNull();
    },
  );

  it('a finished setup is an ordinary start: no staff start', async () => {
    mockAccess.read.mockResolvedValue(STAFF);
    mockApi.loadAccountSnapshot.mockResolvedValue(snapshot({ setupStep: 'done' }));
    await open();
    expect(screen.getByText('The app')).toBeTruthy();
    expect(mockAccess.read).not.toHaveBeenCalled();
  });
});

describe('when the roles cannot be read, the member setup shows as before', () => {
  it('a failed read', async () => {
    mockAccess.read.mockRejectedValue(new Error('Network request failed'));
    mockApi.loadAccountSnapshot.mockResolvedValue(snapshot({ setupStep: 'units' }));
    await open();
    expect(screen.getByText(t('authUnitsTitle'))).toBeTruthy();
    expect(screen.queryByText(/The app/)).toBeNull();
  });
});

describe('roles that cannot be read change nothing the device remembers', () => {
  const first = () => createFirstRun(mockDevice);

  it('an admitted staff start stays admitted through a failed roles read, which shows the member setup for now', async () => {
    await first().markAdmitted(OWNER);
    await first().markStaffSkip(OWNER);
    mockAccess.read.mockRejectedValue(new Error('Network request failed'));
    mockApi.loadAccountSnapshot.mockResolvedValue(snapshot({ setupStep: 'units' }));
    await open();
    expect(screen.getByText(t('authUnitsTitle'))).toBeTruthy();
    expect(await first().wasAdmitted(OWNER)).toBe(true);
    expect(await first().wasStaffSkip(OWNER)).toBe(true);
  });
});

describe('what the device remembers', () => {
  const first = () => createFirstRun(mockDevice);

  it('a skipped setup is remembered as admitted, with its staff start', async () => {
    mockAccess.read.mockResolvedValue(STAFF);
    mockApi.loadAccountSnapshot.mockResolvedValue(snapshot({ setupStep: 'units' }));
    await open();
    expect(await first().wasAdmitted(OWNER)).toBe(true);
    expect(await first().wasStaffSkip(OWNER)).toBe(true);
  });

  it('an offline cold start of that account opens the app with the staff start', async () => {
    await first().markAdmitted(OWNER);
    await first().markStaffSkip(OWNER);
    mockApi.loadAccountSnapshot.mockRejectedValue(new Error('Network request failed'));
    await open();
    expect(screen.getByText('The app, staff start')).toBeTruthy();
  });

  it('an offline cold start of an ordinary admitted member has no staff start', async () => {
    await first().markAdmitted(OWNER);
    mockApi.loadAccountSnapshot.mockRejectedValue(new Error('Network request failed'));
    await open();
    expect(screen.getByText('The app')).toBeTruthy();
  });

  it('an offline cold start never skips setup for a device that never admitted the account', async () => {
    await first().markStaffSkip(OWNER);
    mockApi.loadAccountSnapshot.mockRejectedValue(new Error('Network request failed'));
    await open();
    expect(screen.queryByText(/The app/)).toBeNull();
    expect(screen.getByText(t('authRetry'))).toBeTruthy();
  });

  it('once the server says the setup is done, or the account is no longer staff-only, the staff start and admission are taken back', async () => {
    await first().markAdmitted(OWNER);
    await first().markStaffSkip(OWNER);
    mockApi.loadAccountSnapshot.mockResolvedValue(snapshot({ setupStep: 'done' }));
    await open();
    expect(await first().wasStaffSkip(OWNER)).toBe(false);

    await first().markStaffSkip(OWNER);
    mockAccess.read.mockResolvedValue(access({ [GYM]: 'owner' }, { [GYM]: 'row-1' }));
    mockApi.loadAccountSnapshot.mockResolvedValue(snapshot({ setupStep: 'units' }));
    await open();
    expect(await first().wasStaffSkip(OWNER)).toBe(false);
    expect(await first().wasAdmitted(OWNER)).toBe(false);
  });

  it('an unreadable staff marker on an admitted device still opens the app, with no staff start', async () => {
    await first().markAdmitted(OWNER);
    const read = mockDevice.getItem;
    mockDevice.getItem = async (key: string) => {
      if (key.endsWith('.staffskip')) throw new Error('keychain locked');
      return read(key);
    };
    try {
      mockApi.loadAccountSnapshot.mockRejectedValue(new Error('Network request failed'));
      await open();
      expect(screen.getByText('The app')).toBeTruthy();
    } finally {
      mockDevice.getItem = read;
    }
  });

  it('a device store that refuses the marker writes still opens the staff start', async () => {
    mockAccess.read.mockResolvedValue(STAFF);
    const write = mockDevice.setItem;
    mockDevice.setItem = async () => {
      throw new Error('disk full');
    };
    try {
      mockApi.loadAccountSnapshot.mockResolvedValue(snapshot({ setupStep: 'units' }));
      await open();
      expect(screen.getByText('The app, staff start')).toBeTruthy();
    } finally {
      mockDevice.setItem = write;
    }
  });

  it('a signed-out account leaves no staff start behind', async () => {
    await first().markStaffSkip(OWNER);
    await first().clear(OWNER);
    expect(await first().wasStaffSkip(OWNER)).toBe(false);
  });

  it('a retry after an error opens the staff start', async () => {
    mockApi.loadAccountSnapshot.mockRejectedValueOnce(new Error('Network request failed'));
    await open();
    mockAccess.read.mockResolvedValue(STAFF);
    mockApi.loadAccountSnapshot.mockResolvedValue(snapshot({ setupStep: 'units' }));
    fireEvent.press(screen.getByLabelText(t('authRetry')));
    await settle();
    expect(screen.getByText('The app, staff start')).toBeTruthy();
  });
});
