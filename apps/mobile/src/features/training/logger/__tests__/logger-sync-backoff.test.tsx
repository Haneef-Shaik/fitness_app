/**
 * SC-1.perf: the sync the logger starts after a press is not the member asking. While the phone is offline it must respect
 * each queued operation's backoff, so a press does not re-send, re-mark and re-render every older workout's queue head
 * (which grew with the outbox: 5 logger renders per press early in the probe run, 17 by the fourteenth workout).
 */
import { useSyncExternalStore } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { MemberTransport } from '@/data/member-store';
import { setCurrentLocale, t } from '@/lib/i18n';
import { ThemeProvider } from '@/theme';
import { createPreferenceStore } from '@/theme/preference-store';
import { exercise as bench, world } from '@/data/__tests__/outbox-world';
import { LoggerView, type LoggerNav } from '../LoggerView';

jest.mock('react-native-reanimated', () =>
  jest.requireActual('@/motion/__tests__/reanimated-fake'),
);
jest.mock('expo-crypto', () => {
  let n = 5000;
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

const send = jest.fn(async () => {
  throw new Error('Network request failed');
});
const offline: MemberTransport = {
  load: async () => {
    throw new Error('Network request failed');
  },
  send,
};

async function show(store: Store, sessionId: string) {
  const themes = createPreferenceStore({ getItem: async () => null, setItem: async () => {} });
  await themes.hydrate();
  render(
    <ThemeProvider store={themes}>
      <Harness store={store} sessionId={sessionId} />
    </ThemeProvider>,
  );
}

afterEach(() => {
  setCurrentLocale('en');
  send.mockClear();
});

describe('the sync after a press, offline (SC-1.perf)', () => {
  it('does not try the older workouts again on every press', async () => {
    const w = world({ start: Date.now() });
    const store = w.open(offline);
    // Three earlier workouts still waiting to be sent (each is its own queue), then the one being logged.
    for (const name of ['Earlier A', 'Earlier B', 'Earlier C'])
      await store.finishWorkout(await store.startWorkout(name), true);
    const sessionId = await store.startWorkout('Today');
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
    await show(store, sessionId);
    const press = async () => {
      fireEvent.press(screen.getByRole('button', { name: t('logSet') }));
      await waitFor(() => expect(send).toHaveBeenCalled());
      await new Promise((resolve) => setTimeout(resolve, 200));
    };
    await press();
    const afterFirst = send.mock.calls.length;
    expect(afterFirst).toBeGreaterThanOrEqual(4);
    // A second set, past the double-tap guard.
    jest.spyOn(Date, 'now').mockImplementation(() => w.clock.now + 5000);
    fireEvent.press(await screen.findByRole('button', { name: t('loggerEndRest') }));
    await new Promise((resolve) => setTimeout(resolve, 200));
    fireEvent.press(await screen.findByRole('button', { name: t('logSet') }));
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(send.mock.calls.length).toBe(afterFirst);
    jest.restoreAllMocks();
  });
});
