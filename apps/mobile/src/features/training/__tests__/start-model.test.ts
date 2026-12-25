import { activeWorkout, defaultChoice, startOffers } from '../start/start-model';
import { occurrence, programme, session } from './train-fixtures';

const P = programme();
const DAY = P.days[0]!;
const NOW = '2026-10-13T08:00:00Z'; // Tuesday 13 October 2026, 13:30 in India
const mon = occurrence('2026-10-12', { id: '00000000-0000-4000-8000-0000000000b1' });
const tue = occurrence('2026-10-13', { id: '00000000-0000-4000-8000-0000000000b2' });

describe('startOffers (PRD 6.3: Counts toward)', () => {
  it('offers today and the missed days of the chosen plan day, newest first, never Unscheduled-only', () => {
    expect(startOffers([mon, tue], P.id, DAY.id, NOW).map((o) => [o.date, o.offer])).toEqual([
      ['2026-10-13', 'today'],
      ['2026-10-12', 'missed'],
    ]);
  });
  it('leaves out a day more than seven days late, one a workout holds, a cancelled one, other plan days and the future', () => {
    const old = occurrence('2026-10-05');
    const held = occurrence('2026-10-11', {
      sessionId: '00000000-0000-4000-8000-0000000000e1',
      status: 'completed',
    });
    const cancelled = occurrence('2026-10-10', { status: 'cancelled' });
    const other = occurrence('2026-10-12', { dayId: '30000000-0000-4000-8000-0000000000ff' });
    const future = occurrence('2026-10-14');
    expect(startOffers([old, held, cancelled, other, future], P.id, DAY.id, NOW)).toEqual([]);
  });
  it('counts a day missed exactly seven days ago, and not eight', () => {
    expect(startOffers([occurrence('2026-10-06')], P.id, DAY.id, NOW)).toHaveLength(1);
    expect(startOffers([occurrence('2026-10-05')], P.id, DAY.id, NOW)).toHaveLength(0);
  });
});

describe('defaultChoice', () => {
  it('is Unscheduled for a programme or scratch start, and the named occurrence when it was chosen from Today or the calendar', () => {
    expect(defaultChoice(null)).toBe('unscheduled');
    expect(defaultChoice(tue.id)).toBe(tue.id);
  });
});

describe('activeWorkout', () => {
  it('finds the one workout in progress that is not deleted', () => {
    const live = {
      ...session('2026-10-13', [[8, 60]]),
      status: 'in_progress' as const,
      endedAt: null,
    };
    const gone = { ...live, id: 'x', deletedAt: '2026-10-13T00:00:00Z' };
    expect(activeWorkout([gone, session('2026-10-12', [[8, 60]])])).toBeNull();
    expect(activeWorkout([gone, live])?.id).toBe(live.id);
  });
  it('leaves out a workout that was opened and left with nothing in it', () => {
    const opened = {
      ...session('2026-10-13', []),
      status: 'in_progress' as const,
      endedAt: null,
      instances: [],
    };
    expect(activeWorkout([opened])).toBeNull();
  });
});
