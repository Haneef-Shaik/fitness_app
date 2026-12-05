import { fireEvent, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import type { SetupAnswers, SetupStep } from '@fitlog/domain';
import type { AccountStatus } from '@/data/onboarding';
import { setCurrentLocale, t } from '@/lib/i18n';
import { OnboardingGate } from '../OnboardingGate';
import { createFirstRun } from '../first-run';
import { OWNER, memoryStore, renderThemed, settle } from './support';

const mockApi = {
  loadAccountSnapshot: jest.fn(),
  saveSetupStep: jest.fn(),
  loadCurrentNotices: jest.fn(),
  activateMember: jest.fn(),
};
const mockDevice = memoryStore();
const mockSignOut = jest.fn();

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
jest.mock('../onboarding-api', () => ({
  loadAccountSnapshot: (...args: unknown[]) => mockApi.loadAccountSnapshot(...args),
  saveSetupStep: (...args: unknown[]) => mockApi.saveSetupStep(...args),
  loadCurrentNotices: (...args: unknown[]) => mockApi.loadCurrentNotices(...args),
  activateMember: (...args: unknown[]) => mockApi.activateMember(...args),
}));
jest.mock('../session-actions', () => {
  const { createFirstRun: make } =
    jest.requireActual<typeof import('../first-run')>('../first-run');
  return {
    firstRun: make({
      getItem: (key: string) => mockDevice.getItem(key),
      setItem: (key: string, value: string) => mockDevice.setItem(key, value),
      removeItem: (key: string) => mockDevice.removeItem(key),
    }),
    eligibilityDrafts: {
      load: async () => ({}),
      save: async (_: string, d: object) => d,
      clear: async () => {},
    },
    signOutAndForget: (...args: unknown[]) => mockSignOut(...args),
  };
});

const session = (verified = true) =>
  ({ user: { id: OWNER, email_confirmed_at: verified ? '2026-12-01T00:00:00Z' : null } }) as never;
function snapshot(over: {
  accountStatus?: AccountStatus;
  setupStep?: SetupStep | null;
  answers?: SetupAnswers;
  emailVerified?: boolean;
}) {
  const {
    accountStatus = 'active',
    setupStep = 'units',
    answers = {},
    emailVerified = true,
  } = over;
  return {
    state: {
      session: { userId: OWNER, emailVerified },
      accountStatus,
      profile: setupStep === null ? null : { setupStep },
    },
    answers,
    displayName: 'Arjun',
    dateOfBirth: '1990-01-01',
  };
}
async function open(sess = session()) {
  await renderThemed(
    <OnboardingGate session={sess}>
      <Text>The app</Text>
    </OnboardingGate>,
  );
  await settle();
}

beforeEach(() => {
  setCurrentLocale('en');
  mockDevice.kept.clear();
  mockApi.loadCurrentNotices.mockResolvedValue({ terms: 'terms-v2', privacy: 'privacy-v3' });
  mockApi.saveSetupStep.mockResolvedValue('experience');
  mockSignOut.mockResolvedValue(undefined);
});
afterEach(() => setCurrentLocale(undefined));

describe('onboarding resumes at the right step (box 2)', () => {
  it('an account with no profile goes to the notices and date of birth', async () => {
    mockApi.loadAccountSnapshot.mockResolvedValue(
      snapshot({ accountStatus: 'none', setupStep: null }),
    );
    await open();
    expect(screen.getByText(t('authEligTitle'))).toBeTruthy();
  });

  it.each([
    ['units', 'authUnitsTitle'],
    ['experience', 'authExpTitle'],
    ['schedule', 'authDaysTitle'],
    ['goal', 'authGoalTitle'],
    ['body', 'authBodyTitle'],
  ] as const)(
    'an activated account whose server step is %s opens that step, not the app',
    async (step, title) => {
      mockApi.loadAccountSnapshot.mockResolvedValue(snapshot({ setupStep: step }));
      await open();
      expect(screen.getByText(t(title))).toBeTruthy();
      expect(screen.queryByText('The app')).toBeNull();
    },
  );

  it('shows earlier answers again when a step is reopened after a kill', async () => {
    mockApi.loadAccountSnapshot.mockResolvedValue(
      snapshot({ setupStep: 'goal', answers: { goal: { goal: 'strength' } } }),
    );
    await open();
    expect(screen.getByLabelText(t('authGoalStrength')).props.accessibilityState.checked).toBe(
      true,
    );
  });

  it('a finished setup opens the app, and remembers on the device that this account was admitted', async () => {
    mockApi.loadAccountSnapshot.mockResolvedValue(snapshot({ setupStep: 'done' }));
    await open();
    expect(screen.getByText('The app')).toBeTruthy();
    expect(await createFirstRun(mockDevice).wasAdmitted(OWNER)).toBe(true);
  });

  it("saving a step asks the server again, so the resume point is the server's, and shows the next step", async () => {
    mockApi.loadAccountSnapshot
      .mockResolvedValueOnce(snapshot({ setupStep: 'units' }))
      .mockResolvedValueOnce(snapshot({ setupStep: 'experience' }));
    mockApi.saveSetupStep.mockResolvedValue('experience');
    await open();
    fireEvent.press(screen.getByLabelText(t('authNext')));
    await settle();
    expect(mockApi.saveSetupStep).toHaveBeenCalledWith(
      'units',
      expect.objectContaining({ weightUnit: 'kg' }),
    );
    expect(mockApi.loadAccountSnapshot).toHaveBeenCalledTimes(2);
    expect(screen.getByText(t('authExpTitle'))).toBeTruthy();
  });

  it('finishing the body step starts the first-run offers on this device, and then opens the app', async () => {
    mockApi.loadAccountSnapshot
      .mockResolvedValueOnce(snapshot({ setupStep: 'body' }))
      .mockResolvedValueOnce(snapshot({ setupStep: 'done' }));
    mockApi.saveSetupStep.mockResolvedValue('done');
    await open();
    fireEvent.press(screen.getByLabelText(t('authSkip')));
    await settle();
    expect(mockApi.saveSetupStep).toHaveBeenCalledWith('body', {});
    expect(await createFirstRun(mockDevice).current(OWNER)).toBe('targets');
    expect(screen.getByText('The app')).toBeTruthy();
  });
});

describe('accounts that are not admitted', () => {
  it.each(['disabled', 'deletion_pending'] as const)(
    'a %s account is told so and can only sign out',
    async (status) => {
      mockApi.loadAccountSnapshot.mockResolvedValue(
        snapshot({ accountStatus: status, setupStep: null }),
      );
      await open();
      expect(screen.getByText(t('authUnavailableTitle'))).toBeTruthy();
      expect(screen.queryByText('The app')).toBeNull();
      fireEvent.press(screen.getByLabelText(t('authSignOut')));
      expect(mockSignOut).toHaveBeenCalledWith(OWNER);
    },
  );

  it('an unverified email never reaches the app or the notices', async () => {
    mockApi.loadAccountSnapshot.mockResolvedValue(
      snapshot({ emailVerified: false, setupStep: null, accountStatus: 'none' }),
    );
    await open(session(false));
    expect(screen.getByText(t('authUnavailableTitle'))).toBeTruthy();
    expect(screen.queryByText(t('authEligTitle'))).toBeNull();
  });
});

describe('when the server cannot be reached', () => {
  it('a device that has admitted the account opens the app from its cache, as before the gate', async () => {
    await createFirstRun(mockDevice).markAdmitted(OWNER);
    mockApi.loadAccountSnapshot.mockRejectedValue(new Error('Network request failed'));
    await open();
    expect(screen.getByText('The app')).toBeTruthy();
  });

  it('a device that has never admitted it shows an error with Try again, never the app', async () => {
    mockApi.loadAccountSnapshot.mockRejectedValueOnce(new Error('Network request failed'));
    await open();
    expect(screen.queryByText('The app')).toBeNull();
    mockApi.loadAccountSnapshot.mockResolvedValue(snapshot({ setupStep: 'done' }));
    fireEvent.press(screen.getByLabelText(t('authRetry')));
    await settle();
    expect(screen.getByText('The app')).toBeTruthy();
  });
});
