/**
 * The iOS widget on the Mac: the timeline it is given, and the layout the extension runs. No iPhone and no Xcode here,
 * so how WidgetKit draws it is OW-17.
 */
import { iosTimeline, type IosWidgetProps } from '../ios/timeline';
import type { WidgetSnapshot } from '../snapshot';
import { NOW, TODAY, USER, ZONE } from './fixtures';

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

describe('iosTimeline', () => {
  it('drops the figures at the member’s midnight without the app running', () => {
    const [now, midnight, ...more] = iosTimeline(snapshot, NOW, 'en');
    expect(more).toEqual([]);
    expect(now?.date).toEqual(NOW);
    expect(now?.props.home.kind).toBe('figures');
    expect(midnight?.date.toISOString()).toBe('2026-12-24T18:30:00.000Z');
    expect(midnight?.props.home.kind).toBe('stale');
    expect(JSON.stringify(midnight?.props)).not.toMatch(/Leg day|86 g/);
  });

  it('gives the lock screen no figure unless the member chose to', () => {
    const [entry] = iosTimeline(snapshot, NOW, 'en');
    expect(entry?.props.lock.kind).toBe('private');
    expect(JSON.stringify(entry?.props.lock)).not.toMatch(/Leg day|86|140/);
    const [chosen] = iosTimeline({ ...snapshot, lockDetails: true }, NOW, 'en');
    expect(chosen?.props.lock.kind).toBe('figures');
  });

  // Cairo's clocks jump from 00:00 to 01:00 on 24 April 2026: the day has no midnight.
  it('still ends the day on the eve of a skipped midnight', () => {
    const eve = new Date('2026-04-23T18:00:00+02:00');
    const [, end] = iosTimeline(
      { ...snapshot, date: '2026-04-23', timezone: 'Africa/Cairo', asOf: eve.toISOString() },
      eve,
      'en',
    );
    expect(end?.date.toISOString()).toBe('2026-04-23T22:00:00.000Z');
    expect(end?.props.home.kind).toBe('stale');
  });

  // The extension cannot import the theme, so the sizes travel with the words. Each role gets a size of its own
  // here: a number typed into the timeline, or another role of the same size, cannot pass for the right one.
  it('takes each type size from its own role in the theme’s scale', () => {
    const tokens = jest.requireActual<typeof import('@/theme/tokens')>('@/theme/tokens');
    const roles = Object.keys(tokens.typeScale);
    const marked = (role: keyof typeof tokens.typeScale) => 200 + roles.indexOf(role);
    let isolated: typeof iosTimeline = iosTimeline;
    jest.isolateModules(() => {
      jest.doMock('@/theme/tokens', () => ({
        ...tokens,
        typeScale: Object.fromEntries(
          Object.entries(tokens.typeScale).map(([role, token], index) => [
            role,
            { ...token, fontSize: 200 + index },
          ]),
        ),
      }));
      isolated =
        jest.requireActual<typeof import('../ios/timeline')>('../ios/timeline').iosTimeline;
      jest.dontMock('@/theme/tokens');
    });
    const sizes = {
      title: marked('titleMedium'),
      body: marked('bodySmall'),
      label: marked('labelSmall'),
      workout: marked('titleMedium'),
      lockWorkout: marked('titleSmall'),
      amount: marked('numberSmall'),
      lockAmount: marked('numberXS'),
    };
    expect(isolated(snapshot, NOW, 'en').map((entry) => entry.props.sizes)).toEqual([sizes, sizes]);
  });

  it('has one entry when there is nothing saved or it is already old', () => {
    expect(iosTimeline(null, NOW, 'en')).toHaveLength(1);
    const later = new Date('2026-12-26T09:00:00+05:30');
    const entries = iosTimeline(snapshot, later, 'en');
    expect(entries).toHaveLength(1);
    expect(entries[0]?.props.home.kind).toBe('stale');
  });
});

