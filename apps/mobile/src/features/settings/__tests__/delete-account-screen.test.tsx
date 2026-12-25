/**
 * K-07b delete account (PRD 22.3): reauthenticate, see the consequences, type the word, confirm; then sessions end,
 * this phone forgets the account and the member keeps the request ID. A sole gym owner cannot delete.
 */
import { removalMark, removedSince } from '@/data/copy-removals';
import { act, fireEvent, screen } from '@testing-library/react-native';
import type { DeletionPreview } from '@fitlog/domain';
import { formatDate } from '@/lib/i18n';
import { renderKit } from '@/ui/__tests__/kit-harness';
import { SettingsFailure } from '../account-api';
import { DeleteAccountScreen } from '../DeleteAccountScreen';
import { expectSupportReference, memberFixture, uuid } from './settings-fixtures';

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
let mockUuid = 0;
jest.mock('expo-crypto', () => ({ randomUUID: () => `op-${++mockUuid}` }));
const mockPush = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), push: mockPush, replace: jest.fn(), canGoBack: () => true }),
}));
const mockPreview = jest.fn();
const mockRequest = jest.fn();
const mockReauth = jest.fn();
const mockIdentity = jest.fn();
const mockSignOutLocal = jest.fn();
const mockSendCode = jest.fn();
const mockVerifyCode = jest.fn();
jest.mock('../account-api', () => ({
  ...jest.requireActual('../account-api'),
  deletionPreview: (...args: unknown[]) => mockPreview(...args),
  requestDeletion: (...args: unknown[]) => mockRequest(...args),
  reauthenticate: (...args: unknown[]) => mockReauth(...args),
  currentIdentity: (...args: unknown[]) => mockIdentity(...args),
  signOutThisDevice: (...args: unknown[]) => mockSignOutLocal(...args),
  sendOwnCode: (...args: unknown[]) => mockSendCode(...args),
  verifyOwnCode: (...args: unknown[]) => mockVerifyCode(...args),
}));
const mockForget = jest.fn();
jest.mock('../account-device', () => ({
  forgetAccountOnDevice: (...args: unknown[]) => mockForget(...args),
}));
jest.mock('@/data/gym-outbox', () => ({ gymOperations: () => [] }));
let mockMember = memberFixture();
jest.mock('@/data/MemberProvider', () => ({ useMember: () => mockMember }));

const identity = {
  email: 'asha@example.test',
  emailVerified: true,
  hasPassword: true,
  provider: 'email',
};
function preview(over: Partial<DeletionPreview> = {}): DeletionPreview {
  return {
    reauthenticationRequired: false,
    soleOwnerGyms: [],
    staffRoles: 0,
    linkedGymCards: 0,
    activeExports: 0,
    photos: 0,
    subscription: 'none',
    erasureDays: 30,
    consequences: [
      'sign_out_everywhere',
      'personal_data_erased',
      'gym_records_kept_by_gym',
      'store_subscription_not_cancelled',
      'export_first',
    ],
    ...over,
  };
}
const RECEIPT = {
  requestId: uuid(77),
  requestedAt: '2026-12-12T06:00:00.000Z',
  dueBy: '2027-01-11T06:00:00.000Z',
};

beforeEach(() => {
  mockMember = memberFixture();
  mockUuid = 0;
  [
    mockPush,
    mockPreview,
    mockRequest,
    mockReauth,
    mockIdentity,
    mockSignOutLocal,
    mockForget,
    mockSendCode,
    mockVerifyCode,
  ].forEach((m) => m.mockReset());
  mockSendCode.mockResolvedValue(undefined);
  mockVerifyCode.mockResolvedValue(undefined);
  mockIdentity.mockResolvedValue(identity);
  mockSignOutLocal.mockResolvedValue(undefined);
  mockForget.mockResolvedValue(undefined);
});

const flush = () => act(async () => {});
const deleteButton = () => screen.getByRole('button', { name: /^Delete account/ });
const typeWord = (word: string) =>
  fireEvent.changeText(screen.getByLabelText('Type DELETE to confirm'), word);
const press = (name: string | RegExp) =>
  act(async () => fireEvent.press(screen.getByRole('button', { name })));

