/**
 * The Android widgets through the library's own tree builder, so a prop it cannot convert fails here and not on a phone.
 * Only the native module is faked.
 */
import {
  buildWidgetTree,
  type WidgetTree,
} from 'react-native-android-widget/src/api/build-widget-tree';
import { renderWidget } from '../android/render';
import { ringSvg } from '../android/ring';
import { HOME_WIDGET, LOCK_WIDGET } from '../links';
import { widgetTaskHandler } from '../task-handler';
import type { WidgetSnapshot } from '../snapshot';
import { readSnapshot } from '../store';
import { NOW, TODAY, USER, ZONE } from './fixtures';

jest.mock('react-native-android-widget', () => ({
  FlexWidget: jest.requireActual('react-native-android-widget/src/widgets/FlexWidget').FlexWidget,
  TextWidget: jest.requireActual('react-native-android-widget/src/widgets/TextWidget').TextWidget,
  SvgWidget: jest.requireActual('react-native-android-widget/src/widgets/SvgWidget').SvgWidget,
  OverlapWidget: jest.requireActual('react-native-android-widget/src/widgets/OverlapWidget')
    .OverlapWidget,
}));
jest.mock('../store', () => ({ readSnapshot: jest.fn() }));

const snapshot: WidgetSnapshot = {
  version: 1,
  userId: USER,
  date: TODAY,
  timezone: ZONE,
  locale: 'en',
  asOf: NOW.toISOString(),
  workout: { state: 'planned', name: 'Leg day', exercises: 3 },
  protein: { grams: 86, target: 140, incomplete: false },
  lockDetails: false,
};
const size = { width: 320, height: 150 };

interface Props {
  text?: string;
  clickAction?: string;
  clickActionData?: { uri?: string };
  accessibilityLabel?: string;
  fontFamily?: string;
  svgString?: string;
  backgroundColor?: string;
}
const nodes = (tree: WidgetTree): WidgetTree[] => [tree, ...(tree.children ?? []).flatMap(nodes)];
const props = (tree: WidgetTree) => nodes(tree).map((node) => node.props as Props);
const texts = (tree: WidgetTree) => props(tree).flatMap((p) => (p.text ? [p.text] : []));
const links = (tree: WidgetTree) =>
  props(tree).flatMap((p) => (p.clickAction === 'OPEN_URI' ? [p.clickActionData?.uri] : []));
/** Everything a person or a screen reader could get from the widget. */
const exposed = (tree: WidgetTree) =>
  JSON.stringify(props(tree).map((p) => [p.text, p.accessibilityLabel, p.svgString]));

const draw = (
  name: string,
  over: Partial<WidgetSnapshot> | null = {},
  now = NOW,
  dimensions = size,
) => {
  const both = renderWidget(
    name,
    over === null ? null : { ...snapshot, ...over },
    now,
    dimensions,
    'en',
  );
  return { light: buildWidgetTree(both.light), dark: buildWidgetTree(both.dark) };
};

