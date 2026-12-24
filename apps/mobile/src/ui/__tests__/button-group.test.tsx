import { fireEvent, screen } from '@testing-library/react-native';
import { dimensions } from '@/theme/tokens';
import { ButtonGroup } from '../ButtonGroup';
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

const rest = (onSkip = jest.fn(), onLess = jest.fn(), onMore = jest.fn()) => (
  <ButtonGroup
    label="Rest timer"
    items={[
      { key: 'less', label: '−15 s', onPress: onLess },
      { key: 'more', label: '+15 s', onPress: onMore },
      { key: 'skip', label: 'Skip', icon: 'skip_next', onPress: onSkip },
    ]}
  />
);

describe('ButtonGroup as actions (the rest timer: ±15 s, Skip)', () => {
  it.each(schemes)(
    'is a labelled toolbar (a container, so each button stays reachable) of buttons, each named by its text (%s)',
    async (scheme) => {
      await renderKit(rest(), { scheme });
      expect(screen.getByLabelText('Rest timer').props.accessibilityRole).toBe('toolbar');
      for (const name of ['−15 s', '+15 s', 'Skip']) {
        expect(screen.getByRole('button', { name })).toBeOnTheScreen();
        expect(screen.getByText(name)).toBeVisible();
      }
    },
  );

  it('presses only the segment touched', async () => {
    const [skip, less, more] = [jest.fn(), jest.fn(), jest.fn()];
    await renderKit(rest(skip, less, more));
    fireEvent.press(screen.getByRole('button', { name: '+15 s' }));
    expect(more).toHaveBeenCalledTimes(1);
    expect(skip).not.toHaveBeenCalled();
    expect(less).not.toHaveBeenCalled();
  });

  it('makes every segment a logger secondary target: at least 56 dp tall and 48 dp wide', async () => {
    await renderKit(rest());
    for (const name of ['−15 s', '+15 s', 'Skip']) {
      const style = flat(screen.getByRole('button', { name }).props.style);
      expect(Number(style.minHeight)).toBeGreaterThanOrEqual(56);
      expect(style.minHeight).toBe(dimensions.loggerSecondaryHeight);
      expect(Number(style.minWidth)).toBeGreaterThanOrEqual(48);
    }
  });

  it('sizes each segment from its words first, so a long word is never broken mid-way', async () => {
    await renderKit(rest());
    // A fixed 48 dp basis shared the row equally and split "Renewals" across two lines.
    const bases = screen
      .getByLabelText('Rest timer')
      .findAll((node) => flat(node.props.style).flexGrow === 1)
      .map((node) => flat(node.props.style).flexBasis);
    expect(bases.length).toBeGreaterThanOrEqual(3);
    expect(new Set(bases)).toEqual(new Set(['auto']));
  });

  it('draws the icon beside the text, never in place of it', async () => {
    await renderKit(rest());
    expect(iconNames()).toEqual(['skip_next']);
    expect(screen.getByText('Skip')).toBeVisible();
  });

  it('joins its segments: the outer corners are round, the inner corners square-ish', async () => {
    await renderKit(rest());
    const corners = ['−15 s', '+15 s', 'Skip'].map((name) =>
      flat(screen.getByRole('button', { name }).props.style),
    );
    expect(corners[0]?.borderTopLeftRadius).toBe(9999);
    expect(corners[0]?.borderTopRightRadius).toBe(8);
    expect(corners[1]?.borderTopLeftRadius).toBe(8);
    expect(corners[1]?.borderTopRightRadius).toBe(8);
    expect(corners[2]?.borderTopLeftRadius).toBe(8);
    expect(corners[2]?.borderTopRightRadius).toBe(9999);
  });

  it('keeps a disabled segment unavailable, and says so', async () => {
    const press = jest.fn();
    await renderKit(
      <ButtonGroup
        label="Rest timer"
        items={[{ key: 'skip', label: 'Skip', onPress: press, disabled: true }]}
      />,
    );
    fireEvent.press(screen.getByRole('button', { name: 'Skip' }));
    expect(press).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Skip' })).toBeDisabled();
  });

  it('draws one segment alone as a whole round button', async () => {
    await renderKit(
      <ButtonGroup label="Rest" items={[{ key: 'skip', label: 'Skip', onPress: jest.fn() }]} />,
    );
    const style = flat(screen.getByRole('button', { name: 'Skip' }).props.style);
    expect(style.borderTopLeftRadius).toBe(9999);
    expect(style.borderTopRightRadius).toBe(9999);
  });

  it('lets its segments wrap rather than clip them when the text is at 200%', async () => {
    await renderKit(rest(), { fontScale: 2 });
    const group = screen.getByLabelText('Rest timer');
    expect(flat(group.props.style).flexWrap).toBe('wrap');
    expect(flat(group.props.style).height).toBeUndefined();
  });

  it('moves nothing with Reduce Motion, even pressed', async () => {
    const { scheduled } = jest.requireActual('@/motion/__tests__/reanimated-fake');
    await renderKit(rest(), { reduced: true });
    const skip = screen.getByRole('button', { name: 'Skip' });
    fireEvent(skip, 'pressIn');
    fireEvent(skip, 'pressOut');
    expect(scheduled).toEqual([]);
  });
});

describe('ButtonGroup as a single choice', () => {
  const choose = (onSelect = jest.fn()) => (
    <ButtonGroup
      label="Units"
      selection="single"
      items={[
        { key: 'kg', label: 'kg', selected: true, onPress: () => onSelect('kg') },
        { key: 'lb', label: 'lb', selected: false, onPress: () => onSelect('lb') },
      ]}
    />
  );

  it('is a radio group whose members say which is chosen', async () => {
    await renderKit(choose());
    expect(screen.getByLabelText('Units').props.accessibilityRole).toBe('radiogroup');
    expect(screen.getByRole('radio', { name: 'kg' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'lb' })).not.toBeChecked();
  });

  it('marks the chosen one with a check as well as its fill, never colour alone', async () => {
    await renderKit(choose());
    expect(iconNames()).toEqual(['check']);
  });

  it('answers a press with the segment pressed', async () => {
    const select = jest.fn();
    await renderKit(choose(select));
    fireEvent.press(screen.getByRole('radio', { name: 'lb' }));
    expect(select).toHaveBeenCalledWith('lb');
  });
});

describe('ButtonGroup press motion', () => {
  it('dips on press-in when motion is allowed, which Reduce Motion then withholds', async () => {
    const { scheduled } = jest.requireActual('@/motion/__tests__/reanimated-fake');
    await renderKit(rest());
    fireEvent(screen.getByRole('button', { name: 'Skip' }), 'pressIn');
    expect(scheduled.length).toBeGreaterThan(0);
  });
});