describe('DeleteAccountScreen (K-07b)', () => {
  it.each([
    [{ reauthenticationRequired: true }, 'Delete account · confirm it’s you first'],
    [
      { soleOwnerGyms: [{ gymId: uuid(5), name: 'Northwind' }], reauthenticationRequired: true },
      'Delete account · transfer your gym first',
    ],
  ])(
    'the button names what is still missing, not a word already typed (%#)',
    async (over, label) => {
      mockPreview.mockResolvedValue(preview(over));
      await renderKit(<DeleteAccountScreen />);
      await flush();
      typeWord('DELETE');
      expect(screen.getByRole('button', { name: label })).toBeDisabled();
    },
  );

  it('shows the consequences from the preview, including this phone’s unsynced changes', async () => {
    mockMember = memberFixture({
      operations: [{ status: 'pending' }, { status: 'failed' }, { status: 'synced' }],
    });
    mockPreview.mockResolvedValueOnce(preview({ photos: 4, activeExports: 1, staffRoles: 1 }));
    await renderKit(<DeleteAccountScreen />);
    await flush();
    expect(screen.getByText(/erased within 30 days/)).toBeOnTheScreen();
    expect(screen.getByText(/Backups that still hold it expire within 90 days/)).toBeOnTheScreen();
    expect(
      screen.getByText(
        'Changes on this phone not saved to your account yet: 2. They will be lost.',
      ),
    ).toBeOnTheScreen();
    expect(screen.getByText('Photos to erase: 4.')).toBeOnTheScreen();
    expect(screen.getByText('A copy being prepared will be cancelled.')).toBeOnTheScreen();
    expect(screen.getByText('Gym staff roles you will lose: 1.')).toBeOnTheScreen();
    expect(screen.getByText(/Your gym keeps its own records/)).toBeOnTheScreen();
    expect(screen.getByText(/A store subscription is cancelled separately/)).toBeOnTheScreen();
  });

  it('stays disabled until the word is typed exactly, then requests once with its operation id', async () => {
    mockPreview.mockResolvedValueOnce(preview());
    mockRequest.mockResolvedValueOnce(RECEIPT);
    await renderKit(<DeleteAccountScreen />);
    await flush();
    expect(deleteButton()).toBeDisabled();
    typeWord('delete');
    expect(deleteButton()).toBeDisabled();
    await press(/^Delete account/);
    expect(mockRequest).not.toHaveBeenCalled();
    typeWord('DELETE');
    expect(deleteButton()).toBeEnabled();
    await press(/^Delete account/);
    expect(mockRequest).toHaveBeenCalledWith('op-1');
  });

  it('after the request: this phone forgets the account, the receipt shows the request ID, Close signs out here', async () => {
    const mark = removalMark();
    mockPreview.mockResolvedValueOnce(preview());
    mockRequest.mockResolvedValueOnce(RECEIPT);
    await renderKit(<DeleteAccountScreen />);
    await flush();
    typeWord('DELETE');
    await press(/^Delete account/);
    expect(mockMember.store.clear).toHaveBeenCalledTimes(1);
    expect(mockForget).toHaveBeenCalledWith(mockMember.profile.id);
    // Saves still on their way write nothing after the erasure (G19.cold).
    expect(removedSince(mark, mockMember.profile.id)).toBe(true);
    expect(screen.getByText('Deletion requested')).toBeOnTheScreen();
    expect(screen.getByText(`Request ID: ${uuid(77)}`)).toBeOnTheScreen();
    expect(screen.getByText(/erased by/)).toBeOnTheScreen();
    expect(mockSignOutLocal).not.toHaveBeenCalled();
    await press('Close');
    expect(mockSignOutLocal).toHaveBeenCalledTimes(1);
  });

  it('dates the erasure in the member’s own zone', async () => {
    mockPreview.mockResolvedValueOnce(preview());
    // 20:00 UTC on 10 Jan is already 11 Jan in Asia/Kolkata.
    mockRequest.mockResolvedValueOnce({ ...RECEIPT, dueBy: '2027-01-10T20:00:00.000Z' });
    await renderKit(<DeleteAccountScreen />);
    await flush();
    typeWord('DELETE');
    await press(/^Delete account/);
    expect(
      screen.getByText(
        `You’re signed out on every device. Your data will be erased by ${formatDate('2027-01-11', 'long')}.`,
      ),
    ).toBeOnTheScreen();
  });

  it('if this phone cannot forget everything, the receipt still shows and says so', async () => {
    mockPreview.mockResolvedValueOnce(preview());
    mockRequest.mockResolvedValueOnce(RECEIPT);
    mockForget.mockRejectedValueOnce(new Error('storage'));
    await renderKit(<DeleteAccountScreen />);
    await flush();
    typeWord('DELETE');
    await press(/^Delete account/);
    expect(screen.getByText(`Request ID: ${uuid(77)}`)).toBeOnTheScreen();
    expect(
      screen.getByText(
        'This phone couldn’t clear everything it kept for this account. Uninstall FitLog or clear its storage to remove the rest.',
      ),
    ).toBeOnTheScreen();
    expectSupportReference(/storage$/);
  });

  it('a receipt Close that cannot sign this phone out says so and can be tried again', async () => {
    mockPreview.mockResolvedValueOnce(preview());
    mockRequest.mockResolvedValueOnce(RECEIPT);
    mockSignOutLocal.mockRejectedValueOnce(new SettingsFailure('offline'));
    mockSignOutLocal.mockResolvedValueOnce(undefined);
    await renderKit(<DeleteAccountScreen />);
    await flush();
    typeWord('DELETE');
    await press(/^Delete account/);
    expect(screen.queryByText(/couldn’t clear everything/)).toBeNull();
    await press('Close');
    expect(
      screen.getByText('Couldn’t sign this phone out. Check your connection and try again.'),
    ).toBeOnTheScreen();
    expectSupportReference();
    await press('Close');
    expect(mockSignOutLocal).toHaveBeenCalledTimes(2);
    expect(screen.queryByText(/Couldn’t sign this phone out/)).toBeNull();
  });

  it('a sole-owner refusal at request time reloads the preview and blocks deletion; nothing is forgotten', async () => {
    mockPreview.mockResolvedValueOnce(preview());
    mockPreview.mockResolvedValueOnce(
      preview({ soleOwnerGyms: [{ gymId: uuid(5), name: 'Iron Temple' }] }),
    );
    mockRequest.mockRejectedValueOnce(new SettingsFailure('soleOwner'));
    await renderKit(<DeleteAccountScreen />);
    await flush();
    typeWord('DELETE');
    await press(/^Delete account/);
    await flush();
    expect(mockPreview).toHaveBeenCalledTimes(2);
    expect(screen.getByText('Transfer your gym first')).toBeOnTheScreen();
    expect(mockMember.store.clear).not.toHaveBeenCalled();
    expect(mockForget).not.toHaveBeenCalled();
  });

  it('near misses of the word do not enable deletion', async () => {
    mockPreview.mockResolvedValueOnce(preview());
    await renderKit(<DeleteAccountScreen />);
    await flush();
    for (const near of ['DELET', 'DELETE ', ' DELETE', 'DELETES']) {
      typeWord(near);
      expect(deleteButton()).toBeDisabled();
    }
  });

  it('a failed request keeps the typed word and retries with the same operation id', async () => {
    mockPreview.mockResolvedValueOnce(preview());
    mockRequest.mockRejectedValueOnce(new SettingsFailure('offline'));
    mockRequest.mockResolvedValueOnce(RECEIPT);
    await renderKit(<DeleteAccountScreen />);
    await flush();
    typeWord('DELETE');
    await press(/^Delete account/);
    expect(screen.getByText(/That didn’t work/)).toBeOnTheScreen();
    expectSupportReference();
    expect(mockMember.store.clear).not.toHaveBeenCalled();
    await press(/^Delete account/);
    expect(mockRequest.mock.calls.map(([id]) => id)).toEqual(['op-1', 'op-1']);
    expect(screen.getByText('Deletion requested')).toBeOnTheScreen();
  });

  it('a stale sign-in asks for the password first; a wrong password says so; a right one unlocks deletion', async () => {
    mockPreview.mockResolvedValueOnce(preview({ reauthenticationRequired: true }));
    mockPreview.mockResolvedValueOnce(preview());
    mockReauth.mockRejectedValueOnce(new SettingsFailure('invalid'));
    mockReauth.mockResolvedValueOnce(undefined);
    await renderKit(<DeleteAccountScreen />);
    await flush();
    expect(screen.getByText('Confirm it’s you')).toBeOnTheScreen();
    typeWord('DELETE');
    expect(deleteButton()).toBeDisabled();
    fireEvent.changeText(screen.getByLabelText('Password'), 'wrong password!');
    await press('Confirm');
    expect(mockReauth).toHaveBeenCalledWith('asha@example.test', 'wrong password!');
    expect(screen.getByText('That password doesn’t match. Try again.')).toBeOnTheScreen();
    expectSupportReference();
    fireEvent.changeText(screen.getByLabelText('Password'), 'right password 123');
    await press('Confirm');
    await flush();
    expect(screen.queryByText('Confirm it’s you')).toBeNull();
    expect(deleteButton()).toBeEnabled();
  });

  it('an account without a password is told how to sign in again and cannot delete yet', async () => {
    mockIdentity.mockResolvedValue({ ...identity, hasPassword: false, provider: 'google' });
    mockPreview.mockResolvedValueOnce(preview({ reauthenticationRequired: true }));
    await renderKit(<DeleteAccountScreen />);
    await flush();
    expect(screen.getByText(/This account has no password/)).toBeOnTheScreen();
    expect(screen.queryByLabelText('Password')).toBeNull();
    typeWord('DELETE');
    expect(deleteButton()).toBeDisabled();
  });

  it('when the server says the sign-in went stale, it asks for the password again', async () => {
    mockPreview.mockResolvedValueOnce(preview());
    mockPreview.mockResolvedValueOnce(preview({ reauthenticationRequired: true }));
    mockRequest.mockRejectedValueOnce(new SettingsFailure('reauth'));
    await renderKit(<DeleteAccountScreen />);
    await flush();
    typeWord('DELETE');
    await press(/^Delete account/);
    await flush();
    expect(screen.getByText('Confirm it’s you')).toBeOnTheScreen();
    expect(mockMember.store.clear).not.toHaveBeenCalled();
  });

  it('a sole gym owner must transfer the gym first', async () => {
    mockPreview.mockResolvedValueOnce(
      preview({ soleOwnerGyms: [{ gymId: uuid(5), name: 'Iron Temple' }] }),
    );
    await renderKit(<DeleteAccountScreen />);
    await flush();
    expect(screen.getByText('Transfer your gym first')).toBeOnTheScreen();
    expect(screen.getByText(/only owner of Iron Temple/)).toBeOnTheScreen();
    typeWord('DELETE');
    expect(deleteButton()).toBeDisabled();
  });

  it('offers export first', async () => {
    mockPreview.mockResolvedValueOnce(preview());
    await renderKit(<DeleteAccountScreen />);
    await flush();
    fireEvent.press(screen.getByRole('button', { name: 'Get a copy first' }));
    expect(mockPush).toHaveBeenCalledWith('/account-exports');
  });

  it('a failed preview shows the error with a support reference and nothing to delete', async () => {
    mockPreview.mockRejectedValueOnce(new SettingsFailure('unknown'));
    await renderKit(<DeleteAccountScreen />);
    await flush();
    expect(screen.getByText(/Support reference/)).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: /^Delete account/ })).toBeNull();
  });

  it('stays usable at 200% text', async () => {
    mockPreview.mockResolvedValueOnce(preview());
    await renderKit(<DeleteAccountScreen />, { fontScale: 2 });
    await flush();
    typeWord('DELETE');
    expect(deleteButton()).toBeEnabled();
  });
});

