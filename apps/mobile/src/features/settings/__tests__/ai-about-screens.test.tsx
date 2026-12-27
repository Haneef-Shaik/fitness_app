/** K-08 food AI permission (what the shipped food AI does, allow and withdraw) and K-10 about. */
import { act, fireEvent, screen } from '@testing-library/react-native';
import { FoodAiError } from '@/data/food-ai';
import { ReportContext } from '@/features/report/report-context';
import { renderKit } from '@/ui/__tests__/kit-harness';
import { SettingsFailure } from '../account-api';
import { PRIVACY_POLICY_URL } from '@/lib/legal-links';
import { AboutScreen } from '../AboutScreen';
import { AiPermissionScreen } from '../AiPermissionScreen';
import { memberFixture, uuid } from './settings-fixtures';

jest.mock('react-native-reanimated', () =>
  jest.requireActual('@/motion/__tests__/reanimated-fake'),
);
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: jest.fn(() => ({ width: 411, height: 914, scale: 2.625, fontScale: 1 })),
}));
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => {}),
}));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: jest.requireActual('react-native').View,
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('expo-crypto', () => ({ randomUUID: () => '00000000-0000-4000-8000-000000000042' }));
jest.mock('expo-constants', () => ({ expoConfig: { version: '0.1.0' } }));
const mockPush = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), push: mockPush, canGoBack: () => true }),
  useFocusEffect: jest.fn(),
}));
const mockBrowser = jest.fn();
jest.mock('expo-web-browser', () => ({
  openBrowserAsync: (...args: unknown[]) => mockBrowser(...args),
}));
const mockConsent = jest.fn();
const mockNotices = jest.fn();
jest.mock('../account-api', () => ({
  ...jest.requireActual('../account-api'),
  latestConsent: (...args: unknown[]) => mockConsent(...args),
  loadNotices: (...args: unknown[]) => mockNotices(...args),
}));
const mockStatus = jest.fn();
const mockSetConsent = jest.fn();
jest.mock('@/data/food-ai', () => {
  const actual = jest.requireActual('@/data/food-ai');
  const client = {
    status: () => mockStatus(),
    consent: (decision: string) => mockSetConsent(decision),
  };
  return { ...actual, nativeFoodAi: () => client };
});
let mockMember = memberFixture();
jest.mock('@/data/MemberProvider', () => ({ useMember: () => mockMember }));

beforeEach(() => {
  mockMember = memberFixture();
  [mockPush, mockConsent, mockNotices, mockStatus, mockSetConsent].forEach((m) => m.mockReset());
});
const flush = () => act(async () => {});

const decided = (decision: string) => ({
  id: uuid(1),
  purpose: 'ai_processing',
  version: 'ai-food-2026-12-23',
  decision,
  source: 'settings',
  recordedAt: '2026-12-01T05:00:00.000Z',
});
const status = (entitled: boolean, consented: boolean) => ({
  entitled,
  consented,
  openJobs: 0,
  maxOpenJobs: 2,
});
async function open(entitled: boolean, consented: boolean, decision: string | null = null) {
  mockStatus.mockResolvedValue(status(entitled, consented));
  mockConsent.mockResolvedValue(decision === null ? null : decided(decision));
  await renderKit(<AiPermissionScreen />);
  await flush();
}
const press = async (name: string) => {
  fireEvent.press(screen.getByRole('button', { name }));
  await flush();
};
const ALLOW = 'Allow AI suggestions';
const WITHDRAW = 'Turn off AI suggestions';

