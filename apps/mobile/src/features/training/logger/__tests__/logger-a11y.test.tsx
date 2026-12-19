/**
 * QA-3 box 2: the live logger at 200% text and with Reduce Motion, and what a screen reader is given (every control has a
 * role and a name, 48 dp to press). See docs/evidence/a11y-audit.md for what jest cannot show and the device notes.
 */
import { useSyncExternalStore } from 'react';
import { act, render, screen } from '@testing-library/react-native';
import { Keyboard, ScrollView, StyleSheet, TextInput, type KeyboardEvent } from 'react-native';
import { setCurrentLocale } from '@/lib/i18n';
import { fixedReducedMotionStore, ReducedMotionProvider } from '@/motion';
import { ThemeProvider } from '@/theme';
import { createPreferenceStore } from '@/theme/preference-store';
import { createTheme } from '@/theme/theme';
import { momentum } from '@/theme/themes/momentum';
import { exercise as bench, world } from '@/data/__tests__/outbox-world';
import { setFontScale } from '@/ui/__tests__/kit-harness';
import {
  pressablesWithoutRole,
  smallControls,
  textSizes,
  unnamedControls,
  controls,
} from '@/ui/__tests__/a11y-audit';
import { LoggerView, type LoggerNav } from '../LoggerView';

jest.mock('react-native-reanimated', () =>
  jest.requireActual('@/motion/__tests__/reanimated-fake'),
);
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: jest.fn(() => ({ width: 411, height: 914, scale: 2.625, fontScale: 1 })),
}));
jest.mock('expo-crypto', () => {
  let n = 9000;
  return { randomUUID: () => `00000000-0000-4000-8000-${String(n++).padStart(12, '0')}` };
});
jest.mock('expo-haptics', () => ({
  notificationAsync: jest.fn(async () => {}),
  impactAsync: jest.fn(async () => {}),
  performAndroidHapticsAsync: jest.fn(async () => {}),
  NotificationFeedbackType: { Success: 'success', Warning: 'warning', Error: 'error' },
  ImpactFeedbackStyle: {
    Light: 'light',
    Medium: 'medium',
    Heavy: 'heavy',
    Soft: 'soft',
    Rigid: 'rigid',
  },
  AndroidHaptics: { Confirm: 'confirm', Reject: 'reject' },
}));
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => {}),
}));
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual('react-native-safe-area-context/jest/mock').default,
);

type Store = ReturnType<ReturnType<typeof world>['open']>;
const nav = (): LoggerNav => ({
  back: jest.fn(),
  toSync: jest.fn(),
  toEditSet: jest.fn(),
  toAddExercise: jest.fn(),
  toPlates: jest.fn(),
  toToday: jest.fn(),
  toHistory: jest.fn(),
});
function Harness({ store, sessionId }: { store: Store; sessionId: string }) {
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  return (
    <LoggerView
      member={{ store, profile: store.profile, ...snapshot }}
      sessionId={sessionId}
      nav={nav()}
    />
  );
}
const offline = {
  load: async () => {
    throw new Error('Network request failed');
  },
  send: async () => {
    throw new Error('Network request failed');
  },
};

async function showLogger(fontScale: number, reduced: boolean) {
  const w = world({ start: Date.now() });
  const store = w.open(offline);
  const sessionId = await store.startWorkout('Chest day');
  await store.updateWorkout(sessionId, (s) => ({
    ...s,
    instances: [
      {
        id: w.uuid(),
        exercise: bench,
        prescription: {
          id: w.uuid(),
          exercise: bench,
          sets: 3,
          repsMin: 8,
          repsMax: 10,
          loadKg: 60,
          durationSeconds: null,
          distanceMetres: null,
          restSeconds: 120,
          supersetId: null,
        },
        skipped: false,
      },
    ],
  }));
  setFontScale(fontScale);
  const themes = createPreferenceStore({ getItem: async () => 'dark', setItem: async () => {} });
  await themes.hydrate();
  render(
    <ThemeProvider store={themes}>
      <ReducedMotionProvider store={fixedReducedMotionStore(reduced)}>
        <Harness store={store} sessionId={sessionId} />
      </ReducedMotionProvider>
    </ThemeProvider>,
  );
}

