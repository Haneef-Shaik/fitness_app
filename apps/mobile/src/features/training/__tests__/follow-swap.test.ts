/** Which exercise the logger stands on when the workout's exercises change or arrive after it opened. */
import { followSwap } from '../session/follow-swap';
import { session } from './train-fixtures';

const instances = ['a', 'b'].map((id) => ({
  ...session('2026-12-01', []).instances[0]!,
  id,
}));

describe('followSwap', () => {
  it('opens a workout that arrives after the logger on the exercise it is asked to resume', () => {
    expect(followSwap([], 0, instances, 1)).toBe(1);
  });
  it('opens on the first exercise still to be done when it is asked for none', () => {
    expect(followSwap([], 0, instances)).toBe(0);
    expect(followSwap([], 0, [{ ...instances[0]!, skipped: true }, instances[1]!])).toBe(1);
  });
  it('stays where the member is when nothing joined', () => {
    expect(followSwap(['a', 'b'], 1, instances, 0)).toBe(1);
  });
});
