/**
 * The states of the kit's smaller components (DS-4 box 1): Card, Choice, Header, Icon, ShapeBadge,
 * ProgressRing, Field and Screen. Role, label, 48 dp, 200% text and Reduce Motion for every one of
 * them are in kit-contract.test.tsx.
 */
import { fireEvent, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import { contrastRatio } from '@/theme/contrast';
import { Card } from '../Card';
import { Choice } from '../Choice';
import { Field } from '../Field';
import { Header } from '../Header';
import { Icon } from '../Icon';
import { ProgressRing, ringProportion } from '../ProgressRing';
import { Screen } from '../Screen';
import { ShapeBadge, badgeColors, type BadgeTone } from '../ShapeBadge';
import { flat, iconNames, iconSizes, renderKit, schemes, themeFor } from './kit-harness';

const mockRouter = { canGoBack: jest.fn(() => true), back: jest.fn(), replace: jest.fn() };
// Reanimated needs its native worklets runtime, which Jest lacks; DS-3's deterministic fake stands in.
jest.mock('react-native-reanimated', () =>
  jest.requireActual('@/motion/__tests__/reanimated-fake'),
);
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual('react-native-safe-area-context/jest/mock').default,
);
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: jest.fn(() => ({ width: 411, height: 914, scale: 2.625, fontScale: 1 })),
}));
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => {}),
}));

describe('Card', () => {
  it.each(schemes)(
    'fills with the container each tone names, on the corner token each radius names (%s)',
    async (scheme) => {
      const { colors } = themeFor(scheme);
      const cases = [
        ['surface', 'surfaceContainer'],
        ['high', 'surfaceHigh'],
        ['accent', 'primaryContainer'],
        ['tonal', 'secondaryContainer'],
      ] as const;
      for (const [tone, role] of cases) {
        const view = await renderKit(<Card tone={tone} testID="card" />, { scheme });
        expect(flat(screen.getByTestId('card').props.style).backgroundColor).toBe(colors[role]);
        view.unmount();
      }
      for (const [radius, value] of [
        ['list', 20],
        ['card', 28],
        ['hero', 32],
      ] as const) {
        const view = await renderKit(<Card radius={radius} testID="card" />, { scheme });
        expect(flat(screen.getByTestId('card').props.style).borderRadius).toBe(value);
        view.unmount();
      }
    },
  );

  it('defaults to a neutral card on the 28 dp corner', async () => {
    await renderKit(<Card testID="card" />);
    const style = flat(screen.getByTestId('card').props.style);
    expect(style.borderRadius).toBe(28);
    expect(style.backgroundColor).toBe(themeFor('dark').colors.surfaceContainer);
  });

  it('grows with its content: it fixes no height, at any text size', async () => {
    await renderKit(
      <Card testID="card">
        <Text>Content</Text>
      </Card>,
      { fontScale: 2 },
    );
    expect(flat(screen.getByTestId('card').props.style).height).toBeUndefined();
  });
});

describe('Choice', () => {
  it('says selected in state, in a check and in its fill, and unselected in none of them', async () => {
    const view = await renderKit(<Choice label="Dark" selected onPress={jest.fn()} />);
    expect(screen.getByRole('radio', { name: 'Dark' })).toBeChecked();
    expect(iconNames()).toEqual(['check']);
    expect(flat(screen.getByRole('radio', { name: 'Dark' }).props.style).backgroundColor).toBe(
      themeFor('dark').colors.primaryContainer,
    );
    view.unmount();
    await renderKit(<Choice label="Dark" selected={false} onPress={jest.fn()} />);
    expect(screen.getByRole('radio', { name: 'Dark' })).not.toBeChecked();
    expect(iconNames()).toEqual([]);
  });

  it.each(schemes)('reads its label at 4.5:1 or better selected and not (%s)', async (scheme) => {
    for (const selected of [true, false]) {
      const view = await renderKit(
        <Choice label="Dark" selected={selected} onPress={jest.fn()} />,
        { scheme },
      );
      const fill = String(
        flat(screen.getByRole('radio', { name: 'Dark' }).props.style).backgroundColor,
      );
      const ink = String(flat(screen.getByText('Dark').props.style).color);
      expect(contrastRatio(ink, fill)).toBeGreaterThanOrEqual(4.5);
      view.unmount();
    }
  });

  it('presses once per tap', async () => {
    const press = jest.fn();
    await renderKit(<Choice label="Dark" selected={false} onPress={press} />);
    fireEvent.press(screen.getByRole('radio', { name: 'Dark' }));
    expect(press).toHaveBeenCalledTimes(1);
  });

  it.each(schemes)(
    'ignores a tap while disabled, and still reads at 4.5:1 (%s)',
    async (scheme) => {
      const press = jest.fn();
      await renderKit(<Choice label="Dark" selected disabled onPress={press} />, { scheme });
      const radio = screen.getByRole('radio', { name: 'Dark' });
      fireEvent.press(radio);
      expect(press).not.toHaveBeenCalled();
      expect(radio).toBeDisabled();
      expect(radio).toBeChecked();
      const fill = String(flat(radio.props.style).backgroundColor);
      const ink = String(flat(screen.getByText('Dark').props.style).color);
      expect(contrastRatio(ink, fill)).toBeGreaterThanOrEqual(4.5);
    },
  );
});