const TOUCH_TARGET = createTheme(momentum, 'dark', 'ios').dimensions.touchTarget;

describe.each([
  ['English', 'en'],
  ['Hindi', 'hi'],
] as const)('the live logger, %s', (_name, locale) => {
  beforeEach(() => setCurrentLocale(locale));
  afterEach(() => setCurrentLocale('en'));

  it('gives a screen reader a role and a name on every control, and 48 dp to press', async () => {
    await showLogger(1, false);
    expect(controls().length).toBeGreaterThan(4);
    expect(unnamedControls()).toEqual([]);
    expect(pressablesWithoutRole()).toEqual([]);
    expect(smallControls(TOUCH_TARGET)).toEqual([]);
  });

  it('at 200% text keeps every control named and pressable, and draws text twice the size with room for its lines', async () => {
    await showLogger(1, false);
    const normal = textSizes();
    screen.unmount();
    await showLogger(2, false);
    const large = textSizes();
    expect(unnamedControls()).toEqual([]);
    expect(smallControls(TOUCH_TARGET)).toEqual([]);
    expect(large.clipped).toEqual([]);
    // Body-size text doubles (the largest display sizes are capped, PRD 23.1), so the biggest text grows but never shrinks.
    expect(Math.min(...large.sizes)).toBeCloseTo(Math.min(...normal.sizes) * 2, 0);
    expect(Math.max(...large.sizes)).toBeGreaterThanOrEqual(Math.max(...normal.sizes));
  });

  it('with Reduce Motion on still shows every control, named', async () => {
    await showLogger(1, true);
    expect(controls().length).toBeGreaterThan(4);
    expect(unnamedControls()).toEqual([]);
  });
});

/**
 * QA-3, found by the AC01 journey on the OnePlus CPH2381: with the soft keyboard open the Weight and Reps fields of the live
 * logger sat behind it, so the journey could not see what it had typed. The logger's own scroll view now keeps the focused
 * field above the keyboard, the same way the shared Screen does.
 */
describe('the live logger with the soft keyboard open', () => {
  const handlers = new Map<string, (event: KeyboardEvent) => void>();
  const scrolls: { y?: number }[] = [];
  beforeEach(() => {
    handlers.clear();
    scrolls.length = 0;
    jest.spyOn(Keyboard, 'addListener').mockImplementation(((
      name: string,
      handler: (event: KeyboardEvent) => void,
    ) => {
      handlers.set(name, handler);
      return { remove: () => handlers.delete(name) };
    }) as never);
    jest
      .spyOn(ScrollView.prototype as unknown as { scrollTo: () => void }, 'scrollTo')
      .mockImplementation(((options: { y?: number }) => void scrolls.push(options)) as never);
  });
  afterEach(() => jest.restoreAllMocks());

  it('scrolls the Weight field above the keyboard and leaves room under the content for it', async () => {
    await showLogger(1, false);
    jest.spyOn(TextInput.State, 'currentlyFocusedInput').mockReturnValue({
      measureInWindow: (done: (x: number, y: number, w: number, h: number) => void) =>
        done(0, 700, 300, 90),
    } as never);
    act(() => {
      (handlers.get('keyboardDidShow') ?? handlers.get('keyboardWillShow'))?.({
        endCoordinates: { height: 320, screenY: 914 - 320, width: 411, screenX: 0 },
      } as KeyboardEvent);
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 60));
    });
    const view = screen.UNSAFE_getAllByType(ScrollView)[0]!;
    expect(
      Number(StyleSheet.flatten(view.props.contentContainerStyle).paddingBottom),
    ).toBeGreaterThan(0);
    expect(scrolls).toHaveLength(1);
    // The field's bottom edge (790) and the room for the control under it end above the keyboard's top edge (594).
    expect(790 - (scrolls[0]?.y ?? 0)).toBeLessThan(914 - 320);
  });
});