describe('home widget', () => {
  it('draws the workout, the protein and the time of both', () => {
    const { light } = draw(HOME_WIDGET);
    expect(texts(light)).toEqual(
      expect.arrayContaining([
        'Planned',
        'Leg day',
        '3 exercises',
        '86 g',
        'Protein',
        'of 140 g',
        'Thu 24 Dec',
        'As of 9:40 pm',
      ]),
    );
  });

  it('opens Train from the workout, Food from protein and Today from the rest', () => {
    expect(links(draw(HOME_WIDGET).light)).toEqual([
      'fitlog://today',
      'fitlog://train',
      'fitlog://food',
    ]);
  });

  it('carries the whole widget as one spoken sentence', () => {
    const root = draw(HOME_WIDGET).light.props as Props;
    expect(root.accessibilityLabel).toContain('Leg day');
    expect(root.accessibilityLabel).toContain('As of 9:40 pm');
  });

  it('draws a dark tree with the dark theme colours', () => {
    const { light, dark } = draw(HOME_WIDGET);
    expect(texts(dark)).toEqual(texts(light));
    expect((dark.props as Props).backgroundColor).not.toBe((light.props as Props).backgroundColor);
  });

  it('draws one panel when the other could not be read', () => {
    const noProtein = texts(draw(HOME_WIDGET, { protein: null }).light);
    expect(noProtein).toContain('Leg day');
    expect(noProtein).not.toContain('86 g');
    const noWorkout = texts(draw(HOME_WIDGET, { workout: null }).light);
    expect(noWorkout).toContain('86 g');
    expect(noWorkout).not.toContain('Leg day');
  });

  it('keeps one line per panel when it is short', () => {
    const { light } = draw(
      HOME_WIDGET,
      { protein: { grams: null, target: null, incomplete: false } },
      NOW,
      { width: 320, height: 110 },
    );
    expect(texts(light)).toEqual(expect.arrayContaining(['—', 'Protein']));
    expect(texts(light)).not.toContain('Nothing logged');
  });

  const partial = { protein: { grams: 42, target: 150, incomplete: true } };
  const rings = (tree: WidgetTree) => props(tree).filter((p) => p.svgString !== undefined);

  it.each([
    [200, 150],
    [320, 110],
    [250, 180],
  ])('marks a partial protein total as a floor at %i x %i', (width, height) => {
    const { light } = draw(HOME_WIDGET, partial, NOW, { width, height });
    expect(texts(light)).toContain('≥42 g');
    expect(texts(light)).not.toContain('42 g');
    // A ring would draw a share the app does not know.
    expect(rings(light)).toEqual([]);
  });

  // The sizes a OnePlus launcher gave the 4 x 2 widget, and the declared minimum (110dp high).
  it.each([
    [200, 150],
    [260, 150],
    [320, 150],
    [320, 200],
  ])('keeps the ring inside its panel at %i x %i', (width, height) => {
    const { light } = draw(HOME_WIDGET, {}, NOW, { width, height });
    const [ring] = rings(light);
    const size = Number(/width="(\d+)"/.exec(ring!.svgString!)![1]);
    const panel = (width - 26) * 0.4 - 12;
    expect(size).toBeGreaterThanOrEqual(48);
    expect(size).toBeLessThanOrEqual(panel);
    expect(size).toBeLessThanOrEqual(height - 42 - 12 - 32);
  });

  // The library turns flex into a weight over the space the words leave, so a long line would take the other panel's
  // room (seen on a OnePlus: the ring was cut off). Each panel is given its width.
  it.each([[203], [260], [320]])(
    'gives each panel its own share of a widget %idp wide',
    (width) => {
      const { light } = draw(HOME_WIDGET, {}, NOW, { width, height: 146 });
      const widthOf = (uri: string) =>
        (props(light).find((p) => p.clickActionData?.uri === uri) as { width?: number }).width!;
      const [train, food] = [widthOf('fitlog://train'), widthOf('fitlog://food')];
      expect(train + food + 6).toBe(width - 20);
      expect(food).toBe(Math.floor((width - 26) * 0.4));
    },
  );

  it('drops the ring, never the figure or its date, at the smallest size', () => {
    const { light } = draw(HOME_WIDGET, {}, NOW, { width: 180, height: 110 });
    expect(rings(light)).toEqual([]);
    expect(texts(light)).toEqual(
      expect.arrayContaining(['86 g', 'Protein', 'of 140 g', 'Thu 24 Dec', 'As of 9:40 pm']),
    );
  });

  it('uses the Devanagari fonts for a Hindi member', () => {
    const fonts = props(draw(HOME_WIDGET, { locale: 'hi' }).light).flatMap((p) =>
      p.fontFamily ? [p.fontFamily] : [],
    );
    expect(fonts.length).toBeGreaterThan(0);
    expect(fonts.every((font) => font.startsWith('NotoSansDevanagari'))).toBe(true);
  });

  it('shows no figure from the day before', () => {
    const { light, dark } = draw(HOME_WIDGET, {}, new Date('2026-12-25T06:00:00+05:30'));
    for (const tree of [light, dark]) {
      expect(exposed(tree)).not.toMatch(/Leg day|86 g|140 g/);
      expect(texts(tree)).toContain('A new day');
      expect(texts(tree)).toContain('Last updated Thu 24 Dec, 9:40 pm');
      expect(links(tree)).toEqual(['fitlog://today']);
    }
  });

  it('asks to be opened when nothing is saved', () => {
    expect(texts(draw(HOME_WIDGET, null).light)).toContain('Open FitLog to set up');
  });
});

