/** E-02 session list, E-13 supersets, E-07 finish notes, E-05 swap entry (SC-2). */
import { act, fireEvent, screen } from '@testing-library/react-native';
import { renderKit } from '@/ui/__tests__/kit-harness';
import type { WorkoutSession } from '@fitlog/domain';
import {
  indexAfter,
  moveInstance,
  removeInstance,
  skipInstance,
  superset,
  withNext,
} from '../session/session-model';
import { SessionListSheet } from '../session/SessionListSheet';
import { FinishSheet } from '../session/FinishSheet';
import { exercise, session, set } from './train-fixtures';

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
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: jest.requireActual('react-native').View,
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('expo-crypto', () => ({ randomUUID: () => '00000000-0000-4000-8000-00000000900d' }));

const bench = exercise();
const squat = exercise({ id: '20000000-0000-4000-8000-000000000002', name: 'Squat' });
const row = exercise({ id: '20000000-0000-4000-8000-000000000003', name: 'Row' });
const inst = (id: string, e = bench, over = {}) => ({
  id,
  exercise: e,
  prescription: null,
  skipped: false,
  ...over,
});
const live = (): WorkoutSession => ({
  ...session('2026-12-05', [], { name: 'Push day' }),
  status: 'in_progress' as const,
  endedAt: null,
  instances: [inst('i1', bench), inst('i2', squat), inst('i3', row)],
  sets: [set('i1', 8, 60)],
});

describe('session model (immutable)', () => {
  it('skips and unskips without touching the sets', () => {
    const s = live();
    const skipped = skipInstance(s, 'i2', true);
    expect(skipped.instances[1]!.skipped).toBe(true);
    expect(s.instances[1]!.skipped).toBe(false);
    expect(skipInstance(skipped, 'i2', false).instances[1]!.skipped).toBe(false);
    expect(skipped.sets).toBe(s.sets);
  });
  it('moves an exercise and stops at the ends', () => {
    expect(moveInstance(live(), 'i2', -1).instances.map((i) => i.id)).toEqual(['i2', 'i1', 'i3']);
    expect(moveInstance(live(), 'i1', -1).instances.map((i) => i.id)).toEqual(['i1', 'i2', 'i3']);
    expect(moveInstance(live(), 'i3', 1).instances.map((i) => i.id)).toEqual(['i1', 'i2', 'i3']);
  });
  it('removes only an exercise nothing was performed on', () => {
    expect(removeInstance(live(), 'i2')?.instances.map((i) => i.id)).toEqual(['i1', 'i3']);
    expect(removeInstance(live(), 'i1')).toBeNull();
  });
  it('groups an exercise with the next one as a superset (A1, B1, A2, B2) and ungroups them', () => {
    const grouped = superset(live(), 'i2', true, 'ss1');
    expect(grouped.instances.map((i) => i.prescription?.supersetId ?? null)).toEqual([
      null,
      'ss1',
      'ss1',
    ]);
    expect(withNext(grouped, 'i2')).toBe(true);
    expect(withNext(grouped, 'i1')).toBe(false);
    const apart = superset(grouped, 'i2', false, 'x');
    expect(apart.instances.map((i) => i.prescription?.supersetId ?? null)).toEqual([
      null,
      null,
      null,
    ]);
    expect(superset(live(), 'i3', true, 'ss1').instances).toEqual(live().instances);
  });
});

describe('the exercise the member is on after the list changes', () => {
  it('follows the exercise when it is moved, instead of keeping the old position', () => {
    expect(indexAfter(live(), moveInstance(live(), 'i2', -1), 1)).toBe(0);
  });
  it('follows it when an earlier exercise is removed', () => {
    expect(indexAfter(live(), removeInstance(live(), 'i2')!, 2)).toBe(1);
  });
  it('stays on the nearest exercise when the current one is removed, and never past the end', () => {
    expect(indexAfter(live(), removeInstance(live(), 'i3')!, 2)).toBe(1);
    expect(indexAfter(live(), removeInstance(live(), 'i2')!, 1)).toBe(1);
  });
});

describe('E-02 Session list', () => {
  const props = () => ({
    visible: true,
    onDismiss: jest.fn(),
    onSelect: jest.fn(),
    onSwap: jest.fn(),
    onChange: jest.fn(async (..._a: unknown[]) => {}),
    index: 0,
  });
  it('lists the exercises with their logged sets, and a tap opens one', async () => {
    const p = props();
    await renderKit(<SessionListSheet workout={live()} {...p} />);
    expect(screen.getByText('Bench press')).toBeOnTheScreen();
    expect(screen.getByLabelText(/Bench press.*1 set/)).toBeOnTheScreen();
    fireEvent.press(screen.getByText('Squat'));
    expect(p.onSelect).toHaveBeenCalledWith(1);
  });
  it('skips, reorders, swaps and groups a superset, each as one change to the workout', async () => {
    const p = props();
    await renderKit(<SessionListSheet workout={live()} {...p} />);
    fireEvent.press(screen.getByLabelText('Squat: Skip'));
    await act(async () => {});
    expect(p.onChange).toHaveBeenCalledTimes(1);
    fireEvent.press(screen.getByLabelText('Squat: Swap'));
    expect(p.onSwap).toHaveBeenCalledWith('i2');
    fireEvent.press(screen.getByLabelText('Squat: Superset with next'));
    expect(p.onChange).toHaveBeenCalledTimes(2);
  });
  it('offers no Remove for an exercise with performed sets, and removes one without', async () => {
    const p = props();
    await renderKit(<SessionListSheet workout={live()} {...p} />);
    expect(screen.queryByLabelText('Bench press: Remove')).toBeNull();
    fireEvent.press(screen.getByLabelText('Squat: Remove'));
    expect(p.onChange).toHaveBeenCalledTimes(1);
  });
  it('shows a change that failed to save with a way to try again', async () => {
    const p = props();
    p.onChange.mockRejectedValueOnce(new Error('x'));
    await renderKit(<SessionListSheet workout={live()} {...p} />);
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Squat: Skip'));
    });
    expect(screen.getByText(/Support reference: FL-/)).toBeOnTheScreen();
  });
});

describe('E-07 Finish with notes', () => {
  it('says what is saved and what is left, and finishes only on Save workout, passing the notes', async () => {
    const onConfirm = jest.fn();
    await renderKit(
      <FinishSheet visible sets={5} left={1} onCancel={jest.fn()} onConfirm={onConfirm} />,
    );
    expect(screen.getByText('Ready to save 5 sets.')).toBeOnTheScreen();
    expect(
      screen.getByText('Still in your plan: 1 set. What you don’t log isn’t counted.'),
    ).toBeOnTheScreen();
    fireEvent.changeText(screen.getByLabelText('How did it go? (optional)'), 'Felt strong');
    expect(onConfirm).not.toHaveBeenCalled();
    fireEvent.press(screen.getByText('Save workout'));
    expect(onConfirm).toHaveBeenCalledWith('Felt strong');
  });
  it('lets the member keep training, and says nothing is left when the plan is done', async () => {
    const onCancel = jest.fn();
    await renderKit(
      <FinishSheet visible sets={1} left={0} onCancel={onCancel} onConfirm={jest.fn()} />,
    );
    expect(screen.queryByText(/Still in your plan/)).toBeNull();
    fireEvent.press(screen.getByText('Keep training'));
    expect(onCancel).toHaveBeenCalled();
  });
});
