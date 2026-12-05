import { act, fireEvent, screen } from '@testing-library/react-native';
import { finishAnimations, scheduled } from '@/motion/__tests__/reanimated-fake';
import { contrastRatio } from '@/theme/contrast';
import { Banner, type BannerKind } from '../Banner';
import { flat, iconNames, renderKit, schemes } from './kit-harness';

// Reanimated needs its native worklets runtime, which Jest lacks; DS-3's deterministic fake stands in.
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

/** The banner fades in on a spring; this lets it land, as the frames would. */
const settle = () => act(() => finishAnimations());

const kinds: readonly BannerKind[] = ['info', 'success', 'warning', 'error', 'offline'];
const icons: Record<BannerKind, string> = {
  info: 'info',
  success: 'check_circle',
  warning: 'warning',
  error: 'error',
  offline: 'cloud_off',
};

describe('Banner kinds', () => {
  it.each(kinds)(
    'says the %s state in words and with its own icon, never colour alone',
    async (kind) => {
      await renderKit(<Banner kind={kind} message="Saved on this phone" />);
      settle();
      expect(screen.getByText('Saved on this phone')).toBeVisible();
      expect(iconNames()).toEqual([icons[kind]]);
    },
  );

  it('gives each kind its own icon', () => {
    expect(new Set(Object.values(icons)).size).toBe(kinds.length);
  });

  it.each(schemes.flatMap((scheme) => kinds.map((kind) => [scheme, kind] as const)))(
    'reads at 4.5:1 or better in the %s theme, %s kind',
    async (scheme, kind) => {
      await renderKit(<Banner kind={kind} message="Saved on this phone" testID="banner" />, {
        scheme,
      });
      const fill = String(flat(screen.getByTestId('banner').props.style).backgroundColor);
      const ink = String(flat(screen.getByText('Saved on this phone').props.style).color);
      expect(contrastRatio(ink, fill)).toBeGreaterThanOrEqual(4.5);
    },
  );

  it.each(['warning', 'error'] as const)('interrupts a screen reader for %s', async (kind) => {
    await renderKit(<Banner kind={kind} message="Couldn’t save" />);
    expect(screen.getByRole('alert')).toBeOnTheScreen();
  });

  it.each(['info', 'success', 'offline'] as const)(
    'speaks %s politely, without interrupting',
    async (kind) => {
      await renderKit(<Banner kind={kind} message="Saved on this phone" testID="banner" />);
      expect(screen.queryByRole('alert')).toBeNull();
      expect(screen.getByTestId('banner').props.accessibilityLiveRegion).toBe('polite');
    },
  );

  it('shows an optional title above the message', async () => {
    await renderKit(<Banner kind="success" title="Set 3 logged" message="e1RM 96 kg" />);
    settle();
    expect(screen.getByText('Set 3 logged')).toBeVisible();
    expect(screen.getByText('e1RM 96 kg')).toBeVisible();
  });
});

describe('Banner controls', () => {
  it('offers its action as a text button, 48 dp tall', async () => {
    const retry = jest.fn();
    await renderKit(
      <Banner kind="error" message="Couldn’t save" actionLabel="Try again" onAction={retry} />,
    );
    settle();
    const button = screen.getByRole('button', { name: 'Try again' });
    expect(screen.getByText('Try again')).toBeVisible();
    expect(Number(flat(button.props.style).minHeight)).toBeGreaterThanOrEqual(48);
    fireEvent.press(button);
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it('draws no button when there is no action', async () => {
    await renderKit(<Banner kind="info" message="Saved" />);
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });

  it('dismisses through a labelled 48 dp control', async () => {
    const dismiss = jest.fn();
    await renderKit(
      <Banner kind="info" message="Saved" dismissLabel="Dismiss" onDismiss={dismiss} />,
    );
    const button = screen.getByRole('button', { name: 'Dismiss' });
    expect(Number(flat(button.props.style).minHeight)).toBeGreaterThanOrEqual(48);
    expect(Number(flat(button.props.style).minWidth)).toBeGreaterThanOrEqual(48);
    fireEvent.press(button);
    expect(dismiss).toHaveBeenCalledTimes(1);
    expect(iconNames()).toContain('close');
  });

  it('grows with 200% text rather than clip it', async () => {
    await renderKit(<Banner kind="info" message="Saved on this phone" testID="banner" />, {
      fontScale: 2,
    });
    expect(flat(screen.getByTestId('banner').props.style).height).toBeUndefined();
  });
});

describe('Banner motion', () => {
  it('drops in on the spatial spring when motion is allowed', async () => {
    await renderKit(<Banner kind="success" message="Set logged" />);
    expect(scheduled.length).toBeGreaterThan(0);
  });

  it('is in place at once with Reduce Motion, and schedules nothing', async () => {
    await renderKit(<Banner kind="success" message="Set logged" />, { reduced: true });
    expect(scheduled).toEqual([]);
    expect(screen.getByText('Set logged')).toBeVisible();
  });
});
