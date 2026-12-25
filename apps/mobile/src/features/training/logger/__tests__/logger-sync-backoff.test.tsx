/**
 * SC-1.perf: the sync the logger starts after a press is not the member asking. While the phone is offline it must respect
 * each queued operation's backoff, so a press does not re-send, re-mark and re-render every older workout's queue head
 * (which grew with the outbox: 5 logger renders per press early in the probe run, 17 by the fourteenth workout).
 */
import { useSyncExternalStore } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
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

const send = jest.fn(async (_operation: unknown) => {
  throw new Error('Network request failed');
});
const offline: MemberTransport = {
  load: async () => {
    throw new Error('Network request failed');
  },
  send,
};
const online: MemberTransport = {
  load: async () => {
    throw new Error('Network request failed');
  },
  send: jest.fn(async (_operation: unknown) => {}),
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

let clockSpy: jest.SpyInstance<number, []> | null = null;
afterEach(() => {
  clockSpy?.mockRestore();
  clockSpy = null;
  setCurrentLocale('en');
  send.mockClear();
  (online.send as jest.Mock).mockClear();
});

/** Three earlier workouts still waiting (each its own queue), then the one being logged, with a prescription. */
async function earlierWorkoutsThenToday(w: ReturnType<typeof world>, transport: MemberTransport) {
  const store = w.open(transport);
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
  return { store, sessionId };
}

const commits = (store: Store) =>
  store.getSnapshot().operations.filter((o) => o.kind === 'set.commit').length;
const idle = (store: Store) => waitFor(() => expect(store.getSnapshot().syncing).toBe(false));

/** Presses Log set and waits until that set is durable and the sync it started has ended. */
async function logOneSet(store: Store, before: number) {
  jump();
  fireEvent.press(await screen.findByRole('button', { name: t('logSet') }));
  await waitFor(() => expect(commits(store)).toBe(before + 1));
  await act(async () => {});
  await idle(store);
}
/** Moves the wall clock on, past the footer's one-second double-tap guard. */
let skew = 0;
function jump() {
  skew += 1100; // past the one-second guards, inside the backoff built up below
  if (storeClock) storeClock.now = world0 + skew; // the store keeps its own clock (its double-tap window)
  clockSpy?.mockRestore();
  clockSpy = jest.spyOn(Date, 'now').mockImplementation(() => world0 + skew);
}
let world0 = 0;
let storeClock: { now: number } | null = null;
async function endRest() {
  jump();
  fireEvent.press(await screen.findByRole('button', { name: t('loggerEndRest') }));
}

describe('the sync after a press, offline (SC-1.perf)', () => {
  it('does not try the older workouts again on every press, and tries them again once the wait is over', async () => {
    const w = world({ start: Date.now() });
    world0 = w.clock.now;
    storeClock = w.clock;
    skew = 0;
    const { store, sessionId } = await earlierWorkoutsThenToday(w, offline);
    // The member (or the app coming back) has asked for a sync a few times already: the head of the queue is now in a long wait. There is one
    // head: a new workout waits for the finish before it (waitsForFinish).
    for (let i = 0; i < 5; i++) await store.sync();
    const waiting = send.mock.calls.length;
    expect(waiting).toBe(5); // 1 head, 5 passes
    const attempts = () => store.getSnapshot().operations.map((o) => o.attempts);
    const marked = attempts();
    await show(store, sessionId);
    await logOneSet(store, 0);
    await endRest();
    await logOneSet(store, 1); // two sets, each with the sync it started
    expect(send.mock.calls.length).toBe(waiting);
    expect(attempts().slice(0, marked.length)).toEqual(marked);
    // The wait is over: the next press's sync tries the queue again.
    world0 += 600_000;
    await endRest();
    await logOneSet(store, 2);
    expect(send.mock.calls.length).toBeGreaterThan(waiting);
  });

  it('online, a press sends the new set at once', async () => {
    const w = world({ start: Date.now() });
    world0 = w.clock.now;
    storeClock = w.clock;
    skew = 0;
    const { store, sessionId } = await earlierWorkoutsThenToday(w, online);
    await show(store, sessionId);
    await logOneSet(store, 0);
    const sent = (online.send as jest.Mock).mock.calls.map(([o]: [{ kind: string }]) => o.kind);
    expect(sent).toContain('set.commit');
    expect(store.getSnapshot().operations.filter((o) => o.kind === 'set.commit')[0]?.status).toBe(
      'synced',
    );
  });
});