describe('Header', () => {
  it('is a heading, with no back control or action unless asked', async () => {
    await renderKit(<Header title="History" />);
    expect(screen.getByRole('header', { name: 'History' })).toBeOnTheScreen();
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });

  it('goes back when it can, and home when there is nothing to go back to', async () => {
    await renderKit(<Header title="History" back />);
    fireEvent.press(screen.getByRole('button', { name: 'Back' }));
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    mockRouter.canGoBack.mockReturnValueOnce(false);
    fireEvent.press(screen.getByRole('button', { name: 'Back' }));
    expect(mockRouter.replace).toHaveBeenCalledWith('/');
  });

  it('offers its action as a text button', async () => {
    const act = jest.fn();
    await renderKit(<Header title="History" action="Filter" onAction={act} />);
    expect(screen.getByText('Filter')).toBeVisible();
    fireEvent.press(screen.getByRole('button', { name: 'Filter' }));
    expect(act).toHaveBeenCalledTimes(1);
  });

  it('lets a long title wrap at 200% text beside its action', async () => {
    await renderKit(
      <Header title="Personal records this month" action="Filter" onAction={jest.fn()} />,
      { fontScale: 2 },
    );
    expect(screen.getByText('Personal records this month').props.numberOfLines).toBeUndefined();
  });
});

describe('Icon', () => {
  it('hides a decorative icon from screen readers, and names a meaningful one as an image', async () => {
    const view = await renderKit(<Icon name="check" testID="icon" />);
    const decorative = screen.getByTestId('icon', { includeHiddenElements: true });
    expect(decorative.props.accessible).toBe(false);
    expect(decorative.props.accessibilityElementsHidden).toBe(true);
    view.unmount();
    await renderKit(<Icon name="cloud_off" label="Offline" />);
    expect(screen.getByRole('image', { name: 'Offline' })).toBeOnTheScreen();
  });

  it('draws 24 dp unless told, and does not grow with the text size', async () => {
    const small = await renderKit(<Icon name="check" />, { fontScale: 2 });
    expect(iconSizes()).toEqual([24]);
    small.unmount();
    await renderKit(<Icon name="check" size={32} />, { fontScale: 2 });
    expect(iconSizes()).toEqual([32]);
  });

  it('is drawn in the colour role it names, in each theme', async () => {
    for (const scheme of schemes) {
      const view = await renderKit(<Icon name="check" role="primary" testID="icon" />, { scheme });
      expect(
        flat(screen.getByTestId('icon', { includeHiddenElements: true }).props.style).color,
      ).toBe(themeFor(scheme).colors.primary);
      view.unmount();
    }
  });
});

describe('ShapeBadge', () => {
  const tones: readonly BadgeTone[] = ['accent', 'tonal', 'neutral', 'coach'];

  it.each(schemes.flatMap((scheme) => tones.map((tone) => [scheme, tone] as const)))(
    'draws its icon at 3:1 or better on its fill in the %s theme, %s tone',
    (scheme, tone) => {
      const { colors } = themeFor(scheme);
      const { fill, ink } = badgeColors[tone];
      expect(contrastRatio(colors[ink], colors[fill])).toBeGreaterThanOrEqual(3);
    },
  );

  it('draws the plain circle as a full radius, and an expressive shape from its asset', async () => {
    const view = await renderKit(<ShapeBadge icon="check" shape="circle" testID="badge" />);
    expect(
      flat(screen.getByTestId('badge', { includeHiddenElements: true }).props.style).borderRadius,
    ).toBe(9999);
    view.unmount();
    await renderKit(<ShapeBadge icon="check" shape="clover4" testID="badge" />);
    expect(
      flat(screen.getByTestId('badge', { includeHiddenElements: true }).props.style).borderRadius,
    ).toBe(0);
  });

  it('is 48 dp by default and half its size in icon', async () => {
    await renderKit(<ShapeBadge icon="check" testID="badge" />);
    const style = flat(screen.getByTestId('badge', { includeHiddenElements: true }).props.style);
    expect([style.width, style.height]).toEqual([48, 48]);
    expect(iconSizes()).toEqual([24]);
  });

  it('is decorative without a label, and an image with one', async () => {
    const view = await renderKit(<ShapeBadge icon="check" testID="badge" />);
    expect(screen.getByTestId('badge', { includeHiddenElements: true }).props.accessible).toBe(
      false,
    );
    view.unmount();
    await renderKit(<ShapeBadge icon="check" label="Logged" />);
    expect(screen.getByRole('image', { name: 'Logged' })).toBeOnTheScreen();
  });
});