describe('AiPermissionScreen (K-08)', () => {
  it('describes the shipped food AI: describe or photograph, check, confirm, and where it goes', async () => {
    await open(true, false);
    expect(screen.getByText('Describe or photograph a meal')).toBeOnTheScreen();
    expect(screen.getByText('Check and correct every item')).toBeOnTheScreen();
    expect(screen.getByText('Nothing counts until you confirm')).toBeOnTheScreen();
    expect(screen.getByText(/sent to an AI service/)).toBeOnTheScreen();
    expect(screen.getByText(/Photos are deleted within 30 days/)).toBeOnTheScreen();
    expect(screen.getByText(/Nothing the AI suggests is added until you say so/)).toBeOnTheScreen();
    expect(screen.queryByText(/isn’t available in this version|Not in this version/)).toBeNull();
  });

  it('with no decision recorded it is off and can be allowed from here', async () => {
    await open(true, false);
    expect(mockConsent).toHaveBeenCalledWith('ai_processing');
    expect(screen.getByText('Off')).toBeOnTheScreen();
    expect(screen.getByText('You haven’t turned it on.')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: WITHDRAW })).toBeNull();
    mockSetConsent.mockResolvedValueOnce(status(true, true));
    mockConsent.mockResolvedValue(decided('accepted'));
    await press(ALLOW);
    expect(mockSetConsent).toHaveBeenCalledWith('accepted');
    expect(screen.getByText('On')).toBeOnTheScreen();
  });

  it.each(['withdrawn', 'declined'])(
    'a recorded %s decision reads Off, with its date',
    async (decision) => {
      await open(true, false, decision);
      expect(screen.getByText('Off')).toBeOnTheScreen();
      expect(screen.getByText(/^Since /)).toBeOnTheScreen();
    },
  );

  it('a date that cannot be read hides nothing and never says it was not turned on', async () => {
    mockStatus.mockResolvedValue(status(true, true));
    mockConsent.mockRejectedValue(new SettingsFailure('offline'));
    await renderKit(<AiPermissionScreen />);
    await flush();
    expect(screen.getByText('On')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: WITHDRAW })).toBeOnTheScreen();
    expect(screen.queryByText('You haven’t turned it on.')).toBeNull();
    expect(screen.queryByText(/^Since /)).toBeNull();
  });

  it('asks the server again after a change whose reply was lost', async () => {
    await open(true, true, 'accepted');
    // The server recorded the withdrawal; only the reply never arrived.
    mockSetConsent.mockRejectedValueOnce(new FoodAiError('offline'));
    mockStatus.mockResolvedValue(status(true, false));
    mockConsent.mockResolvedValue(decided('withdrawn'));
    await press(WITHDRAW);
    await press('Turn it off');
    expect(screen.getByText('Off')).toBeOnTheScreen();
  });

  it('withdraws only after the member confirms, saying what happens to work in progress', async () => {
    await open(true, true, 'accepted');
    expect(screen.getByText('On')).toBeOnTheScreen();
    expect(screen.getByText(/^Since /)).toBeOnTheScreen();
    await press(WITHDRAW);
    expect(screen.getByText(/Meals already added stay in your diary/)).toBeOnTheScreen();
    expect(screen.getByText(/waiting to be analysed are stopped/)).toBeOnTheScreen();
    expect(mockSetConsent).not.toHaveBeenCalled();
    await press('Keep it on');
    expect(mockSetConsent).not.toHaveBeenCalled();
    await press(WITHDRAW);
    mockSetConsent.mockResolvedValueOnce(status(true, false));
    mockConsent.mockResolvedValue(decided('withdrawn'));
    await press('Turn it off');
    expect(mockSetConsent).toHaveBeenCalledTimes(1);
    expect(mockSetConsent).toHaveBeenCalledWith('withdrawn');
    expect(screen.getByText('Off')).toBeOnTheScreen();
  });

  it('stays on, and says so, when the withdrawal did not reach the server', async () => {
    await open(true, true, 'accepted');
    mockSetConsent.mockRejectedValueOnce(new FoodAiError('offline'));
    await press(WITHDRAW);
    await press('Turn it off');
    expect(screen.getByText('On')).toBeOnTheScreen();
    expect(screen.getByRole('alert')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: WITHDRAW })).toBeOnTheScreen();
  });

  it('a permission given earlier can be withdrawn even when the account no longer has food AI', async () => {
    await open(false, true, 'accepted');
    expect(screen.getByRole('button', { name: WITHDRAW })).toBeOnTheScreen();
    expect(screen.getByText('This is part of FitLog Pro')).toBeOnTheScreen();
  });

  it('an account without food AI is told so and is not asked for permission', async () => {
    await open(false, false);
    expect(screen.getByText('This is part of FitLog Pro')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: ALLOW })).toBeNull();
    expect(screen.queryByRole('button', { name: WITHDRAW })).toBeNull();
  });

  it('opens the AI history', async () => {
    await open(true, true, 'accepted');
    await press('AI history');
    expect(mockPush).toHaveBeenCalledWith('/food-ai-history');
  });

  it('a failed read shows the error with a support reference, and no switch in either direction', async () => {
    mockStatus.mockRejectedValue(new FoodAiError('failed'));
    mockConsent.mockResolvedValue(null);
    await renderKit(<AiPermissionScreen />);
    await flush();
    expect(screen.getByText(/Support reference/)).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: ALLOW })).toBeNull();
    expect(screen.queryByRole('button', { name: WITHDRAW })).toBeNull();
  });
});

