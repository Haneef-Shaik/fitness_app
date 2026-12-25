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
const mockForget = jest.fn();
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
  const first = make({
    getItem: (key: string) => mockDevice.getItem(key),
    setItem: (key: string, value: string) => mockDevice.setItem(key, value),
    removeItem: (key: string) => mockDevice.removeItem(key),
  });
  return {
    deviceAdmits: async (userId: string) =>
      (await first.wasAdmitted(userId)) || mockCache.hasProfile,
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
    forgetAccount: async (userId: string) => {
      mockForget(userId);
      await first.markRefused(userId);
      await first.unmarkAdmitted(userId);
    },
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
  mockCache.hasProfile = false;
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
    ['units', 'authExpTitle'],
    ['experience', 'authExpTitle'],
    ['schedule', 'authDaysTitle'],
    ['goal', 'authGoalTitle'],
    // Height and activity are not asked while no estimate can use them: the goal screen closes that server step.
    ['body', 'authGoalTitle'],
  ] as const)(
    'an activated account whose server step is %s opens the screen that asks it, not the app',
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

  it('saving a screen goes straight on to the next one, without checking the account again', async () => {
    mockApi.loadAccountSnapshot.mockResolvedValueOnce(snapshot({ setupStep: 'units' }));
    mockApi.saveSetupStep.mockResolvedValueOnce('experience').mockResolvedValueOnce('schedule');
    await open();
    fireEvent.press(screen.getByLabelText(`${t('authExpNew')}. ${t('authExpNewBody')}`));
    fireEvent.press(screen.getByLabelText(t('authNext')));
    await settle();
    expect(mockApi.saveSetupStep).toHaveBeenCalledWith(
      'units',
      expect.objectContaining({ weightUnit: 'kg' }),
    );
    expect(mockApi.saveSetupStep).toHaveBeenCalledWith('experience', { experience: 'new' });
    expect(mockApi.loadAccountSnapshot).toHaveBeenCalledTimes(1);
    expect(screen.getByText(t('authDaysTitle'))).toBeTruthy();
  });

  it('finishing the last screen starts the first-run offers on this device, and then opens the app', async () => {
    mockApi.loadAccountSnapshot
      .mockResolvedValueOnce(
        snapshot({ setupStep: 'body', answers: { goal: { goal: 'strength' } } }),
      )
      .mockResolvedValueOnce(snapshot({ setupStep: 'done' }));
    mockApi.saveSetupStep.mockResolvedValueOnce('body').mockResolvedValueOnce('done');
    await open();
    fireEvent.press(screen.getByLabelText(t('authNext')));
    await settle();
    expect(mockApi.saveSetupStep).toHaveBeenLastCalledWith('body', {});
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
      // D17: the server took the account back, so this device forgets it (cache, admission) and does not merely unmark it
      expect(mockForget).toHaveBeenCalledWith(OWNER);
      fireEvent.press(screen.getByLabelText(t('authSignOut')));
      expect(mockSignOut).toHaveBeenCalledWith(OWNER);
    },
  );

  it('an active account the server shows no profile for is forgotten; a new account and an unverified email are not', async () => {
    mockApi.loadAccountSnapshot.mockResolvedValue({
      ...snapshot({ accountStatus: 'active', setupStep: null }),
      state: {
        session: { userId: OWNER, emailVerified: true },
        accountStatus: 'active',
        profile: null,
      },
    });
    await open();
    expect(screen.getByText(t('authUnavailableTitle'))).toBeTruthy();
    expect(mockForget).toHaveBeenCalledWith(OWNER);
  });

  it('a new account (no profile yet) goes to eligibility and forgets nothing', async () => {
    mockApi.loadAccountSnapshot.mockResolvedValue(
      snapshot({ accountStatus: 'none', setupStep: null }),
    );
    await open();
    expect(mockForget).not.toHaveBeenCalled();
  });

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
  const offline = () => new Error('Network request failed');
  // supabase-js wraps a failed fetch in a PostgREST-shaped error with an empty code
  const wrapped = () => ({ message: 'TypeError: Network request failed', code: '' });

  it('a device that has admitted the account opens the app from its cache, as before the gate', async () => {
    await createFirstRun(mockDevice).markAdmitted(OWNER);
    mockApi.loadAccountSnapshot.mockRejectedValue(offline());
    await open();
    expect(screen.getByText('The app')).toBeTruthy();
  });

  it('a wrapped fetch failure with an empty code counts as the network too', async () => {
    await createFirstRun(mockDevice).markAdmitted(OWNER);
    mockApi.loadAccountSnapshot.mockRejectedValue(wrapped());
    await open();
    expect(screen.getByText('The app')).toBeTruthy();
  });

  it('an account set up before the gate existed (a cached profile, no marker) still opens offline', async () => {
    mockCache.hasProfile = true;
    mockApi.loadAccountSnapshot.mockRejectedValue(offline());
    await open();
    expect(screen.getByText('The app')).toBeTruthy();
  });

  it('a device that has never admitted it shows an error with Try again, never the app', async () => {
    mockApi.loadAccountSnapshot.mockRejectedValueOnce(offline());
    await open();
    expect(screen.queryByText('The app')).toBeNull();
    mockApi.loadAccountSnapshot.mockResolvedValue(snapshot({ setupStep: 'done' }));
    fireEvent.press(screen.getByLabelText(t('authRetry')));
    await settle();
    expect(screen.getByText('The app')).toBeTruthy();
  });

  it('the error panel also offers Sign out, so a member who just signed in with Google is never stuck on it', async () => {
    mockApi.loadAccountSnapshot.mockRejectedValue(offline());
    await open();
    expect(screen.getByLabelText(t('authRetry'))).toBeTruthy();
    fireEvent.press(screen.getByLabelText(t('authSignOut')));
    await settle();
    expect(mockSignOut).toHaveBeenCalledWith(OWNER);
    expect(screen.queryByText('The app')).toBeNull();
  });

  it.each([
    ['a refused read (42501)', { code: '42501', message: 'permission denied' }],
    ['a revoked session (401)', { status: 401, message: 'JWT expired' }],
    ['a reply the app cannot parse', new Error('Invalid enum value')],
  ])(
    '%s is a server answer: the error panel, never the cached app, even on an admitted device',
    async (_, failure) => {
      await createFirstRun(mockDevice).markAdmitted(OWNER);
      mockCache.hasProfile = true;
      mockApi.loadAccountSnapshot.mockRejectedValue(failure);
      await open();
      expect(screen.queryByText('The app')).toBeNull();
      expect(screen.getByText(t('authRetry'))).toBeTruthy();
    },
  );

  it.each([
    ['a revoked session', { status: 403, code: 'session_not_found', message: 'gone' }, true],
    [
      'a banned account read (403 with 42501)',
      { status: 403, code: '42501', message: 'denied' },
      true,
    ],
    ['a read with no status (42501 only): could not load, not a refusal', { code: '42501' }, false],
    [
      'an expired token in flight (PGRST301): the refresh heals it',
      { status: 401, code: 'PGRST301', message: 'JWT expired' },
      false,
    ],
    ['a bare 401 from a gateway', { status: 401, message: 'Invalid API key' }, false],
    ['a proxy page (403, no code)', { status: 403 }, false],
    ['a missing function after a deploy (404)', { status: 404, code: 'PGRST202' }, false],
    ['a banned account (403, user_banned)', { status: 403, code: 'user_banned' }, true],
    ['a gateway error (502)', { status: 502, code: '' }, false],
    ['no answer at all', { status: 0, code: '' }, false],
    [
      'a reply the app cannot parse',
      Object.assign(new Error('Invalid enum value'), { status: 200 }),
      false,
    ],
  ])(
    '%s: the account is forgotten only when the server refused it (D17)',
    async (_, failure, forgotten) => {
      await createFirstRun(mockDevice).markAdmitted(OWNER);
      mockApi.loadAccountSnapshot.mockRejectedValue(failure);
      await open();
      if (forgotten) expect(mockForget).toHaveBeenCalledWith(OWNER);
      else expect(mockForget).not.toHaveBeenCalled();
    },
  );

  it('the device admission is written only at home, and any other server answer takes it back', async () => {
    const first = createFirstRun(mockDevice);
    for (const step of ['units', 'goal'] as const) {
      mockDevice.kept.clear();
      mockApi.loadAccountSnapshot.mockResolvedValue(snapshot({ setupStep: step }));
      await open();
      expect(await first.wasAdmitted(OWNER)).toBe(false);
    }
    // an account that is only part way through setup is not a refusal: nothing is forgotten
    expect(mockForget).not.toHaveBeenCalled();
    mockApi.loadAccountSnapshot.mockResolvedValue(snapshot({ setupStep: 'done' }));
    await open();
    expect(await first.wasAdmitted(OWNER)).toBe(true);
    for (const accountStatus of ['disabled', 'deletion_pending'] as const) {
      await first.markAdmitted(OWNER);
      mockApi.loadAccountSnapshot.mockResolvedValue(snapshot({ accountStatus, setupStep: 'done' }));
      await open();
      expect(await first.wasAdmitted(OWNER)).toBe(false);
      expect(mockForget).toHaveBeenLastCalledWith(OWNER);
    }
    // so a later cold start with no network is an error, not the app
    mockApi.loadAccountSnapshot.mockRejectedValue(offline());
    await open();
    expect(screen.queryByText('The app')).toBeNull();
  });
});
