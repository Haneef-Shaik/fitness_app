/** L-04 not found and L-05 session expired. */
import { fireEvent, screen } from '@testing-library/react-native';
import { iconNames, renderKit, schemes, words } from '@/ui/__tests__/kit-harness';
import { NotFoundState } from '../NotFoundState';
import { SessionExpiredState } from '../SessionExpiredState';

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

describe('NotFoundState', () => {
  it.each(schemes)('says the page is missing and leads home in %s', async (scheme) => {
    const home = jest.fn();
    await renderKit(<NotFoundState onGoHome={home} />, { scheme });
    expect(screen.getByRole('header', { name: 'Page not found' })).toBeOnTheScreen();
    expect(
      screen.getByText('This page isn’t available. It may have moved or been removed.'),
    ).toBeOnTheScreen();
    fireEvent.press(screen.getByRole('button', { name: 'Go to Today' }));
    expect(home).toHaveBeenCalledTimes(1);
  });

  it('has its own icon, not the empty state’s', async () => {
    await renderKit(<NotFoundState onGoHome={() => {}} />);
    expect(iconNames()).toEqual(['help']);
  });

  it('does not talk about the Appearance screen any more', async () => {
    await renderKit(<NotFoundState onGoHome={() => {}} />);
    expect(words().join(' ')).not.toMatch(/appearance/i);
  });
});

describe('SessionExpiredState', () => {
  it.each(schemes)('asks the member to sign in again and shows no data in %s', async (scheme) => {
    const signIn = jest.fn();
    await renderKit(<SessionExpiredState onSignIn={signIn} />, { scheme });
    expect(screen.getByRole('header', { name: 'You’ve been signed out' })).toBeOnTheScreen();
    expect(screen.getByRole('alert')).toBeOnTheScreen();
    fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));
    expect(signIn).toHaveBeenCalledTimes(1);
    expect(screen.getAllByRole('button')).toHaveLength(1);
  });

  it('has its own icon, not the lock of the unauthorized state', async () => {
    await renderKit(<SessionExpiredState onSignIn={() => {}} />);
    expect(iconNames()).toEqual(['schedule']);
  });

  it('tells the member that work saved on this device waits for the same account', async () => {
    await renderKit(<SessionExpiredState onSignIn={() => {}} />);
    expect(
      screen.getByText(
        'Sign in again with the same account to continue. What you logged on this device is saved to your account after that.',
      ),
    ).toBeOnTheScreen();
  });
});
