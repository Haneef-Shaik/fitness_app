/** K-02 account and security: identity, password change, and the signed-in devices with sign-out. */
import { act, fireEvent, screen } from '@testing-library/react-native';
import type { MemberSession } from '@fitlog/domain';
import { renderKit } from '@/ui/__tests__/kit-harness';
import { SettingsFailure } from '../account-api';
import { AccountSecurityScreen, deviceName } from '../AccountSecurityScreen';
import {
  expectNoSupportReference,
  expectSupportReference,
  memberFixture,
  uuid,
} from './settings-fixtures';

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
jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), push: jest.fn(), canGoBack: () => true }),
}));
const mockIdentity = jest.fn();
const mockSessions = jest.fn();
const mockRevoke = jest.fn();
const mockOthers = jest.fn();
const mockPassword = jest.fn();
const mockReauth = jest.fn();
jest.mock('../account-api', () => ({
  ...jest.requireActual('../account-api'),
  currentIdentity: (...args: unknown[]) => mockIdentity(...args),
  listSessions: (...args: unknown[]) => mockSessions(...args),
  revokeSession: (...args: unknown[]) => mockRevoke(...args),
  signOutOtherDevices: (...args: unknown[]) => mockOthers(...args),
  changePassword: (...args: unknown[]) => mockPassword(...args),
  reauthenticate: (...args: unknown[]) => mockReauth(...args),
}));
let mockMember = memberFixture();
jest.mock('@/data/MemberProvider', () => ({ useMember: () => mockMember }));

const identity = {
  email: 'asha@example.test',
  emailVerified: true,
  phone: null,
  phoneVerified: false,
  hasPassword: true,
  provider: 'email',
};
const session = (n: number, over: Partial<MemberSession> = {}): MemberSession => ({
  id: uuid(n),
  createdAt: '2026-12-10T04:30:00.000Z',
  refreshedAt: null,
  userAgent: 'okhttp/4.12.0',
  current: false,
  ...over,
});

beforeEach(() => {
  mockMember = memberFixture();
  [mockIdentity, mockSessions, mockRevoke, mockOthers, mockPassword, mockReauth].forEach((m) =>
    m.mockReset(),
  );
  mockIdentity.mockResolvedValue(identity);
});

const flush = () => act(async () => {});
const press = (name: string | RegExp) =>
  act(async () => fireEvent.press(screen.getByRole('button', { name })));

describe('deviceName', () => {
  it.each([
    ['okhttp/4.12.0', 'FitLog app'],
    ['Expo/2.0 CFNetwork/1490 Darwin/23.0.0', 'FitLog app'],
    ['Mozilla/5.0 (Windows NT 10.0) Chrome/131', 'Web browser'],
    [null, 'Unknown device'],
    ['curl/8', 'Unknown device'],
  ])('%s reads as %s', (agent, name) => {
    expect(deviceName(agent)).toBe(name);
  });
});

