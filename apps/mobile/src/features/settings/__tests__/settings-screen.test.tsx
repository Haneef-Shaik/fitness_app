/** K-01 settings hub: summaries from the profile, every row opens its screen, and sign-out never loses work. */
import { act, fireEvent, screen } from '@testing-library/react-native';
import { setCurrentLocale } from '@/lib/i18n';
import { renderKit } from '@/ui/__tests__/kit-harness';
import { SettingsScreen } from '../SettingsScreen';
import { expectSupportReference, memberFixture } from './settings-fixtures';

jest.mock('expo-crypto', () => ({ randomUUID: () => '00000000-0000-4000-8000-000000000042' }));
jest.mock('react-native-reanimated', () =>
  jest.requireActual('@/motion/__tests__/reanimated-fake'),
);
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: jest.fn(() => ({ width: 411, height: 914, scale: 2.625, fontScale: 1 })),
}));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: jest.requireActual('react-native').View,
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => {}),
}));
jest.mock('expo-constants', () => ({ expoConfig: { version: '0.1.0' } }));
const mockPush = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, back: jest.fn(), canGoBack: () => true }),
}));
const mockSignOut = jest.fn();
jest.mock('@/features/auth/session-actions', () => ({
  signOutAndForget: (...args: unknown[]) => mockSignOut(...args),
}));
const mockForget = jest.fn();
jest.mock('../account-device', () => ({
  cancelWorkoutReminders: () => mockForget('reminders'),
}));
jest.mock('../export-bundle', () => ({ clearExportFiles: () => mockForget('exports') }));
jest.mock('@/data/gym-linked-cache', () => ({ clearLinkedGyms: () => mockForget('links') }));
jest.mock('@/data/gym-outbox', () => ({ gymOperations: () => mockGymOps }));
let mockGymOps: { status: string }[] = [];
let mockMember = memberFixture();
jest.mock('@/data/MemberProvider', () => ({ useMember: () => mockMember }));

beforeEach(() => {
  mockMember = memberFixture();
  mockGymOps = [];
  mockPush.mockReset();
  mockSignOut.mockReset();
  mockForget.mockReset().mockResolvedValue(undefined);
  setCurrentLocale('en');
});

const row = (name: RegExp) => screen.getByRole('button', { name });

