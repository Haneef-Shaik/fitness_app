/** AP-4: the diagram, its text equivalent, and colours that can be told apart in both schemes. */
import { screen } from '@testing-library/react-native';
import { Path } from 'react-native-svg';
import { setCurrentLocale } from '@/lib/i18n';
import { contrastRatio } from '@/theme/contrast';
import momentum from '@/theme/themes/momentum.json';
import { renderKit } from '@/ui/__tests__/kit-harness';
import { BodyMap, regionPaint } from '../BodyMap';
import { roleMap } from '../body-map-model';
import { roleText, volumeText } from '../body-map-text';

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

const legend = [
  { level: 3 as const, text: 'Main' },
  { level: 1 as const, text: 'Also worked' },
];
const map = (primary: string[], secondary: string[] = []) => (
  <BodyMap
    data={roleMap(primary, secondary)}
    label={roleText(primary, secondary, roleMap(primary, secondary).undrawn)}
    legend={legend}
  />
);

afterEach(() => setCurrentLocale('en'));

describe('BodyMap', () => {
  it('is one image whose label names the muscles and their roles', async () => {
    await renderKit(map(['Chest'], ['Triceps', 'Front delts']));
    const image = screen.getByRole('image');
    expect(image.props.accessibilityLabel).toBe(
      'Muscle map. Main muscles: Chest. Also worked: Triceps, Front delts.',
    );
    expect(image.props.accessible).toBe(true);
    expect(screen.getAllByRole('image')).toHaveLength(1);
  });

  it('draws both views and marks only the lit outlines with their strength', async () => {
    await renderKit(map(['Chest'], ['Triceps']));
    expect(screen.getByTestId('body-map-front:chest-lit-3')).toBeTruthy();
    expect(screen.getByTestId('body-map-back:triceps-lit-1')).toBeTruthy();
    expect(screen.getByTestId('body-map-front:biceps')).toBeTruthy();
    expect(screen.queryByTestId(/body-map-front:biceps-lit/)).toBeNull();
    expect(screen.getByText('Front')).toBeTruthy();
    expect(screen.getByText('Back')).toBeTruthy();
  });

  it('paints an overlay only while it is lit', async () => {
    const view = await renderKit(map(['Chest']));
    expect(screen.queryByTestId(/frontDeltoid/)).toBeNull();
    view.unmount();
    await renderKit(map(['Front delts']));
    expect(screen.getByTestId('body-map-front:frontDeltoid-lit-3')).toBeTruthy();
  });

  it('paints each outline by its strength, an overlay above its host on an opaque backing', async () => {
    await renderKit(map(['Side delts'], ['Front delts']));
    const paths = screen.UNSAFE_getAllByType(Path).map((node) => node.props);
    const at = (testID: string) => paths.findIndex((p) => p.testID === testID);
    const host = at('body-map-front:deltoids-lit-3');
    const overlay = at('body-map-front:frontDeltoid-lit-1');
    const rest = paths[at('body-map-front:chest')]!;
    expect(paths[host]!.fillOpacity).toBe(1);
    expect(paths[overlay]!.fillOpacity).toBe(0.4);
    expect(paths[host]!.fill).toBe(paths[overlay]!.fill);
    expect(paths[host]!.fill).not.toBe(rest.fill);
    expect(overlay).toBeGreaterThan(host);
    // Directly under the faint overlay: the body's own colour, so the strong host does not show through.
    expect(paths[overlay - 1]).toMatchObject({
      d: paths[overlay]!.d,
      fill: rest.fill,
      fillOpacity: 1,
    });
  });

  it('shows the key for the colours', async () => {
    await renderKit(map(['Chest'], ['Triceps']));
    expect(screen.getByText('Main')).toBeTruthy();
    expect(screen.getByText('Also worked')).toBeTruthy();
  });

  it('says a muscle it cannot draw, on screen and in the label', async () => {
    await renderKit(map(['Chest', 'Grip']));
    expect(screen.getByText('Not drawn on the diagram: Grip.')).toBeTruthy();
    expect(screen.getByRole('image').props.accessibilityLabel).toContain(
      'Not drawn on the diagram: Grip.',
    );
  });

  it('with nothing to light it says so in words instead of drawing a blank body', async () => {
    await renderKit(map(['Grip']));
    expect(screen.queryByRole('image')).toBeNull();
    expect(screen.queryByTestId(/body-map-front/)).toBeNull();
    expect(screen.getByText('Not drawn on the diagram: Grip.')).toBeTruthy();
  });

  it('speaks Hindi around the muscle names', () => {
    setCurrentLocale('hi');
    expect(roleText(['Chest'], ['Triceps'], [])).toBe(
      'मांसपेशी नक्शा। मुख्य मांसपेशियाँ: Chest। साथ में काम करने वाली: Triceps।',
    );
    expect(volumeText([{ muscle: 'Chest', workingSets: 2 }], [])).toBe(
      'वर्किंग सेट का मांसपेशी नक्शा। Chest: 2 वर्किंग सेट।',
    );
  });

  it('gives each muscle’s working sets as text for a period', () => {
    expect(
      volumeText(
        [
          { muscle: 'Chest', workingSets: 3 },
          { muscle: 'Back', workingSets: 1 },
          { muscle: 'Legs', workingSets: 0 },
        ],
        [],
      ),
    ).toBe('Muscle map of working sets. Chest: 3 working sets. Back: 1 working set.');
  });
});

/** The colour of `over` painted at `opacity` on `under`. */
function blend(over: string, under: string, opacity: number): string {
  const channel = (hex: string, i: number) => Number.parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
  return `#${[0, 1, 2]
    .map((i) =>
      Math.round(channel(over, i) * opacity + channel(under, i) * (1 - opacity))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;
}

describe.each(['light', 'dark'] as const)('body map colours, %s', (scheme) => {
  const colors = momentum.colors[scheme];
  // A lit region is painted over an opaque backing of the unlit body colour.
  const shown = (level: 0 | 1 | 2 | 3) => {
    const paint = regionPaint(level, colors);
    return blend(paint.fill, colors.surfaceHighest, paint.fillOpacity);
  };

  it('outlines the unlit body and every lit region at 3:1 or more against what is around it', () => {
    const rest = regionPaint(0, colors);
    expect(contrastRatio(rest.stroke, colors.surfaceContainer)).toBeGreaterThanOrEqual(3);
    for (const level of [1, 2, 3] as const) {
      const paint = regionPaint(level, colors);
      expect(contrastRatio(paint.stroke, colors.surfaceContainer)).toBeGreaterThanOrEqual(3);
      expect(contrastRatio(paint.stroke, shown(0))).toBeGreaterThanOrEqual(3);
    }
  });

  it('keeps the strongest fill at 3:1 against the unlit body', () => {
    expect(contrastRatio(shown(3), shown(0))).toBeGreaterThanOrEqual(3);
  });

  it('keeps every step of strength apart from the one below it', () => {
    for (const level of [1, 2, 3] as const)
      expect(contrastRatio(shown(level), shown((level - 1) as 0 | 1 | 2))).toBeGreaterThanOrEqual(
        1.3,
      );
  });
});