describe('AboutScreen (K-10)', () => {
  it('shows the version, the accepted and current notice versions, and opens the licences', async () => {
    mockNotices.mockResolvedValueOnce({
      current: { terms: 'development-2026-10-17', privacy: 'development-2026-10-17' },
      accepted: { terms: 'development-2026-10-17', privacy: 'development-2026-10-17' },
    });
    await renderKit(<AboutScreen />);
    await flush();
    expect(screen.getByText('FitLog')).toBeOnTheScreen();
    expect(screen.getByText('Version 0.1.0')).toBeOnTheScreen();
    expect(screen.getAllByText('You accepted version development-2026-10-17')).toHaveLength(2);
    expect(screen.getAllByText('Latest version development-2026-10-17')).toHaveLength(2);
    fireEvent.press(screen.getByRole('button', { name: /^Open-source licences/ }));
    expect(mockPush).toHaveBeenCalledWith('/licences');
  });

  it('points to the problem report where the build has one', async () => {
    mockNotices.mockResolvedValueOnce({
      current: { terms: 'a', privacy: 'b' },
      accepted: { terms: 'a', privacy: 'b' },
    });
    const report = jest.fn();
    await renderKit(
      <ReportContext.Provider value={report}>
        <AboutScreen />
      </ReportContext.Provider>,
    );
    await flush();
    fireEvent.press(screen.getByRole('button', { name: 'Report a problem' }));
    expect(report).toHaveBeenCalledWith();
  });

  it('invents no support contact where nothing can be sent', async () => {
    mockNotices.mockResolvedValueOnce({
      current: { terms: 'a', privacy: 'b' },
      accepted: { terms: 'a', privacy: 'b' },
    });
    await renderKit(<AboutScreen />);
    await flush();
    expect(
      screen.getByText('This version of the app has no way to contact us yet.'),
    ).toBeOnTheScreen();
    expect(screen.queryByText(/@|whatsapp|\+91/i)).toBeNull();
  });

  it('a failed notice read keeps version and licences usable', async () => {
    mockNotices.mockRejectedValueOnce(new SettingsFailure('offline'));
    await renderKit(<AboutScreen />);
    await flush();
    expect(screen.getByText('Version 0.1.0')).toBeOnTheScreen();
    expect(screen.getByText(/Support reference/)).toBeOnTheScreen();
    fireEvent.press(screen.getByRole('button', { name: /^Open-source licences/ }));
    expect(mockPush).toHaveBeenCalledWith('/licences');
  });

  it('opens the privacy policy, also when the notice versions cannot be read', async () => {
    mockBrowser.mockResolvedValue({ type: 'opened' });
    mockNotices.mockRejectedValueOnce(new SettingsFailure('offline'));
    await renderKit(<AboutScreen />);
    await flush();
    fireEvent.press(screen.getByRole('link', { name: 'Read the privacy policy' }));
    expect(mockBrowser).toHaveBeenCalledWith(PRIVACY_POLICY_URL);
  });
});
