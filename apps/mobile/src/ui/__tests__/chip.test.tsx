import { fireEvent, screen } from '@testing-library/react-native';
import { contrastRatio } from '@/theme/contrast';
import { dimensions } from '@/theme/tokens';
import { Chip, type ChipTone } from '../Chip';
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

const tones: readonly ChipTone[] = ['tonal', 'neutral', 'accent', 'coach', 'streak'];

describe('Chip display', () => {
  it('is plain text on a pill, with nothing to press', async () => {
    await renderKit(<Chip label="PR pace" />);
    expect(screen.getByText('PR pace')).toBeVisible();
    expect(screen.queryAllByRole('button')).toHaveLength(0);
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
  });

  it.each(schemes.flatMap((scheme) => tones.map((tone) => [scheme, tone] as const)))(
    'reads at 4.5:1 or better in the %s theme, %s tone',
    async (scheme, tone) => {
      await renderKit(<Chip label="Freeze left" tone={tone} testID="chip" />, { scheme });
      const fill = String(flat(screen.getByTestId('chip').props.style).backgroundColor);
      const ink = String(flat(screen.getByText('Freeze left').props.style).color);
      expect(contrastRatio(ink, fill)).toBeGreaterThanOrEqual(4.5);
    },
  );

  it('shows its icon beside the words', async () => {
    await renderKit(<Chip label="Streak" icon="local_fire_department" />);
    expect(iconNames()).toEqual(['local_fire_department']);
  });

  it('is a 32 dp pill that grows with its text', async () => {
    await renderKit(<Chip label="PR pace" testID="chip" />, { fontScale: 2 });
    const style = flat(screen.getByTestId('chip').props.style);
    expect(style.minHeight).toBe(dimensions.chipHeight);
    expect(style.height).toBeUndefined();
  });
});

describe('Chip as a control', () => {
  it('is a button named by its text, with a 48 dp touch target around the 32 dp pill', async () => {
    const press = jest.fn();
    await renderKit(<Chip label="Chest" onPress={press} testID="chip" />);
    const button = screen.getByRole('button', { name: 'Chest' });
    const style = flat(button.props.style);
    expect(style.minHeight).toBe(48);
    expect(Number(style.minWidth)).toBeGreaterThanOrEqual(48);
    expect(flat(screen.getByTestId('chip').props.style).minHeight).toBe(dimensions.chipHeight);
    fireEvent.press(button);
    expect(press).toHaveBeenCalledTimes(1);
  });

  it('is a checkbox when it can be selected, and says whether it is', async () => {
    await renderKit(<Chip label="Chest" selected={false} onPress={jest.fn()} />);
    expect(screen.getByRole('checkbox', { name: 'Chest' })).not.toBeChecked();
    expect(iconNames()).toEqual([]);
  });

  it('marks selected with a check as well as its fill, never colour alone', async () => {
    await renderKit(<Chip label="Chest" selected onPress={jest.fn()} />);
    expect(screen.getByRole('checkbox', { name: 'Chest' })).toBeChecked();
    expect(iconNames()).toEqual(['check']);
  });

  it('keeps a disabled chip unavailable', async () => {
    const press = jest.fn();
    await renderKit(<Chip label="Chest" onPress={press} disabled />);
    fireEvent.press(screen.getByRole('button', { name: 'Chest' }));
    expect(press).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Chest' })).toBeDisabled();
  });

  it('moves nothing with Reduce Motion, even pressed', async () => {
    const { scheduled } = jest.requireActual('@/motion/__tests__/reanimated-fake');
    await renderKit(<Chip label="Chest" onPress={jest.fn()} />, { reduced: true });
    const button = screen.getByRole('button', { name: 'Chest' });
    fireEvent(button, 'pressIn');
    fireEvent(button, 'pressOut');
    expect(scheduled).toEqual([]);
  });
});

describe('Chip press motion', () => {
  it('dips on press-in when motion is allowed, which Reduce Motion then withholds', async () => {
    const { scheduled } = jest.requireActual('@/motion/__tests__/reanimated-fake');
    await renderKit(<Chip label="Chest" onPress={jest.fn()} />);
    fireEvent(screen.getByRole('button', { name: 'Chest' }), 'pressIn');
    expect(scheduled.length).toBeGreaterThan(0);
  });
});
