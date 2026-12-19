/** K-08 food AI permission (read from the consent record, off by default) and K-10 about. */
import { act, fireEvent, screen } from '@testing-library/react-native';
import { renderKit } from '@/ui/__tests__/kit-harness';
import { SettingsFailure } from '../account-api';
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
}));
const mockConsent = jest.fn();
const mockNotices = jest.fn();
jest.mock('../account-api', () => ({
  ...jest.requireActual('../account-api'),
  latestConsent: (...args: unknown[]) => mockConsent(...args),
  loadNotices: (...args: unknown[]) => mockNotices(...args),
}));
let mockMember = memberFixture();
jest.mock('@/data/MemberProvider', () => ({ useMember: () => mockMember }));

beforeEach(() => {
  mockMember = memberFixture();
  [mockPush, mockConsent, mockNotices].forEach((m) => m.mockReset());
});
const flush = () => act(async () => {});

describe('AiPermissionScreen (K-08)', () => {
  it('with no decision recorded, food AI is off, and manual entry needs no AI', async () => {
    mockConsent.mockResolvedValueOnce(null);
    await renderKit(<AiPermissionScreen />);
    await flush();
    expect(mockConsent).toHaveBeenCalledWith('ai_processing');
    expect(screen.getByText('Off')).toBeOnTheScreen();
    expect(screen.getByText('You haven’t turned it on.')).toBeOnTheScreen();
    expect(screen.getByText(/Manual food entry never needs AI permission/)).toBeOnTheScreen();
    expect(screen.getByText('Not in this version yet')).toBeOnTheScreen();
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.queryByText(/\d+ \/ \d+/)).toBeNull();
  });

  it.each([
    ['accepted', 'On'],
    ['withdrawn', 'Off'],
    ['declined', 'Off'],
  ])('a recorded %s decision reads %s, with its date', async (decision, label) => {
    mockConsent.mockResolvedValueOnce({
      id: uuid(1),
      purpose: 'ai_processing',
      version: 'v1',
      decision,
      source: 'settings',
      recordedAt: '2026-12-01T05:00:00.000Z',
    });
    await renderKit(<AiPermissionScreen />);
    await flush();
    expect(screen.getByText(label)).toBeOnTheScreen();
    expect(screen.getByText(/^Since /)).toBeOnTheScreen();
  });

  it('a failed read shows the error with a support reference', async () => {
    mockConsent.mockRejectedValueOnce(new SettingsFailure('unknown'));
    await renderKit(<AiPermissionScreen />);
    await flush();
    expect(screen.getByText(/Support reference/)).toBeOnTheScreen();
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
    expect(screen.getAllByText('Current version development-2026-10-17')).toHaveLength(2);
    fireEvent.press(screen.getByRole('button', { name: /^Open-source licences/ }));
    expect(mockPush).toHaveBeenCalledWith('/licences');
  });

  it('invents no support contact: it says one is added before launch', async () => {
    mockNotices.mockResolvedValueOnce({
      current: { terms: 'a', privacy: 'b' },
      accepted: { terms: 'a', privacy: 'b' },
    });
    await renderKit(<AboutScreen />);
    await flush();
    expect(screen.getByText('Support contact details are added before launch.')).toBeOnTheScreen();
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
});
