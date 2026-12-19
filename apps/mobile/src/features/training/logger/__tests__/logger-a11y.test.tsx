/**
 * QA-3 box 2: the live logger at 200% text and with Reduce Motion, and what a screen reader is given (every control has a
 * role and a name, 48 dp to press). See docs/evidence/a11y-audit.md for what jest cannot show and the device notes.
 */
import { useSyncExternalStore } from 'react';
import { render, screen } from '@testing-library/react-native';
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