interface Node {
  type: string;
  props: Record<string, unknown> & {
    children?: unknown;
    modifiers?: { name: string; value: unknown }[];
  };
}

/** Runs the layout's serialized text the way the widget extension does, with stand-in components. */
function runLayout(source: string, props: unknown, environment: unknown): Node {
  const jsx = (type: string, attributes: object) => ({ type, props: attributes });
  const modifier = (name: string) => (value: unknown) => ({ name, value });
  // What the extension provides as globals. A reference to anything else (app code, a theme) throws here, as it
  // would on the phone.
  const scope: Record<string, unknown> = {
    ...Object.fromEntries(
      ['HStack', 'Image', 'Link', 'Spacer', 'Text', 'VStack'].map((n) => [n, n]),
    ),
    ...Object.fromEntries(
      [
        'containerBackground',
        'font',
        'foregroundStyle',
        'lineLimit',
        'privacySensitive',
        'widgetURL',
      ].map((n) => [n, modifier(n)]),
    ),
  };
  // Under coverage the serialized text carries the instrumenter's counters; they count nothing here.
  const sink = (): unknown =>
    new Proxy(() => undefined, {
      get: (_target, key) => (key === Symbol.toPrimitive ? () => 0 : sink()),
      set: () => true,
    });
  for (const name of new Set(source.match(/\bcov_[A-Za-z0-9_$]+/g) ?? [])) scope[name] = sink;
  for (const name of new Set(source.match(/\b_[A-Za-z0-9$_]*[Jj]sx[A-Za-z0-9$_]*/g) ?? []))
    scope[name] = /Runtime/.test(name) ? { jsx, jsxs: jsx, Fragment: 'Fragment' } : jsx;
  const layout = new Function(...Object.keys(scope), `return (${source});`)(
    ...Object.values(scope),
  ) as (p: unknown, e: unknown) => Node;
  return layout(props, environment);
}

