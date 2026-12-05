/**
 * The component kit's shared contract (DS-4 boxes 1 and 3). Every component exported from `src/ui`
 * is listed in `kit-cases.tsx` and checked here, in both colour schemes, for:
 *   - its screen-reader role and label;
 *   - touch targets of at least 48 dp on everything pressable;
 *   - 200% text: body-size text doubles, nothing truncates, no box holding text has a fixed height;
 *   - Reduce Motion: nothing is scheduled to move, before or during a press.
 * State-by-state behaviour is in each component's own test file.
 */
import { fireEvent, screen } from '@testing-library/react-native';
import type { ReactTestInstance } from 'react-test-renderer';
import { fontScaling, iconFontFile } from '@/theme/tokens';
import { scheduled } from '@/motion/__tests__/reanimated-fake';
import * as kit from '../index';
import { kitCases } from './kit-cases';
import { flat, renderKit, schemes, textStyles } from './kit-harness';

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
jest.mock('expo-router', () => ({
  useRouter: () => ({ canGoBack: () => true, back: jest.fn(), replace: jest.fn() }),
}));
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual('react-native-safe-area-context/jest/mock').default,
);

const MIN_TARGET = 48;

function isHost(node: ReactTestInstance, type: string) {
  return typeof node.type === 'string' && node.type === type;
}

/** Host elements that take touches, found by the accessibility role the case names. */
function pressables(role: string): ReactTestInstance[] {
  return screen.UNSAFE_root.findAll(
    (node) =>
      typeof node.type === 'string' &&
      node.props.accessibilityRole === role &&
      (typeof node.props.onClick === 'function' ||
        typeof node.props.onResponderGrant === 'function'),
  );
}

function wordTexts() {
  return textStyles().filter((style) => style.fontFamily !== iconFontFile);
}

describe('every kit component is in the contract', () => {
  it('lists each component src/ui exports, so a new component cannot skip the contract', () => {
    const exported = Object.entries(kit)
      .filter(([name, value]) => typeof value === 'function' && /^[A-Z]/.test(name))
      .map(([name]) => name)
      .sort();
    expect(exported.length).toBeGreaterThan(0);
    expect([...new Set(kitCases.map((entry) => entry.component))].sort()).toEqual(exported);
  });
});

describe.each(kitCases.map((entry) => [entry.name, entry] as const))('%s', (_, entry) => {
  it.each(schemes)('announces its role and label (%s)', async (scheme) => {
    await renderKit(entry.render(), { scheme });
    for (const { role, label } of entry.announces) {
      expect(screen.getAllByRole(role, { name: label }).length).toBeGreaterThan(0);
    }
    for (const testID of entry.hidden ?? []) {
      expect(screen.queryByTestId(testID, { includeHiddenElements: false })).toBeNull();
    }
  });

  it('gives every pressable part a touch target of at least 48 dp', async () => {
    await renderKit(entry.render());
    const roles = [...new Set(entry.announces.filter((a) => a.pressable).map((a) => a.role))];
    const found = roles.flatMap((role) => pressables(role));
    for (const node of found) {
      const style = flat(node.props.style);
      const height = Number(style.minHeight ?? style.height ?? 0);
      const width = Number(style.minWidth ?? style.width ?? 0);
      const stretches = style.alignSelf === 'stretch' || style.flex === 1 || style.flexGrow === 1;
      expect(height).toBeGreaterThanOrEqual(MIN_TARGET);
      if (!stretches) expect(width).toBeGreaterThanOrEqual(MIN_TARGET);
    }
    if (entry.announces.some((a) => a.pressable)) expect(found.length).toBeGreaterThan(0);
  });

  it('grows its text at 200% without truncating it or fixing the height of a box that holds it', async () => {
    const at = async (fontScale: number) => {
      const view = await renderKit(entry.render(), { fontScale });
      const sizes = wordTexts().map((style) => Number(style.fontSize));
      view.unmount();
      return sizes;
    };
    const normal = await at(1);
    const large = await at(2);
    expect(large).toHaveLength(normal.length);
    large.forEach((size, i) => {
      const base = normal[i] ?? 0;
      if (base <= fontScaling.fullScaleMaxSize) expect(size).toBeCloseTo(base * 2, 0);
      else expect(size).toBeGreaterThanOrEqual(base);
    });

    await renderKit(entry.render(), { fontScale: 2 });
    const texts = screen.UNSAFE_root.findAll(
      (node) => isHost(node, 'Text') && flat(node.props.style).fontFamily !== iconFontFile,
    );
    for (const text of texts) {
      expect(text.props.numberOfLines ?? 0).toBe(0);
      for (let box = text.parent; box; box = box.parent) {
        if (isHost(box, 'View')) expect(flat(box.props.style).height).toBeUndefined();
      }
    }
  });

  it('with Reduce Motion on, schedules no movement, even when pressed', async () => {
    await renderKit(entry.render(), { reduced: true });
    for (const role of entry.announces.filter((a) => a.pressable).map((a) => a.role)) {
      for (const node of pressables(role)) {
        fireEvent(node, 'pressIn');
        fireEvent(node, 'pressOut');
      }
    }
    expect(scheduled).toEqual([]);
  });
});