describe('SettingsScreen (K-01)', () => {
  it('shows the profile, its stats and each section with a summary', async () => {
    mockMember = memberFixture({
      sessions: [
        { status: 'completed', deletedAt: null },
        { status: 'completed', deletedAt: null },
        { status: 'completed', deletedAt: '2026-12-01T00:00:00Z' },
        { status: 'discarded', deletedAt: null },
      ],
    });
    await renderKit(<SettingsScreen />);
    expect(screen.getByText('Asha Rao')).toBeOnTheScreen();
    expect(screen.getByText('AR', { includeHiddenElements: true })).toBeOnTheScreen();
    expect(screen.getByText('2')).toBeOnTheScreen();
    expect(screen.getByText('workouts logged')).toBeOnTheScreen();
    expect(screen.getByText('3')).toBeOnTheScreen();
    expect(row(/Units and language, Metric · English · Asia\/Kolkata/)).toBeOnTheScreen();
    expect(row(/About, Version 0\.1\.0/)).toBeOnTheScreen();
  });

  it('describes Account and security by what it holds: sign-in details shown, password changed, devices signed out', async () => {
    await renderKit(<SettingsScreen />);
    expect(
      row(/^Account and security, Sign-in details, password, signed-in devices$/),
    ).toBeOnTheScreen();
  });

  it('summarises imperial and mixed units, and Hindi by its own name', async () => {
    mockMember = memberFixture({ profile: { weightUnit: 'lb', lengthUnit: 'in' } });
    const view = await renderKit(<SettingsScreen />);
    expect(row(/Imperial/)).toBeOnTheScreen();
    view.unmount();
    mockMember = memberFixture({ profile: { weightUnit: 'lb', lengthUnit: 'cm', locale: 'hi' } });
    await renderKit(<SettingsScreen />);
    expect(screen.getByText(/Mixed units · हिन्दी/)).toBeOnTheScreen();
  });

  it('groups the screens under short headings', async () => {
    await renderKit(<SettingsScreen />);
    for (const name of ['Your profile', 'Training and food', 'App', 'Privacy and account', 'Help'])
      expect(screen.getByRole('header', { name })).toBeOnTheScreen();
    // Nothing offers a report in a build that cannot send one.
    expect(screen.queryByText('Report a problem')).toBeNull();
  });

  it.each([
    [/^Edit profile/, '/profile'],
    [/^Account and security/, '/account-security'],
    [/^Units and language/, '/units-language'],
    [/^Workout settings/, '/logging-preferences'],
    [/^Notifications/, '/notification-settings'],
    [/^FitLog Pro/, '/pro'],
    [/^AI food suggestions, /, '/ai-permission'],
    [/^Data and privacy/, '/data-privacy'],
    [/^Appearance/, '/appearance'],
    [/^Saved changes/, '/sync'],
    [/^Nutrition targets/, '/nutrition-targets'],
    [/^Your gyms/, '/gyms'],
    [/^About/, '/about'],
  ])('%s opens %s', async (name, route) => {
    await renderKit(<SettingsScreen />);
    fireEvent.press(row(name));
    expect(mockPush).toHaveBeenCalledWith(route);
  });

  it('refuses to sign out while work waits to sync, and does not call the server', async () => {
    mockMember = memberFixture({ operations: [{ status: 'pending' }] });
    await renderKit(<SettingsScreen />);
    await act(async () => fireEvent.press(row(/^Sign out$/)));
    expect(screen.getByText(/Open Saved changes first, then sign out/)).toBeOnTheScreen();
    expect(mockSignOut).not.toHaveBeenCalled();
  });

  it('refuses to sign out while a gym action is unconfirmed', async () => {
    mockGymOps = [{ status: 'queued' }];
    await renderKit(<SettingsScreen />);
    await act(async () => fireEvent.press(row(/^Sign out$/)));
    expect(mockSignOut).not.toHaveBeenCalled();
  });

  it('signs out and forgets this account when everything is synced', async () => {
    mockMember = memberFixture({ operations: [{ status: 'synced' }] });
    mockSignOut.mockResolvedValueOnce(undefined);
    await renderKit(<SettingsScreen />);
    await act(async () => fireEvent.press(row(/^Sign out$/)));
    expect(mockSignOut).toHaveBeenCalledWith(mockMember.profile.id);
    // Nothing of the account is left behind on the phone: no reminders for it, no export zip, no kept gym links (G19.app).
    expect(mockForget.mock.calls.map(([what]) => what).sort()).toEqual([
      'exports',
      'links',
      'reminders',
    ]);
  });

  it('a refused sign-out leaves the reminders and files alone', async () => {
    mockMember = memberFixture({ operations: [{ status: 'pending' }] });
    await renderKit(<SettingsScreen />);
    await act(async () => fireEvent.press(row(/^Sign out$/)));
    expect(mockForget).not.toHaveBeenCalled();
  });

  it('a failed sign-out shows fixed copy, never the server text', async () => {
    mockSignOut.mockRejectedValueOnce(new Error('AuthApiError: token xyz invalid'));
    await renderKit(<SettingsScreen />);
    await act(async () => fireEvent.press(row(/^Sign out$/)));
    expect(
      screen.getByText('Couldn’t sign out. Check your connection and try again.'),
    ).toBeOnTheScreen();
    expect(screen.queryByText(/xyz/)).toBeNull();
    expectSupportReference(/xyz/);
  });

  it('stays usable at 200% text: every section is still a named button', async () => {
    await renderKit(<SettingsScreen />, { fontScale: 2 });
    expect(screen.getAllByRole('button').length).toBeGreaterThanOrEqual(13);
    fireEvent.press(row(/^Data and privacy/));
    expect(mockPush).toHaveBeenCalledWith('/data-privacy');
  });
});
