import { fireEvent, screen } from '@testing-library/react-native';
import { setCurrentLocale, t } from '@/lib/i18n';
import { NewPasswordScreen } from '../NewPasswordScreen';
import { renderThemed, settle } from './support';

const mockAuth = { updateUser: jest.fn(), signOut: jest.fn() };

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
  requireBackend: () => ({ auth: mockAuth }),
  supabase: { auth: mockAuth },
}));

const GOOD = 'a long enough phrase';
beforeEach(() => {
  mockAuth.updateUser.mockReset();
  mockAuth.signOut.mockReset().mockResolvedValue({ error: null });
  setCurrentLocale('en');
});
afterEach(() => setCurrentLocale(undefined));

const type = (label: string, text: string) =>
  fireEvent.changeText(screen.getByLabelText(label), text);

describe('A-05b set a new password', () => {
  it('can be left without a new password, and that signs out instead of opening the app', async () => {
    const onDone = jest.fn();
    await renderThemed(<NewPasswordScreen onDone={onDone} />);
    fireEvent.press(screen.getByLabelText(t('authBackToLogin')));
    await settle();
    expect(mockAuth.signOut).toHaveBeenCalledTimes(1);
    expect(mockAuth.updateUser).not.toHaveBeenCalled();
    expect(onDone).not.toHaveBeenCalled();
  });

  it('saves a twelve-character password that matches its confirmation, then hands back', async () => {
    mockAuth.updateUser.mockResolvedValue({ data: {}, error: null });
    const onDone = jest.fn();
    await renderThemed(<NewPasswordScreen onDone={onDone} />);
    type(t('authNewPassword'), GOOD);
    type(t('authConfirmPassword'), GOOD);
    expect(screen.getByText(t('authPasswordsMatch'))).toBeTruthy();
    fireEvent.press(screen.getByLabelText(t('authSaveAndLogin')));
    await settle();
    expect(mockAuth.updateUser).toHaveBeenCalledWith({ password: GOOD });
    expect(onDone).toHaveBeenCalled();
  });

  it('refuses a short password and a mismatch before any request', async () => {
    await renderThemed(<NewPasswordScreen onDone={jest.fn()} />);
    type(t('authNewPassword'), 'short');
    type(t('authConfirmPassword'), 'short');
    fireEvent.press(screen.getByLabelText(t('authSaveAndLogin')));
    expect(screen.getByText(t('authErrPasswordShort'))).toBeTruthy();
    type(t('authNewPassword'), GOOD);
    type(t('authConfirmPassword'), `${GOOD}x`);
    expect(screen.getByText(t('authPasswordsDiffer'))).toBeTruthy();
    fireEvent.press(screen.getByLabelText(t('authSaveAndLogin')));
    expect(screen.getByText(t('authErrPasswordsDiffer'))).toBeTruthy();
    expect(mockAuth.updateUser).not.toHaveBeenCalled();
  });

  it('shows the server refusal as copy, and stays on the screen', async () => {
    mockAuth.updateUser.mockResolvedValue({
      data: null,
      error: { code: 'weak_password', status: 422, message: 'Password is known to be weak' },
    });
    const onDone = jest.fn();
    await renderThemed(<NewPasswordScreen onDone={onDone} />);
    type(t('authNewPassword'), GOOD);
    type(t('authConfirmPassword'), GOOD);
    fireEvent.press(screen.getByLabelText(t('authSaveAndLogin')));
    await settle();
    expect(screen.getByText(t('authErrWeakPassword'))).toBeTruthy();
    expect(screen.queryByText(/known to be weak/)).toBeNull();
    expect(onDone).not.toHaveBeenCalled();
  });
});