describe('lock widget', () => {
  it('by default gives away nothing, in either scheme or to a screen reader', () => {
    const { light, dark } = draw(LOCK_WIDGET);
    for (const tree of [light, dark]) {
      expect(exposed(tree)).not.toMatch(/Leg day|86|140|9:40|Dec/);
      expect(texts(tree)).toContain('Tap to see today');
      expect(links(tree)).toEqual(['fitlog://today']);
    }
  });

  it('marks a partial total as a floor, and names it where there is room', () => {
    const partial = { lockDetails: true, protein: { grams: 42, target: 150, incomplete: true } };
    expect(texts(draw(LOCK_WIDGET, partial, NOW, { width: 320, height: 50 }).light)).toContain(
      'Protein ≥42 g',
    );
    expect(texts(draw(LOCK_WIDGET, partial, NOW, { width: 180, height: 50 }).light)).toContain(
      '≥42 g',
    );
  });

  // The library turns `space-between` into a weighted spacer, which shares the shortfall with a long name and pushes
  // the figure off the row.
  it('lets only the name give way to a long name, never the figure', () => {
    const { light } = draw(LOCK_WIDGET, { lockDetails: true }, NOW, { width: 180, height: 50 });
    // The innermost node whose child holds the figure: the row the two share.
    const row = nodes(light)
      .filter((node) => (node.children ?? []).some((child) => texts(child).includes('86 g')))
      .at(-1)!;
    const weighted = row.children!.filter((child) => (child.props as { weight?: number }).weight);
    expect(row.children).toHaveLength(2);
    expect(weighted).toHaveLength(1);
    expect(texts(weighted[0]!)).toContain('Leg day');
  });

  it('shows the figures and their time once chosen', () => {
    const { light } = draw(LOCK_WIDGET, { lockDetails: true });
    expect(texts(light)).toEqual(
      expect.arrayContaining(['Leg day', 'Protein 86 g', 'Thu 24 Dec · As of 9:40 pm']),
    );
  });
});

describe('ringSvg', () => {
  it('draws no arc when the share is unknown or nothing', () => {
    for (const ratio of [null, 0]) expect(ringSvg(80, ratio, '#111', '#222')).not.toContain('#222');
  });

  it('draws the arc for the share, never past a full turn', () => {
    const half = ringSvg(80, 0.5, '#111', '#222');
    expect(half).toContain('#222');
    const dash = (svg: string) => Number(/stroke-dasharray="([\d.]+)/.exec(svg)?.[1]);
    expect(dash(ringSvg(80, 2, '#111', '#222'))).toBeCloseTo(dash(half) * 2);
  });
});

describe('widgetTaskHandler (drawn with the app closed)', () => {
  const info = { widgetName: HOME_WIDGET, widgetId: 1, width: 320, height: 150 };
  const run = async (action: string, now = NOW) => {
    const render = jest.fn();
    await widgetTaskHandler(
      { widgetAction: action, widgetInfo: info, renderWidget: render } as never,
      () => now,
    );
    return render;
  };

  beforeEach(() => jest.mocked(readSnapshot).mockResolvedValue(snapshot));

  it('draws the lock widget private by default, with the app closed too', async () => {
    const render = jest.fn();
    await widgetTaskHandler(
      {
        widgetAction: 'WIDGET_UPDATE',
        widgetInfo: { ...info, widgetName: LOCK_WIDGET },
        renderWidget: render,
      } as never,
      () => NOW,
    );
    const tree = buildWidgetTree(render.mock.calls[0]![0].light);
    expect(texts(tree)).toContain('Tap to see today');
    expect(exposed(tree)).not.toMatch(/Leg day|86|140/);
  });

  it.each(['WIDGET_ADDED', 'WIDGET_UPDATE', 'WIDGET_RESIZED'])(
    'draws the saved snapshot on %s',
    async (action) => {
      const render = await run(action);
      expect(texts(buildWidgetTree(render.mock.calls[0]![0].light))).toContain('Leg day');
    },
  );

  it('drops yesterday’s figures when Android redraws after midnight', async () => {
    const render = await run('WIDGET_UPDATE', new Date('2026-12-25T00:10:00+05:30'));
    const tree = buildWidgetTree(render.mock.calls[0]![0].light);
    expect(texts(tree)).toContain('A new day');
    expect(exposed(tree)).not.toContain('Leg day');
  });

  it('draws nothing for a removed widget', async () => {
    expect(await run('WIDGET_DELETED')).not.toHaveBeenCalled();
  });
});
