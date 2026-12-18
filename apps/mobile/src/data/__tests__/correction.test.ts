import type { WorkoutSession } from '@fitlog/domain';
import { refusedForStaleBase, shiftLocalWorkout } from '../correction';
import { emptyMemberData } from '../types';

const session = (id: string, revision: number): WorkoutSession =>
  ({
    id,
    revision,
    sets: [
      { id: 's1', revision: 2 },
      { id: 's2', revision: 5 },
    ],
  }) as unknown as WorkoutSession;

describe('shiftLocalWorkout', () => {
  const data = { ...emptyMemberData(), sessions: [session('a', 3), session('b', 7)] };
  it('moves the one workout and the one set, and no other workout or set', () => {
    const moved = shiftLocalWorkout(data, 'a', {
      revisionShift: 4,
      set: { id: 's1', revisionShift: 3 },
    });
    expect(moved.sessions.map((s) => s.revision)).toEqual([7, 7]);
    expect(moved.sessions[0]!.sets.map((s) => s.revision)).toEqual([5, 5]);
    expect(moved.sessions[1]).toBe(data.sessions[1]);
    expect(data.sessions[0]!.revision).toBe(3);
  });
  it('moves no set when none is involved', () => {
    const moved = shiftLocalWorkout(data, 'a', { revisionShift: 2, set: null });
    expect(moved.sessions[0]!.revision).toBe(5);
    expect(moved.sessions[0]!.sets).toBe(data.sessions[0]!.sets);
  });
});

describe('refusedForStaleBase', () => {
  it.each([
    ['conflict', 'Workout changed; review conflict', true],
    ['conflict', 'Workout changed; review current version', true],
    ['conflict', 'Set changed', true],
    ['conflict', 'Set changed or undo window expired', true],
    ['conflict', 'Another workout is active', false],
    ['conflict', 'Operation ID reused', false],
    ['conflict', null, false],
    ['rejected', 'Workout changed; review conflict', false],
  ] as const)('%s with "%s" is %s', (status, error, expected) => {
    expect(refusedForStaleBase({ status, error })).toBe(expected);
  });
});
