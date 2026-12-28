/** K-02 account and security: identity, password change, and the signed-in devices with sign-out. */
import { act, fireEvent, screen, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import type { MemberSession } from '@fitlog/domain';
import { renderKit } from '@/ui/__tests__/kit-harness';
import { SettingsFailure } from '../account-api';
import { AccountSecurityScreen } from '../AccountSecurityScreen';
import { deviceName } from '../DeviceRow';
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
const mockSendCode = jest.fn();
const mockVerifyCode = jest.fn();
jest.mock('../account-api', () => ({
  ...jest.requireActual('../account-api'),
  currentIdentity: (...args: unknown[]) => mockIdentity(...args),
  listSessions: (...args: unknown[]) => mockSessions(...args),
  revokeSession: (...args: unknown[]) => mockRevoke(...args),
  signOutOtherDevices: (...args: unknown[]) => mockOthers(...args),
  changePassword: (...args: unknown[]) => mockPassword(...args),
  reauthenticate: (...args: unknown[]) => mockReauth(...args),
  sendOwnCode: (...args: unknown[]) => mockSendCode(...args),
  verifyOwnCode: (...args: unknown[]) => mockVerifyCode(...args),
}));
const mockLink = jest.fn();
const mockOffered: { google: boolean } = { google: true };
jest.mock('@/features/auth/provider-sign-in', () => ({
  providerConfiguration: () => (mockOffered.google ? { google: {} } : null),
  linkWithProvider: (...args: unknown[]) => mockLink(...args),
}));
let mockMember = memberFixture();
jest.mock('@/data/MemberProvider', () => ({ useMember: () => mockMember }));

const identity = {
  email: 'asha@example.test',
  emailVerified: true,
  hasPassword: true,
  provider: 'email',
  providers: ['email'],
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
  [
    mockIdentity,
    mockSessions,
    mockRevoke,
    mockOthers,
    mockPassword,
    mockReauth,
    mockLink,
    mockSendCode,
    mockVerifyCode,
  ].forEach((m) => m.mockReset());
  mockSendCode.mockResolvedValue(undefined);
  mockVerifyCode.mockResolvedValue(undefined);
  mockOffered.google = true;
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
  it('shows the email with its verification and no phone number row, and this phone first', async () => {
    mockSessions.mockResolvedValueOnce([
      session(1, { userAgent: 'Mozilla/5.0 Chrome' }),
      session(2, { current: true }),
    ]);
    await renderKit(<AccountSecurityScreen />);
    await flush();
    expect(screen.getByText('asha@example.test')).toBeOnTheScreen();
    expect(screen.getByText('Verified')).toBeOnTheScreen();
    expect(screen.queryByText('Phone')).toBeNull();
    expect(screen.queryByText('Not added')).toBeNull();
    const devices = screen.getAllByTestId(/^device-/);
    expect(devices[0]!.props.testID).toBe(`device-${uuid(2)}`);
    expect(screen.getByText('FitLog app · this phone')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: /^Sign out FitLog app/ })).toBeNull();
    // Signing out sits in the row of the device it is about.
    const row = devices[1]!;
    expect(StyleSheet.flatten(row.props.style).flexDirection).toBe('row');
    expect(within(row).getByText('Web browser')).toBeOnTheScreen();
    const signOut = within(row).getByRole('button', { name: /^Sign out Web browser, signed in/ });
    expect(StyleSheet.flatten(signOut.props.style).minHeight).toBeGreaterThanOrEqual(48);
  });

  it.each([
    ['Mozilla/5.0 Chrome', 'Web browser · this device'],
    [null, 'Unknown device · this device'],
  ])('does not call a browser or an unknown device a phone (%s)', async (userAgent, name) => {
    mockSessions.mockResolvedValueOnce([session(2, { current: true, userAgent })]);
    await renderKit(<AccountSecurityScreen />);
    await flush();
    expect(screen.getByText(name)).toBeOnTheScreen();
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

describe('linking Google from Security settings (MB-1.google)', () => {
  beforeEach(() => mockSessions.mockResolvedValue([session(2, { current: true })]));

  it('offers to link Google to an account that has not linked it, and links it', async () => {
    mockLink.mockResolvedValue({ status: 'linked' });
    await renderKit(<AccountSecurityScreen />);
    await flush();
    await press('Link Google');
    expect(mockLink).toHaveBeenCalledWith('google');
    expect(screen.getByText('Google is linked. You can sign in with it.')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Link Google' })).toBeNull();
  });

  it('shows no link button, and says Google is linked, when Google is already linked', async () => {
    mockIdentity.mockResolvedValue({ ...identity, providers: ['email', 'google'] });
    await renderKit(<AccountSecurityScreen />);
    await flush();
    expect(screen.queryByRole('button', { name: 'Link Google' })).toBeNull();
    expect(screen.getByText('Google is linked. You can sign in with it.')).toBeOnTheScreen();
  });

  it('draws nothing about Google when the build has no Google source', async () => {
    mockOffered.google = false;
    await renderKit(<AccountSecurityScreen />);
    await flush();
    expect(screen.queryByRole('button', { name: 'Link Google' })).toBeNull();
    expect(screen.queryByText('Google is linked. You can sign in with it.')).toBeNull();
  });

  it('a cancelled picker leaves the account as it was and says nothing', async () => {
    mockLink.mockResolvedValue({ status: 'cancelled' });
    await renderKit(<AccountSecurityScreen />);
    await flush();
    await press('Link Google');
    expect(screen.getByRole('button', { name: 'Link Google' })).toBeOnTheScreen();
    expect(screen.queryByRole('alert')).toBeNull();
    expectNoSupportReference();
    expect(screen.queryByText(/is linked/)).toBeNull();
  });

  it('says so when that Google account belongs to another FitLog account', async () => {
    mockLink.mockResolvedValue({ status: 'already_linked', reason: 'identity_already_exists' });
    await renderKit(<AccountSecurityScreen />);
    await flush();
    await press('Link Google');
    expect(
      screen.getByText('That Google account is already linked to another FitLog account.'),
    ).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Link Google' })).toBeOnTheScreen();
  });

  it('a failure, or a phone with no Google account, gets fixed words and no raw error', async () => {
    mockLink.mockResolvedValueOnce({ status: 'failed', reason: 'unexpected_failure' });
    await renderKit(<AccountSecurityScreen />);
    await flush();
    await press('Link Google');
    expectSupportReference();
    expect(screen.queryByText(/unexpected_failure/)).toBeNull();
    mockLink.mockRejectedValueOnce(Object.assign(new Error('raw'), { code: 'ERR_NO_ACCOUNT' }));
    await press('Link Google');
    expect(screen.getByText(/No Google account was found on this phone/)).toBeOnTheScreen();
    expect(screen.queryByText('raw')).toBeNull();
    mockLink.mockRejectedValueOnce(
      Object.assign(new Error('raw play text'), { code: 'ERR_PLAY_SERVICES' }),
    );
    await press('Link Google');
    expect(screen.getByText(/That didn’t work/)).toBeOnTheScreen();
    expect(screen.queryByText(/raw play text|ERR_PLAY_SERVICES/)).toBeNull();
  });
});

describe('AccountSecurityScreen: confirming with an emailed code', () => {
  const missing = { ...identity, hasPassword: false, passwordMissing: true };
  const NEW = 'a much longer passphrase';
  const confirm = async () => {
    await press('Email me a code');
    fireEvent.changeText(screen.getByLabelText('Code'), '12345678');
    await press('Verify');
  };
  beforeEach(() => {
    mockSessions.mockResolvedValue([session(2, { current: true })]);
    mockPassword.mockResolvedValue(undefined);
  });

  it('an account with no stored password says so, and sets one only after the code', async () => {
    mockIdentity.mockResolvedValue(missing);
    await renderKit(<AccountSecurityScreen />);
    await flush();
    expect(screen.getByText(/it was not kept/)).toBeOnTheScreen();
    expect(screen.queryByLabelText('Current password')).toBeNull();
    expect(screen.queryByLabelText('New password')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Change password' })).toBeNull();
    await confirm();
    expect(mockSendCode).toHaveBeenCalledWith('asha@example.test');
    fireEvent.changeText(screen.getByLabelText('New password'), NEW);
    await press('Change password');
    expect(mockPassword).toHaveBeenCalledWith(NEW);
    expect(mockReauth).not.toHaveBeenCalled();
    expect(screen.getByText('Password changed.')).toBeOnTheScreen();
  });

  it('a member who forgot the current password may confirm by code instead', async () => {
    await renderKit(<AccountSecurityScreen />);
    await flush();
    fireEvent.changeText(screen.getByLabelText('New password'), NEW);
    await press('Change password');
    expect(screen.getByText('Enter your current password.')).toBeOnTheScreen();
    expect(mockPassword).not.toHaveBeenCalled();
    await confirm();
    expect(screen.queryByLabelText('Current password')).toBeNull();
    await press('Change password');
    expect(mockPassword).toHaveBeenCalledWith(NEW);
    expect(mockReauth).not.toHaveBeenCalled();
  });

  it('a wrong code unlocks nothing', async () => {
    mockIdentity.mockResolvedValue(missing);
    mockVerifyCode.mockRejectedValueOnce(new SettingsFailure('invalid'));
    await renderKit(<AccountSecurityScreen />);
    await flush();
    await confirm();
    expect(screen.getByText(/That code is wrong or has expired/)).toBeOnTheScreen();
    expect(screen.queryByLabelText('New password')).toBeNull();
    expect(mockPassword).not.toHaveBeenCalled();
  });

  it('one confirmation changes the password once; the next change asks again', async () => {
    mockIdentity.mockResolvedValue(missing);
    await renderKit(<AccountSecurityScreen />);
    await flush();
    await confirm();
    fireEvent.changeText(screen.getByLabelText('New password'), NEW);
    await press('Change password');
    expect(screen.getByText('Password changed.')).toBeOnTheScreen();
    expect(screen.queryByText(/it was not kept/)).toBeNull();
    fireEvent.changeText(screen.getByLabelText('New password'), `${NEW} again`);
    await press('Change password');
    expect(screen.getByText('Enter your current password.')).toBeOnTheScreen();
    expect(mockPassword).toHaveBeenCalledTimes(1);
  });

  it('a confirmation older than ten minutes unlocks nothing', async () => {
    mockIdentity.mockResolvedValue(missing);
    const now = jest.spyOn(Date, 'now').mockReturnValue(1_000_000);
    await renderKit(<AccountSecurityScreen />);
    await flush();
    await confirm();
    now.mockReturnValue(1_000_000 + 10 * 60_000);
    fireEvent.changeText(screen.getByLabelText('New password'), NEW);
    await press('Change password');
    expect(mockPassword).not.toHaveBeenCalled();
    expect(screen.getByText(/Confirm again with a new code/)).toBeOnTheScreen();
    expect(screen.queryByLabelText('New password')).toBeNull();
    expect(screen.getByRole('button', { name: 'Email me a code' })).toBeOnTheScreen();
    now.mockRestore();
  });
});