describe('the iOS layout', () => {
  // Babel's 'widget' directive turns the function into its source text.
  const source = jest.requireActual<{ fitLogWidgetLayout: unknown }>('../ios/FitLogWidget')
    .fitLogWidgetLayout as string;

  const walk = (node: unknown): Node[] => {
    if (Array.isArray(node)) return node.flatMap(walk);
    if (!node || typeof node !== 'object') return [];
    const element = node as Node;
    return [element, ...walk(element.props.children)];
  };
  // Sizes no theme has: a size written into the layout cannot pass for one of them.
  const marked: IosWidgetProps['sizes'] = {
    title: 101,
    body: 102,
    label: 103,
    workout: 104,
    lockWorkout: 105,
    amount: 106,
    lockAmount: 107,
  };
  const sizesDrawn = (
    widgetFamily: string,
    over: Partial<WidgetSnapshot> = {},
    later?: 'midnight',
  ) => {
    const [now, midnight] = iosTimeline({ ...snapshot, ...over }, NOW, 'en');
    const { props } = later ? midnight! : now!;
    const nodes = walk(
      runLayout(source, { ...props, sizes: marked }, { widgetFamily, colorScheme: 'light' }),
    );
    return Object.fromEntries(
      nodes
        .filter((n) => n.type === 'Text')
        .map((n) => [
          String(n.props.children),
          (n.props.modifiers?.find((m) => m.name === 'font')?.value as { size: number }).size,
        ]),
    );
  };

  it.each(['systemSmall', 'systemMedium'])(
    'sets every line on %s in a size it was given',
    (family) => {
      const protein = { grams: 42, target: 150, incomplete: true };
      const drawn = sizesDrawn(family, { protein });
      expect(drawn).toStrictEqual({
        Planned: marked.label,
        'Leg day': marked.workout,
        '3 exercises': marked.body,
        '≥42 g': marked.amount,
        'Protein of 150 g': marked.label,
        'At least; some food has no protein': marked.label,
        'Thu 24 Dec · As of 9:40 pm': marked.label,
      });
    },
  );

  it('sets the lock screen’s lines in the sizes it was given', () => {
    expect(sizesDrawn('accessoryRectangular', { lockDetails: true })).toStrictEqual({
      Planned: marked.label,
      'Leg day': marked.lockWorkout,
      '86 g': marked.lockAmount,
      'Protein of 140 g': marked.label,
      'Thu 24 Dec · As of 9:40 pm': marked.label,
    });
  });

  it('sets a notice in the sizes it was given', () => {
    expect(Object.values(sizesDrawn('accessoryRectangular'))).toEqual([marked.title, marked.body]);
    expect(Object.values(sizesDrawn('systemSmall', {}, 'midnight'))).toEqual([
      marked.title,
      marked.body,
      marked.label,
    ]);
  });

  const draw = (widgetFamily: string, over: Partial<WidgetSnapshot> = {}) => {
    const [entry] = iosTimeline({ ...snapshot, ...over }, NOW, 'en');
    return walk(runLayout(source, entry!.props, { widgetFamily, colorScheme: 'light' }));
  };
  const words = (nodes: Node[]) =>
    nodes.flatMap((n) => (typeof n.props.children === 'string' ? [n.props.children] : []));
  const links = (nodes: Node[]) =>
    nodes.flatMap((n) => [
      ...(n.props.modifiers ?? []).flatMap((m) => (m.name === 'widgetURL' ? [m.value] : [])),
      ...(typeof n.props.destination === 'string' ? [n.props.destination] : []),
    ]);

  it('is sent to the extension as text', () => {
    expect(typeof source).toBe('string');
  });

  it('draws the figures with their time on the home screen, and links to Train and Food', () => {
    const nodes = draw('systemMedium');
    expect(words(nodes)).toEqual(
      expect.arrayContaining(['Leg day', '86 g', 'Protein of 140 g', 'Thu 24 Dec · As of 9:40 pm']),
    );
    expect(links(nodes)).toEqual(['fitlog://today', 'fitlog://train', 'fitlog://food']);
  });

  it('keeps the lock screen private until chosen', () => {
    const hidden = draw('accessoryRectangular');
    expect(JSON.stringify(hidden)).not.toMatch(/Leg day|86 g/);
    expect(words(hidden)).toContain('Tap to see today');
    expect(links(hidden)).toEqual(['fitlog://today']);
    expect(words(draw('accessoryRectangular', { lockDetails: true }))).toContain('Leg day');
  });

  const hidden = (nodes: Node[], text: string) =>
    nodes
      .find((n) => n.props.children === text)
      ?.props.modifiers?.find((m) => m.name === 'privacySensitive')?.value;

  it.each(['systemSmall', 'systemMedium'])(
    'marks every figure on %s for redaction on a locked phone until the member chooses to show them',
    (family) => {
      const texts = ['Planned', 'Leg day', '3 exercises', '86 g', 'Protein of 140 g'];
      const shut = draw(family);
      expect(texts.map((text) => hidden(shut, text))).toEqual(texts.map(() => true));
      const open = draw(family, { lockDetails: true });
      expect(texts.map((text) => hidden(open, text))).toEqual(texts.map(() => false));
    },
  );

  it('says a partial total is a floor on the lock screen', () => {
    const nodes = draw('accessoryRectangular', {
      lockDetails: true,
      protein: { grams: 42, target: 150, incomplete: true },
    });
    expect(words(nodes)).toContain('≥42 g');
  });

  it('draws the day after as a new day with no figure', () => {
    const [, midnight] = iosTimeline(snapshot, NOW, 'en');
    const nodes = walk(
      runLayout(source, midnight!.props, { widgetFamily: 'systemSmall', colorScheme: 'dark' }),
    );
    expect(words(nodes)).toContain('A new day');
    expect(JSON.stringify(nodes)).not.toMatch(/Leg day|86 g/);
  });
});
