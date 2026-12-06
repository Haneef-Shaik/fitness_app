/** L-07 sync conflict (PRD §20.3) and L-08 maintenance or degraded service (PRD §19.3). */
import { act, fireEvent, screen } from '@testing-library/react-native';
import { iconNames, renderKit, schemes } from '@/ui/__tests__/kit-harness';
import { ConflictState } from '../ConflictState';
import { MaintenanceBanner } from '../MaintenanceBanner';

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

const versions = {
  server: { title: 'Bench press 3 x 5 at 60 kg', detail: 'Edited on your other phone, 9:40 am' },
  local: { title: 'Bench press 3 x 5 at 62.5 kg', detail: 'Edited on this phone, 9:41 am' },
};

describe('ConflictState', () => {
  it.each(schemes)('shows both versions side by side, labelled, in %s', async (scheme) => {
    await renderKit(<ConflictState {...versions} onKeepServer={() => {}} onReview={() => {}} />, {
      scheme,
    });
    expect(
      screen.getByRole('header', { name: 'This was changed in two places' }),
    ).toBeOnTheScreen();
    expect(screen.getByText('On the server')).toBeOnTheScreen();
    expect(screen.getByText('On this device')).toBeOnTheScreen();
    expect(screen.getByText('Bench press 3 x 5 at 60 kg')).toBeOnTheScreen();
    expect(screen.getByText('Bench press 3 x 5 at 62.5 kg')).toBeOnTheScreen();
    expect(screen.getByRole('alert')).toBeOnTheScreen();
    expect(iconNames()).toEqual(['warning']);
  });

  it('resolves nothing by itself: no callback on render, and none as time passes', async () => {
    jest.useFakeTimers();
    try {
      const keep = jest.fn();
      const review = jest.fn();
      await renderKit(<ConflictState {...versions} onKeepServer={keep} onReview={review} />);
      act(() => {
        jest.advanceTimersByTime(10 * 60 * 1000);
      });
      expect(keep).not.toHaveBeenCalled();
      expect(review).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });

  it('offers two equal choices and runs only the one pressed', async () => {
    const keep = jest.fn();
    const review = jest.fn();
    await renderKit(<ConflictState {...versions} onKeepServer={keep} onReview={review} />);
    const buttons = screen.getAllByRole('button');
    expect(buttons.map((b) => b.props.accessibilityLabel)).toEqual([
      'Keep server version',
      'Review my version',
    ]);
    fireEvent.press(screen.getByRole('button', { name: 'Review my version' }));
    expect(review).toHaveBeenCalledTimes(1);
    expect(keep).not.toHaveBeenCalled();
    fireEvent.press(screen.getByRole('button', { name: 'Keep server version' }));
    expect(keep).toHaveBeenCalledTimes(1);
    expect(review).toHaveBeenCalledTimes(1);
  });

  it('says the member’s version is kept on the device until they decide', async () => {
    await renderKit(<ConflictState {...versions} onKeepServer={() => {}} onReview={() => {}} />);
    expect(
      screen.getByText('Your version stays on this device until you choose.'),
    ).toBeOnTheScreen();
  });
});

describe('MaintenanceBanner', () => {
  it.each(schemes)(
    'names the affected capability and says workouts still save, in %s',
    async (scheme) => {
      await renderKit(<MaintenanceBanner capability="Gym payments" />, { scheme });
      expect(screen.getByText('Scheduled maintenance')).toBeOnTheScreen();
      expect(screen.getByText(/Gym payments/)).toBeOnTheScreen();
      expect(screen.getByText(/Workout logging still saves on this device\./)).toBeOnTheScreen();
      expect(iconNames()).toEqual(['warning']);
    },
  );

  it('interrupts a screen reader, like every warning banner', async () => {
    await renderKit(<MaintenanceBanner capability="Syncing" />);
    expect(screen.getByRole('alert')).toBeOnTheScreen();
  });

  it('can say the service is degraded rather than down for maintenance', async () => {
    await renderKit(<MaintenanceBanner capability="Syncing" degraded />);
    expect(screen.getByText('Service is slow')).toBeOnTheScreen();
    expect(screen.queryByText('Scheduled maintenance')).toBeNull();
  });
});