describe('ProgressRing', () => {
  it('measures the share of a target, kept between 0 and 1', () => {
    expect(ringProportion(70, 140)).toBe(0.5);
    expect(ringProportion(300, 140)).toBe(1);
    expect(ringProportion(-5, 140)).toBe(0);
    expect(ringProportion(10, null)).toBe(0);
    expect(ringProportion(10, 0)).toBe(0);
    expect(ringProportion(Number.NaN, 140)).toBe(0);
    expect(ringProportion(70, 140, true)).toBe(0);
  });

  it('announces its figure with its target and unit, and its value to assistive tech', async () => {
    await renderKit(<ProgressRing value={96} target={140} label="Protein" unit="g" />);
    const ring = screen.getByRole('progressbar', { name: 'Protein: 96 / 140 g' });
    expect(ring).toHaveAccessibilityValue({ min: 0, max: 140, now: 96 });
  });

  it('says only the figure when there is no target, and holds an empty ring while data is partial', async () => {
    const view = await renderKit(
      <ProgressRing value={96} target={null} label="Protein" unit="g" />,
    );
    expect(screen.getByRole('progressbar', { name: 'Protein: 96 g' })).toHaveAccessibilityValue({
      text: '96 g',
    });
    view.unmount();
    await renderKit(<ProgressRing value={96} target={140} label="Protein" unit="g" incomplete />);
    expect(screen.getByRole('progressbar')).toHaveAccessibilityValue({ text: '96 / 140 g' });
    expect(screen.getByTestId('ring-arc').props.strokeDasharray[0]).toBe('0');
  });

  it('keeps the ring’s size and shows the figure in the middle at 200% text', async () => {
    await renderKit(<ProgressRing value={96} target={140} label="Protein" />, { fontScale: 2 });
    expect(screen.getByText('96')).toBeVisible();
    expect(screen.getByText('Protein')).toBeVisible();
  });
});

describe('Field', () => {
  it('labels its input for a screen reader, and shows the label as text', async () => {
    await renderKit(<Field label="Body weight" />);
    expect(screen.getByLabelText('Body weight')).toBeOnTheScreen();
    expect(screen.getByText('Body weight')).toBeVisible();
  });

  it('shows an error in words, announced politely, and marks the input’s border', async () => {
    await renderKit(<Field label="Body weight" error="Enter a weight" />);
    const error = screen.getByText('Enter a weight');
    expect(error.props.accessibilityLiveRegion).toBe('polite');
    expect(flat(screen.getByLabelText('Body weight').props.style).borderColor).toBe(
      themeFor('dark').colors.error,
    );
  });

  it('shows no error text when there is none', async () => {
    await renderKit(<Field label="Body weight" />);
    expect(screen.queryByText('Enter a weight')).toBeNull();
    expect(flat(screen.getByLabelText('Body weight').props.style).borderColor).toBe(
      themeFor('dark').colors.outline,
    );
  });

  it('is at least 56 dp tall to touch, and grows with 200% text', async () => {
    await renderKit(<Field label="Body weight" />, { fontScale: 2 });
    const style = flat(screen.getByLabelText('Body weight').props.style);
    expect(Number(style.minHeight)).toBeGreaterThanOrEqual(56);
    expect(style.height).toBeUndefined();
  });
});

describe('Screen', () => {
  it('holds its content in a scrolling column that never exceeds the content width', async () => {
    await renderKit(
      <Screen>
        <Text>Today</Text>
      </Screen>,
    );
    expect(screen.getByText('Today')).toBeOnTheScreen();
    const columns = screen.UNSAFE_root.findAll((node) => flat(node.props.style).maxWidth === 640);
    expect(columns.length).toBeGreaterThan(0);
  });
});
