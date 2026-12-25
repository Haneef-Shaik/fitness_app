/**
 * AP-3 box 2: a workout opens with a target and its reason, the member takes it or keeps their own numbers, and no
 * performed set is ever rewritten. Runs over the real member store (MB-3) and the fake server of the outbox tests.
 */
import { useSyncExternalStore } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { PlanDay, Prescription, ProgressionRule } from '@fitlog/domain';
import type { MemberTransport } from '@/data/member-store';
import { exercise as bench, setInput, world } from '@/data/__tests__/outbox-world';
import { setCurrentLocale, t, tf } from '@/lib/i18n';
import { ThemeProvider } from '@/theme';
import { createPreferenceStore } from '@/theme/preference-store';
import { superset } from '../../session/session-model';
import { LoggerView, type LoggerNav } from '../LoggerView';
import { prefillFor } from '../logger-model';
import {
  adviceText,
  answerTarget,
  canAnswer,
  confirmStep,
  markTopSet,
  stepChoices,
  targetText,
} from '../progression-model';
import { exercise, instance, prescription, session, set } from './logger-fixtures';

jest.mock('react-native-reanimated', () =>
  jest.requireActual('@/motion/__tests__/reanimated-fake'),
);
jest.mock('expo-crypto', () => {
  let n = 7000;
  return { randomUUID: () => `00000000-0000-4000-8000-${String(n++).padStart(12, '0')}` };
});
jest.mock('expo-haptics', () => ({
  notificationAsync: jest.fn(async () => {}),
  impactAsync: jest.fn(async () => {}),
  performAndroidHapticsAsync: jest.fn(async () => {}),
  NotificationFeedbackType: { Success: 'success', Warning: 'warning', Error: 'error' },
  ImpactFeedbackStyle: { Light: 'light', Medium: 'medium', Heavy: 'heavy' },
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

const rule: ProgressionRule = {
  kind: 'linear',
  version: 1,
  increment: 2.5,
  step: 2.5,
  incrementUnit: 'kg',
  threshold: null,
  maxSeconds: null,
};
const rx = (over: Partial<Prescription> = {}): Prescription => ({
  id: '00000000-0000-4000-8000-0000000000a1',
  exercise: bench,
  sets: 2,
  repsMin: 8,
  repsMax: 8,
  loadKg: 60,
  durationSeconds: null,
  distanceMetres: null,
  restSeconds: 90,
  supersetId: null,
  progression: rule,
  ...over,
});
const day = (p: Prescription): PlanDay => ({
  id: '00000000-0000-4000-8000-0000000000d1',
  name: 'Push',
  notes: '',
  weekdays: [],
  exercises: [p],
});

const offline: MemberTransport = {
  load: async () => {
    throw new Error('Network request failed');
  },
  send: async () => {
    throw new Error('Network request failed');
  },
};

/** One finished workout of `reps` at `load` on the plan day, then a second one just started. */
async function secondSession(p: Prescription = rx(), reps = [8, 8], load = 60) {
  const w = world({ start: Date.now() - 3 * 86_400_000 });
  const store = w.open(offline);
  const first = await store.startWorkout('Push', day(p));
  const firstInstance = store.getSnapshot().data.sessions[0]!.instances[0]!.id;
  for (const r of reps) {
    w.clock.now += 120_000;
    await store.logSet(first, setInput(firstInstance, { reps: r, loadKg: load }), 90);
  }
  await store.finishWorkout(first);
  w.clock.now = Date.now();
  const sessionId = await store.startWorkout('Push', day(p));
  const current = () => store.getSnapshot().data.sessions.find((s) => s.id === sessionId)!;
  const performed = () => store.getSnapshot().data.sessions.flatMap((s) => s.sets);
  return { w, store, first, sessionId, current, performed };
}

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
async function show(store: Store, sessionId: string) {
  const themes = createPreferenceStore({ getItem: async () => null, setItem: async () => {} });
  await themes.hydrate();
  render(
    <ThemeProvider store={themes}>
      <Harness store={store} sessionId={sessionId} />
    </ThemeProvider>,
  );
}
const button = (name: string) => screen.queryByRole('button', { name });
const press = (name: string) => fireEvent.press(screen.getByRole('button', { name }));
const weight = () => screen.getByLabelText('Weight (kg)').props.value;
const why = (base: string) => tf('progressionWhyMetAll', { base });

afterEach(() => setCurrentLocale('en'));

describe('starting a workout from a plan with rules', () => {
  it('stores the proposal on the exercise, pending, with its evidence and no change to the plan', async () => {
    const { current, first } = await secondSession();
    const state = current().instances[0]!.progression!;
    expect(state.decision).toBe('pending');
    expect(state.proposed).toEqual({ loadKg: 62.5, reps: 8, durationSeconds: null });
    expect(state.evidenceSessionIds).toEqual([first]);
    expect(current().instances[0]!.prescription!.loadKg).toBe(60);
  });

  it('adds nothing to an exercise whose plan has no rule', async () => {
    const { progression: _rule, ...plain } = rx();
    const { current } = await secondSession(plain);
    expect(current().instances[0]!.progression).toBeUndefined();
  });
});

describe('the answer', () => {
  it('is kept on the workout, queued as session.update, and leaves every performed set as it was', async () => {
    const { store, sessionId, current, performed } = await secondSession();
    const before = structuredClone(performed());
    const instanceId = current().instances[0]!.id;
    await store.updateWorkout(sessionId, (s) => answerTarget(s, instanceId, 'accepted'));
    expect(current().instances[0]!.progression!.decision).toBe('accepted');
    expect(store.getSnapshot().operations.at(-1)!.kind).toBe('session.update');
    expect(performed()).toEqual(before);
  });

  it('cannot change once a working set of the exercise is logged', async () => {
    const { store, sessionId, current } = await secondSession();
    const instanceId = current().instances[0]!.id;
    await store.logSet(sessionId, setInput(instanceId, { loadKg: 40, type: 'warmup' }), 90);
    expect(canAnswer(current(), instanceId)).toBe(true);
    await store.logSet(sessionId, setInput(instanceId, { loadKg: 62.5 }), 90);
    expect(canAnswer(current(), instanceId)).toBe(false);
    expect(answerTarget(current(), instanceId, 'accepted')).toBe(current());
    expect(confirmStep(current(), instanceId, 5, 'kg', [])).toBe(current());
  });

  it('prefills the accepted target, and the plan order otherwise', () => {
    const ex = exercise();
    const i = instance(ex, prescription(ex, { loadKg: 60, repsMin: 8 }));
    const state = {
      ruleVersion: 1 as const,
      action: 'increase' as const,
      reason: 'met_all' as const,
      proposed: { loadKg: 62.5, reps: 9, durationSeconds: null },
      base: null,
      decision: 'pending' as const,
      evidenceSessionIds: [],
      evidenceSetIds: [],
      amrapSetId: null,
    };
    expect(prefillFor({ ...i, progression: state }, [], null).loadKg).toBe(60);
    expect(
      prefillFor({ ...i, progression: { ...state, decision: 'overridden' } }, [], null).loadKg,
    ).toBe(60);
    const taken = prefillFor({ ...i, progression: { ...state, decision: 'accepted' } }, [], null);
    expect([taken.loadKg, taken.reps]).toEqual([62.5, 9]);
    const timed = {
      ...state,
      decision: 'accepted' as const,
      proposed: { loadKg: null, reps: null, durationSeconds: 35 },
    };
    const hold = instance(ex, prescription(ex, { durationSeconds: 30 }));
    expect(prefillFor({ ...hold, progression: timed }, [], null).durationSeconds).toBe(35);
  });

  it('a confirmed step is written to the exercise and the target worked out again', async () => {
    const { store, sessionId, current } = await secondSession(
      rx({ progression: { ...rule, step: null } }),
    );
    const instanceId = current().instances[0]!.id;
    expect(current().instances[0]!.progression!.reason).toBe('confirm_step');
    await store.updateWorkout(sessionId, (s) =>
      confirmStep(s, instanceId, 2.5, 'kg', store.getSnapshot().data.sessions),
    );
    expect(current().instances[0]!.prescription!.progression!.step).toBe(2.5);
    expect(current().instances[0]!.progression!.proposed.loadKg).toBe(62.5);
    expect(current().instances[0]!.progression!.decision).toBe('pending');
  });

  it('a step confirmed in pounds drops an increment written in kilograms', () => {
    const ex = exercise();
    const s = session([instance(ex, prescription(ex, { progression: rule }))], []);
    const next = confirmStep(s, s.instances[0]!.id, 5, 'lb', []);
    expect(next.instances[0]!.prescription!.progression).toMatchObject({
      step: 5,
      incrementUnit: 'lb',
      increment: null,
    });
  });

  it('marks and clears the all-out set without touching the set', () => {
    const ex = exercise();
    const i = {
      ...instance(ex, prescription(ex, { progression: { ...rule, kind: 'amrap' } })),
      progression: {
        ruleVersion: 1 as const,
        action: 'start' as const,
        reason: 'no_history' as const,
        proposed: { loadKg: null, reps: 8, durationSeconds: null },
        base: null,
        decision: 'pending' as const,
        evidenceSessionIds: [],
        evidenceSetIds: [],
        amrapSetId: null,
      },
    };
    const performed = set(i.id, 60, 12, '2026-12-10T10:00:00.000Z');
    const s = session([i], [performed]);
    const marked = markTopSet(s, i.id, performed.id);
    expect(marked.instances[0]!.progression!.amrapSetId).toBe(performed.id);
    expect(marked.sets).toBe(s.sets);
    expect(markTopSet(marked, i.id, null).instances[0]!.progression!.amrapSetId).toBeNull();
    expect(markTopSet(s, 'missing', performed.id).instances).toEqual(s.instances);
  });

  it('keeps the rule when the exercise is grouped into a superset mid-workout', () => {
    const ex = exercise();
    const first = instance(ex, prescription(ex, { progression: rule }));
    const s = session([first, instance(ex, prescription(ex))], []);
    const grouped = superset(s, first.id, true, '00000000-0000-4000-8000-0000000000f1');
    expect(grouped.instances[0]!.prescription!.progression).toEqual(rule);
  });

  it('never takes a warm-up or a drop set for the all-out set', () => {
    const ex = exercise();
    const i = {
      ...instance(ex, prescription(ex, { progression: { ...rule, kind: 'amrap' } })),
      progression: {
        ruleVersion: 1 as const,
        action: 'start' as const,
        reason: 'no_history' as const,
        proposed: { loadKg: null, reps: 8, durationSeconds: null },
        base: null,
        decision: 'pending' as const,
        evidenceSessionIds: [],
        evidenceSetIds: [],
        amrapSetId: null,
      },
    };
    const warmup = set(i.id, 20, 12, '2026-12-10T10:00:00.000Z', { type: 'warmup' });
    const s = session([i], [warmup]);
    expect(markTopSet(s, i.id, warmup.id)).toBe(s);
  });

  it('writes targets in the member’s own units', () => {
    expect(targetText({ loadKg: 62.5, reps: 8, durationSeconds: null }, 'kg')).toBe(
      tf('progressionLoadReps', { load: '62.5 kg', reps: '8' }),
    );
    expect(targetText({ loadKg: 63.502932, reps: null, durationSeconds: null }, 'lb')).toBe(
      '140 lb',
    );
    expect(targetText({ loadKg: null, reps: 9, durationSeconds: null }, 'kg')).toBe('9 reps');
    expect(targetText({ loadKg: null, reps: null, durationSeconds: 35 }, 'kg')).toBe('35 s');
    expect(targetText({ loadKg: null, reps: null, durationSeconds: null }, 'kg')).toBe(
      t('progressionNoNumber'),
    );
    expect(stepChoices('kg')).toEqual([1, 2.5, 5]);
    expect(stepChoices('lb')).toEqual([2.5, 5, 10]);
  });
});

describe('adviceText', () => {
  const state = {
    ruleVersion: 1 as const,
    action: 'hold' as const,
    reason: 'below_minimum' as const,
    proposed: { loadKg: 60, reps: 8, durationSeconds: null },
    base: null,
    decision: 'pending' as const,
    evidenceSessionIds: [],
    evidenceSetIds: [],
    amrapSetId: null,
  };
  it('says to try, stay or go lighter; one more rep is something to try', () => {
    expect(adviceText(state, 'kg')).toBe('Stay at 60 kg × 8');
    expect(adviceText({ ...state, reason: 'add_reps' }, 'kg')).toBe('Try 60 kg × 8');
    // Nothing to stay at: the member picks the weight, and the reps are the plan's.
    const open = { ...state.proposed, loadKg: null };
    expect(adviceText({ ...state, reason: 'mixed_loads', proposed: open }, 'kg')).toBe(
      'Pick one weight and do 8 reps',
    );
    expect(adviceText({ ...state, reason: 'no_load', proposed: open }, 'kg')).toBe(
      'Pick one weight and do 8 reps',
    );
    expect(adviceText({ ...state, action: 'increase', reason: 'met_all' }, 'kg')).toBe(
      'Try 60 kg × 8',
    );
    expect(adviceText({ ...state, action: 'deload', reason: 'stall' }, 'kg')).toBe(
      'Go lighter: 60 kg × 8',
    );
  });
});

describe('the logger', () => {
  it('asks nothing when there is no earlier workout: one quiet line, and the decision stays pending', async () => {
    const w = world({ start: Date.now() });
    const store = w.open(offline);
    const sessionId = await store.startWorkout('Push', day(rx({ repsMin: 8, repsMax: 12 })));
    await show(store, sessionId);
    expect(screen.getByTestId('set-aim')).toHaveTextContent('Aim for 8 to 12 reps');
    expect(screen.queryByTestId('progression-target')).toBeNull();
    expect(button(t('progressionUse'))).toBeNull();
    expect(store.getSnapshot().data.sessions[0]!.instances[0]!.progression).toMatchObject({
      reason: 'no_history',
      decision: 'pending',
    });
  });

  it('still lets the all-out set be marked with no earlier workout', async () => {
    const w = world({ start: Date.now() });
    const store = w.open(offline);
    const plan = rx({ sets: 1, progression: { ...rule, kind: 'amrap' } });
    const sessionId = await store.startWorkout('Push', day(plan));
    await show(store, sessionId);
    expect(screen.getByRole('checkbox', { name: t('progressionTopSetNext') })).toBeTruthy();
  });

  it('shows the target and why, and prefills it only once taken', async () => {
    const { store, sessionId, current, performed } = await secondSession();
    const before = structuredClone(performed());
    await show(store, sessionId);
    expect(screen.getByText(tf('progressionTry', { target: '62.5 kg × 8' }))).toBeTruthy();
    expect(
      screen.getByText(why(tf('progressionLoadReps', { load: '60 kg', reps: '8' }))),
    ).toBeTruthy();
    expect(weight()).toBe('60');
    press(t('progressionUse'));
    await waitFor(() => expect(weight()).toBe('62.5'));
    expect(screen.getByText(t('progressionUsing'))).toBeTruthy();
    expect(current().instances[0]!.progression!.decision).toBe('accepted');
    expect(performed()).toEqual(before);
  });

  it('lets the member keep their own numbers, and change the answer before the first set', async () => {
    const { store, sessionId, current } = await secondSession();
    await show(store, sessionId);
    press(t('progressionKeep'));
    await waitFor(() => expect(screen.getByText(t('progressionKeeping'))).toBeTruthy());
    expect(weight()).toBe('60');
    expect(current().instances[0]!.progression!.decision).toBe('overridden');
    press(t('progressionChange'));
    await waitFor(() => expect(button(t('progressionUse'))).not.toBeNull());
    expect(current().instances[0]!.progression!.decision).toBe('pending');
  });

  it('offers no answer once a working set is logged', async () => {
    const { store, sessionId, current } = await secondSession();
    await store.logSet(sessionId, setInput(current().instances[0]!.id, { loadKg: 60 }), 0);
    await show(store, sessionId);
    expect(screen.getByTestId('progression-target')).toBeTruthy();
    expect(button(t('progressionUse'))).toBeNull();
    expect(button(t('progressionKeep'))).toBeNull();
  });

  it('asks for the weight step when it is not confirmed, then shows the weight', async () => {
    const { store, sessionId } = await secondSession(rx({ progression: { ...rule, step: null } }));
    await show(store, sessionId);
    expect(screen.getByText(t('progressionWhyConfirmStep'))).toBeTruthy();
    press(tf('progressionStepChoice', { load: '2.5 kg' }));
    await waitFor(() =>
      expect(screen.getByText(tf('progressionTry', { target: '62.5 kg × 8' }))).toBeTruthy(),
    );
  });

  it('lets the member keep their own numbers instead of naming a weight step', async () => {
    const { store, sessionId, current } = await secondSession(
      rx({ progression: { ...rule, step: null } }),
    );
    await show(store, sessionId);
    press(t('progressionKeep'));
    await waitFor(() => expect(current().instances[0]!.progression!.decision).toBe('overridden'));
    expect(screen.getByText(t('progressionKeeping'))).toBeTruthy();
  });

  it('has the member mark the all-out set, before logging the last set', async () => {
    const { w, store, sessionId, current } = await secondSession(
      rx({ progression: { ...rule, kind: 'amrap' } }),
    );
    const instanceId = current().instances[0]!.id;
    await store.logSet(sessionId, setInput(instanceId, { loadKg: 60 }), 0);
    // The store takes the same values at the same instant for one tap.
    w.clock.now += 120_000;
    await show(store, sessionId);
    fireEvent.press(screen.getByRole('checkbox', { name: t('progressionTopSetNext') }));
    press(t('logSet'));
    await waitFor(() => expect(current().sets).toHaveLength(2));
    await waitFor(() =>
      expect(current().instances[0]!.progression!.amrapSetId).toBe(current().sets[1]!.id),
    );
  });

  it('lets the member mark the last set afterwards', async () => {
    const { w, store, sessionId, current } = await secondSession(
      rx({ progression: { ...rule, kind: 'amrap' } }),
    );
    const instanceId = current().instances[0]!.id;
    for (let i = 0; i < 2; i += 1) {
      w.clock.now += 120_000;
      await store.logSet(sessionId, setInput(instanceId, { loadKg: 60 }), 0);
    }
    await show(store, sessionId);
    fireEvent.press(screen.getByRole('checkbox', { name: t('progressionTopSetLast') }));
    await waitFor(() =>
      expect(current().instances[0]!.progression!.amrapSetId).toBe(current().sets[1]!.id),
    );
  });

  it('shows an exercise not yet started its target while the member rests', async () => {
    const { w, store, sessionId, current } = await secondSession();
    w.clock.now = Date.now();
    await store.logSet(
      sessionId,
      setInput(current().instances[0]!.id, { loadKg: 20, type: 'warmup' }),
      90,
    );
    await show(store, sessionId);
    expect(button(t('loggerEndRest'))).not.toBeNull();
    expect(button(t('progressionUse'))).not.toBeNull();
  });

  it('says it in Hindi', async () => {
    setCurrentLocale('hi');
    const { store, sessionId } = await secondSession();
    await show(store, sessionId);
    expect(screen.getByRole('button', { name: t('progressionUse') })).toBeTruthy();
    expect(t('progressionUse')).toBe('यह लक्ष्य अपनाएँ');
  });
});
