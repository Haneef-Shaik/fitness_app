/**
 * The iOS widget on the Mac: the timeline it is given, and the layout the extension runs. No iPhone and no Xcode here,
 * so how WidgetKit draws it is OW-17.
 */
import { iosTimeline } from '../ios/timeline';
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
  props: Record<string, unknown> & { children?: unknown; modifiers?: { name: string; value: unknown }[] };
}

/** Runs the layout's serialized text the way the widget extension does, with stand-in components. */
function runLayout(source: string, props: unknown, environment: unknown): Node {
  const jsx = (type: string, attributes: object) => ({ type, props: attributes });
  const modifier = (name: string) => (value: unknown) => ({ name, value });
  // What the extension provides as globals. A reference to anything else (app code, a theme) throws here, as it
  // would on the phone.
  const scope: Record<string, unknown> = {
    ...Object.fromEntries(['HStack', 'Image', 'Link', 'Spacer', 'Text', 'VStack'].map((n) => [n, n])),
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
});