describe('AccountSecurityScreen (K-02)', () => {
  it('shows the email and phone with their verification, and this phone first', async () => {
    mockSessions.mockResolvedValueOnce([
      session(1, { userAgent: 'Mozilla/5.0 Chrome' }),
      session(2, { current: true }),
    ]);
    await renderKit(<AccountSecurityScreen />);
    await flush();
    expect(screen.getByText('asha@example.test')).toBeOnTheScreen();
    expect(screen.getByText('Verified')).toBeOnTheScreen();
    expect(screen.getByText('Not added')).toBeOnTheScreen();
    const devices = screen.getAllByTestId(/^device-/);
    expect(devices[0]!.props.testID).toBe(`device-${uuid(2)}`);
    expect(screen.getByText('FitLog app · this phone')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: /^Sign out FitLog app/ })).toBeNull();
    expect(screen.getByRole('button', { name: /^Sign out Web browser/ })).toBeOnTheScreen();
  });

  it('signs one other device out and removes it from the list', async () => {
    mockSessions.mockResolvedValueOnce([
      session(2, { current: true }),
      session(1, { userAgent: 'Mozilla/5.0' }),
    ]);
    mockRevoke.mockResolvedValueOnce(undefined);
    await renderKit(<AccountSecurityScreen />);
    await flush();
    await press(/^Sign out Web browser/);
    expect(mockRevoke).toHaveBeenCalledWith(uuid(1));
    expect(screen.queryByTestId(`device-${uuid(1)}`)).toBeNull();
    expect(screen.getByText('That device is signed out.')).toBeOnTheScreen();
  });

  it('signs every other device out and keeps this one', async () => {
    mockSessions.mockResolvedValueOnce([session(2, { current: true }), session(1), session(3)]);
    mockOthers.mockResolvedValueOnce(undefined);
    await renderKit(<AccountSecurityScreen />);
    await flush();
    await press('Sign out of other devices');
    expect(mockOthers).toHaveBeenCalledTimes(1);
    expect(screen.getAllByTestId(/^device-/)).toHaveLength(1);
    expect(screen.getByText('Your other devices are signed out.')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Sign out of other devices' })).toBeNull();
  });

  it('a failed sign-out keeps the device listed and says what to do', async () => {
    mockSessions.mockResolvedValueOnce([session(2, { current: true }), session(1)]);
    mockRevoke.mockRejectedValueOnce(new SettingsFailure('offline'));
    await renderKit(<AccountSecurityScreen />);
    await flush();
    await press(/^Sign out FitLog app, signed in/);
    expect(screen.getByTestId(`device-${uuid(1)}`)).toBeOnTheScreen();
    expect(screen.getByText(/That didn’t work/)).toBeOnTheScreen();
    expectSupportReference();
  });

  it('a failed sign-out of every other device names a support reference, never the error', async () => {
    mockSessions.mockResolvedValueOnce([session(2, { current: true }), session(1)]);
    mockOthers.mockRejectedValueOnce(new SettingsFailure('unknown', new Error('jwt secret abc')));
    await renderKit(<AccountSecurityScreen />);
    await flush();
    await press('Sign out of other devices');
    expect(screen.getByText(/That didn’t work/)).toBeOnTheScreen();
    expectSupportReference(/jwt secret/);
  });

  it('a password change the server refuses names a support reference, never the error', async () => {
    mockSessions.mockResolvedValueOnce([session(2, { current: true })]);
    mockReauth.mockResolvedValueOnce(undefined);
    mockPassword.mockRejectedValueOnce(
      new SettingsFailure('unknown', new Error('stack at db.ts:12')),
    );
    await renderKit(<AccountSecurityScreen />);
    await flush();
    fireEvent.changeText(screen.getByLabelText('Current password'), 'the old passphrase');
    fireEvent.changeText(screen.getByLabelText('New password'), 'a much longer passphrase');
    await press('Change password');
    expect(screen.getByText(/That didn’t work/)).toBeOnTheScreen();
    expectSupportReference(/db\.ts/);
  });

  it('changes the password after the length check and the current password; a short one is refused before sending', async () => {
    mockSessions.mockResolvedValueOnce([session(2, { current: true })]);
    mockReauth.mockResolvedValueOnce(undefined);
    mockPassword.mockResolvedValueOnce(undefined);
    await renderKit(<AccountSecurityScreen />);
    await flush();
    fireEvent.changeText(screen.getByLabelText('Current password'), 'the old passphrase');
    fireEvent.changeText(screen.getByLabelText('New password'), 'short');
    await press('Change password');
    expect(mockReauth).not.toHaveBeenCalled();
    expect(mockPassword).not.toHaveBeenCalled();
    expect(screen.getByText('Use at least 12 characters.')).toBeOnTheScreen();
    fireEvent.changeText(screen.getByLabelText('New password'), 'a much longer passphrase');
    await press('Change password');
    expect(mockReauth).toHaveBeenCalledWith('asha@example.test', 'the old passphrase');
    expect(mockPassword).toHaveBeenCalledWith('a much longer passphrase');
    expect(mockReauth.mock.invocationCallOrder[0]).toBeLessThan(
      mockPassword.mock.invocationCallOrder[0]!,
    );
    expect(screen.getByText('Password changed.')).toBeOnTheScreen();
    expectNoSupportReference();
    expect(screen.getByLabelText('New password').props.value).toBe('');
    expect(screen.getByLabelText('Current password').props.value).toBe('');
  });

  it('refuses a password change without the current password, so a borrowed session cannot set one', async () => {
    mockSessions.mockResolvedValueOnce([session(2, { current: true })]);
    await renderKit(<AccountSecurityScreen />);
    await flush();
    fireEvent.changeText(screen.getByLabelText('New password'), 'a much longer passphrase');
    await press('Change password');
    expect(mockReauth).not.toHaveBeenCalled();
    expect(mockPassword).not.toHaveBeenCalled();
    expect(screen.getByText('Enter your current password.')).toBeOnTheScreen();
    // A check made before anything is sent is not a failure: it has no reference to quote.
    expectNoSupportReference();
  });

  it('a wrong current password changes nothing', async () => {
    mockSessions.mockResolvedValueOnce([session(2, { current: true })]);
    mockReauth.mockRejectedValueOnce(new SettingsFailure('invalid'));
    await renderKit(<AccountSecurityScreen />);
    await flush();
    fireEvent.changeText(screen.getByLabelText('Current password'), 'a wrong guess here');
    fireEvent.changeText(screen.getByLabelText('New password'), 'a much longer passphrase');
    await press('Change password');
    expect(mockPassword).not.toHaveBeenCalled();
    expect(screen.getByText('That password doesn’t match. Try again.')).toBeOnTheScreen();
    expectSupportReference();
  });

  it('a device already signed out elsewhere is removed from the list', async () => {
    mockSessions.mockResolvedValueOnce([session(2, { current: true }), session(1)]);
    mockRevoke.mockRejectedValueOnce(new SettingsFailure('notFound'));
    await renderKit(<AccountSecurityScreen />);
    await flush();
    await press(/^Sign out FitLog app, signed in/);
    expect(screen.queryByTestId(`device-${uuid(1)}`)).toBeNull();
    expect(screen.getByText('That device is signed out.')).toBeOnTheScreen();
  });

  it('an account without a password says how it signs in instead', async () => {
    mockIdentity.mockResolvedValue({ ...identity, hasPassword: false, provider: 'google' });
    mockSessions.mockResolvedValueOnce([session(2, { current: true })]);
    await renderKit(<AccountSecurityScreen />);
    await flush();
    expect(
      screen.getByText('This account signs in with Google. It has no password.'),
    ).toBeOnTheScreen();
    expect(screen.queryByLabelText('New password')).toBeNull();
  });

  it('a failed load shows the error with a support reference', async () => {
    mockSessions.mockRejectedValueOnce(new SettingsFailure('offline'));
    await renderKit(<AccountSecurityScreen />);
    await flush();
    expect(screen.getByText(/Support reference/)).toBeOnTheScreen();
  });
});