describe('DeleteAccountScreen: confirming with an emailed code', () => {
  const missing = { ...identity, hasPassword: false, passwordMissing: true };
  const enterCode = async (code: string) => {
    await press('Email me a code');
    fireEvent.changeText(screen.getByLabelText('Code'), code);
    await press('Verify');
  };

  it('an account with no stored password is not asked for one, and can still be deleted', async () => {
    mockIdentity.mockResolvedValue(missing);
    mockPreview
      .mockResolvedValueOnce(preview({ reauthenticationRequired: true }))
      .mockResolvedValueOnce(preview());
    mockRequest.mockResolvedValueOnce(RECEIPT);
    await renderKit(<DeleteAccountScreen />);
    await flush();
    expect(screen.queryByLabelText('Password')).toBeNull();
    expect(screen.getByText(/it was not kept/)).toBeOnTheScreen();
    await enterCode('1234 5678');
    expect(mockSendCode).toHaveBeenCalledWith('asha@example.test');
    expect(mockVerifyCode).toHaveBeenCalledWith('asha@example.test', '12345678');
    await flush();
    typeWord('DELETE');
    await press(/^Delete account/);
    expect(mockRequest).toHaveBeenCalledTimes(1);
  });

  it('a member with a password may confirm by code instead, and a wrong code changes nothing', async () => {
    mockPreview.mockResolvedValue(preview({ reauthenticationRequired: true }));
    mockVerifyCode.mockRejectedValueOnce(new SettingsFailure('invalid'));
    await renderKit(<DeleteAccountScreen />);
    await flush();
    expect(screen.getByLabelText('Password')).toBeOnTheScreen();
    await enterCode('123456');
    expect(screen.getByText(/That code is wrong or has expired/)).toBeOnTheScreen();
    expect(mockPreview).toHaveBeenCalledTimes(1);
    expect(mockReauth).not.toHaveBeenCalled();
  });

  it('a code of the wrong length is not sent, and a send that fails says so', async () => {
    mockIdentity.mockResolvedValue(missing);
    mockPreview.mockResolvedValue(preview({ reauthenticationRequired: true }));
    mockSendCode.mockRejectedValueOnce(new SettingsFailure('offline'));
    await renderKit(<DeleteAccountScreen />);
    await flush();
    await press('Email me a code');
    expect(screen.queryByLabelText('Code')).toBeNull();
    expectSupportReference();
    await enterCode('123');
    expect(screen.getByText('Enter all the digits of the code from the email.')).toBeOnTheScreen();
    expect(mockVerifyCode).not.toHaveBeenCalled();
  });
});
