import { screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import { scheduled } from '@/motion/__tests__/reanimated-fake';
import { waveTravelMs } from '@/theme/tokens';
import { WavyProgress } from '../WavyProgress';
import { renderKit, schemes } from './kit-harness';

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

describe.each(['linear', 'circular'] as const)('WavyProgress %s', (variant) => {
  it.each(schemes)('announces a progress bar with its label and value (%s)', async (scheme) => {
    await renderKit(
      <WavyProgress variant={variant} value={0.4} label="Rest" valueText="54 s left" />,
      { scheme },
    );
    const bar = screen.getByRole('progressbar', { name: 'Rest' });
    expect(bar).toHaveAccessibilityValue({ min: 0, max: 100, now: 40, text: '54 s left' });
  });

  it('speaks the percentage when no value text is given', async () => {
    await renderKit(<WavyProgress variant={variant} value={0.4} label="Upload" />);
    expect(screen.getByRole('progressbar', { name: 'Upload' })).toHaveAccessibilityValue({
      now: 40,
      text: '40%',
    });
  });

  it('keeps the value between 0 and 100, and draws nothing of a full wave for none', async () => {
    const view = await renderKit(<WavyProgress variant={variant} value={7} label="Over" />);
    expect(screen.getByRole('progressbar', { name: 'Over' })).toHaveAccessibilityValue({
      now: 100,
    });
    view.unmount();
    await renderKit(<WavyProgress variant={variant} value={-3} label="Under" />);
    expect(screen.getByRole('progressbar', { name: 'Under' })).toHaveAccessibilityValue({ now: 0 });
    expect(screen.queryByTestId('wavy-progress-wave')).toBeNull();
  });

  it('is busy, with no value, while its value is unknown', async () => {
    await renderKit(<WavyProgress variant={variant} value={null} label="Syncing" />);
    const bar = screen.getByRole('progressbar', { name: 'Syncing' });
    expect(bar).toBeBusy();
    expect(bar.props.accessibilityValue?.now).toBeUndefined();
  });

  it('travels its wave forever while it runs, and does not move at all with Reduce Motion', async () => {
    const view = await renderKit(<WavyProgress variant={variant} value={0.5} label="Rest" />);
    expect(scheduled).toEqual([
      expect.objectContaining({
        kind: 'timing',
        to: 1,
        repeat: -1,
        config: expect.objectContaining({ duration: waveTravelMs }),
      }),
    ]);
    view.unmount();
    await renderKit(<WavyProgress variant={variant} value={0.5} label="Rest" />, { reduced: true });
    expect(scheduled).toEqual([]);
    expect(screen.getByTestId('wavy-progress-wave')).toBeOnTheScreen();
  });

  it('does not animate when there is no wave to move', async () => {
    await renderKit(<WavyProgress variant={variant} value={0} label="Not started" />);
    expect(scheduled).toEqual([]);
  });
});

describe('WavyProgress circular', () => {
  it('holds the figure the caller puts in its middle', async () => {
    await renderKit(
      <WavyProgress variant="circular" value={0.25} label="Rest">
        <Text>0:45</Text>
      </WavyProgress>,
    );
    expect(screen.getByText('0:45')).toBeOnTheScreen();
  });

  it('keeps the ring size at 200% text', async () => {
    await renderKit(
      <WavyProgress variant="circular" value={0.25} label="Rest">
        <Text>0:45</Text>
      </WavyProgress>,
      { fontScale: 2 },
    );
    const bar = screen.getByRole('progressbar', { name: 'Rest' });
    const style = Array.isArray(bar.props.style)
      ? Object.assign({}, ...bar.props.style)
      : bar.props.style;
    expect(style.minWidth).toBe(224);
    expect(style.height).toBeUndefined();
  });
});
