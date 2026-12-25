import { fireEvent, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import type { SetupStep } from '@fitlog/domain';
import type { AccountStatus } from '@/data/onboarding';
import type { GymAccess } from '@/shell/deep-link';
import { setCurrentLocale, t } from '@/lib/i18n';
import { claimInvite, lookupInvite } from '@/data/gym-link-api';
import { OnboardingGate } from '../OnboardingGate';
import { useStaffSkippedSetup } from '../StaffSetupSkip';
import { OWNER, memoryStore, renderThemed, settle } from './support';

// G18.app (AC07, A-13): an invited adult enters the gym code at a personal setup step, before any fitness setup. A claim ends
// with the account linked, so the gate (which re-reads the account's gyms) opens the app on the gym; declining leaves the
// setup exactly where it was. Only while the gym pilot is enabled, and never before the notices and date of birth are done.

const GYM = '11111111-1111-4111-8111-111111111111';
const mockApi = {
  loadAccountSnapshot: jest.fn(),
  saveSetupStep: jest.fn(),
  loadCurrentNotices: jest.fn(),
  activateMember: jest.fn(),
};
const mockAccess = { read: jest.fn() };
const mockPilot = { on: true };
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
jest.mock('@/shell/gym-pilot', () => ({
  get GYM_PILOT_ENABLED() {
    return mockPilot.on;
  },
}));
jest.mock('@/data/gym-link-api', () => ({
  ...jest.requireActual('@/data/gym-link-api'),
  lookupInvite: jest.fn(),
  claimInvite: jest.fn(),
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

const LINKED = { status: 'linked', gymId: GYM, memberId: 'row-1', gymName: 'Iron Works' };
const press = async (label: string) => {
  fireEvent.press(screen.getByText(label));
  await settle();
};

beforeEach(() => {
  mockPilot.on = true;
  mockCache.hasProfile = false;
  setCurrentLocale('en');
  mockDevice.kept.clear();
  mockAccess.read.mockReset();
  mockAccess.read.mockResolvedValue(access({}));
  mockApi.loadAccountSnapshot.mockReset();
  mockApi.loadCurrentNotices.mockResolvedValue({ terms: 'terms-v2', privacy: 'privacy-v3' });
  jest.mocked(lookupInvite).mockReset();
  jest.mocked(claimInvite).mockReset();
  jest.mocked(lookupInvite).mockResolvedValue({
    status: 'valid',
    gymName: 'Iron Works',
    expiresAt: '2026-12-27T00:00:00+00:00',
  } as never);
  jest.mocked(claimInvite).mockResolvedValue(LINKED as never);
});
afterEach(() => setCurrentLocale(undefined));

describe('"I have a gym invite" at the first setup step', () => {
  it.each(['units', 'experience', 'schedule', 'goal', 'body'] as const)(
    'is offered at the %s step while the pilot is on',
    async (step) => {
      mockApi.loadAccountSnapshot.mockResolvedValue(snapshot({ setupStep: step }));
      await open();
      expect(screen.getByText(t('joinHaveInvite'))).toBeTruthy();
    },
  );

  it('is not offered with the pilot off, and nothing about gyms shows in the setup', async () => {
    mockPilot.on = false;
    mockApi.loadAccountSnapshot.mockResolvedValue(snapshot({ setupStep: 'units' }));
    await open();
    expect(screen.queryByText(t('joinHaveInvite'))).toBeNull();
    expect(screen.getByText(t('authExpTitle'))).toBeTruthy();
  });

  it('is not offered before the notices and date of birth (the account is not active yet)', async () => {
    mockApi.loadAccountSnapshot.mockResolvedValue(
      snapshot({ accountStatus: 'none', setupStep: null }),
    );
    await open();
    expect(screen.queryByText(t('joinHaveInvite'))).toBeNull();
    expect(screen.getByText(t('authEligTitle'))).toBeTruthy();
  });

  it('declining returns to the same setup step, claims nothing and saves nothing (a declined invite leaves a working personal app)', async () => {
    mockApi.loadAccountSnapshot.mockResolvedValue(snapshot({ setupStep: 'units' }));
    await open();
    await press(t('joinHaveInvite'));
    expect(screen.getByText(t('joinTitle'))).toBeTruthy();
    await press(t('joinNotNow'));
    expect(screen.getByText(t('authExpTitle'))).toBeTruthy();
    expect(claimInvite).not.toHaveBeenCalled();
    expect(mockApi.saveSetupStep).not.toHaveBeenCalled();
  });

  it('leaving for the gym code after a saved screen comes back to the next screen, with the answers kept', async () => {
    mockApi.loadAccountSnapshot.mockResolvedValue(snapshot({ setupStep: 'units' }));
    mockApi.saveSetupStep.mockResolvedValueOnce('experience').mockResolvedValueOnce('schedule');
    await open();
    await press(t('authExpNew'));
    await press(t('authNext'));
    await press(t('joinHaveInvite'));
    await press(t('joinNotNow'));
    expect(screen.getByText(t('authDaysTitle'))).toBeTruthy();
    fireEvent.press(screen.getByLabelText(t('back')));
    expect(
      screen.getByLabelText(`${t('authExpNew')}. ${t('authExpNewBody')}`).props.accessibilityState
        .checked,
    ).toBe(true);
  });

  it('declining after the preview does the same', async () => {
    mockApi.loadAccountSnapshot.mockResolvedValue(snapshot({ setupStep: 'units' }));
    await open();
    await press(t('joinHaveInvite'));
    fireEvent.changeText(screen.getByLabelText(t('joinCodeLabel')), 'ABCDEFGHJKLM');
    await press(t('joinContinue'));
    await press(t('joinNotNow'));
    expect(screen.getByText(t('authExpTitle'))).toBeTruthy();
    expect(claimInvite).not.toHaveBeenCalled();
  });

  it('joining links the account, and the gate then opens the app on the gym without the fitness setup (AC07)', async () => {
    mockApi.loadAccountSnapshot.mockResolvedValue(snapshot({ setupStep: 'units' }));
    await open();
    await press(t('joinHaveInvite'));
    fireEvent.changeText(screen.getByLabelText(t('joinCodeLabel')), 'ABCDEFGHJKLM');
    await press(t('joinContinue'));
    // The account's gyms now hold the link, as the server's list would after the claim.
    mockAccess.read.mockResolvedValue(access({}, { [GYM]: 'row-1' }));
    await press('Join Iron Works');
    expect(claimInvite).toHaveBeenCalledTimes(1);
    await press(t('joinOpenCard'));
    expect(screen.getByText('The app, staff start')).toBeTruthy();
    expect(mockApi.saveSetupStep).not.toHaveBeenCalled();
  });

  it('a refused claim leaves the member in the join flow, not in the app', async () => {
    jest
      .mocked(claimInvite)
      .mockResolvedValue({ status: 'rejected', reason: 'phone_mismatch' } as never);
    mockApi.loadAccountSnapshot.mockResolvedValue(snapshot({ setupStep: 'units' }));
    await open();
    await press(t('joinHaveInvite'));
    fireEvent.changeText(screen.getByLabelText(t('joinCodeLabel')), 'ABCDEFGHJKLM');
    await press(t('joinContinue'));
    await press('Join Iron Works');
    expect(screen.getByText(t('joinRefusedMismatchTitle'))).toBeTruthy();
    expect(screen.queryByText(/The app/)).toBeNull();
    await press(t('joinNotNow'));
    expect(screen.getByText(t('authExpTitle'))).toBeTruthy();
  });
});
