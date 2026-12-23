/** G-01…G-07 analytics model (SC-3, AC03): every figure from the PRD 8.2 formulas, nothing invented. */
import {
  analyticsOverview,
  progressionSeries,
  sessionVolumes,
  viewFromParam,
  weeklyVolumes,
} from '../analytics-model';
import { strengthOptions } from '../goal-model';
import { occurrence, session, TODAY } from './member-fixtures';

// AC03: three 80 × 8 bench working sets and a 40 × 10 warm-up in one completed session.
const ac03 = () =>
  session(TODAY, [
    [8, 80],
    [8, 80],
    [8, 80],
    [10, 40, 'warmup'],
  ]);
const RANGE = { from: '2026-11-06', to: TODAY };

describe('analyticsOverview (G-01)', () => {
  it('gives AC03: 1,920 kg·reps, one session, three working sets, a record, no warm-up', () => {
    const o = analyticsOverview({ sessions: [ac03()], occurrences: [] }, RANGE, TODAY);
    expect(o).toMatchObject({ sessions: 1, workingSets: 3, volumeKgReps: 1920, records: 1 });
    expect(o.adherence).toBeNull();
  });

  it('gives a new member nothing to show, not zeros dressed as results', () => {
    const o = analyticsOverview({ sessions: [], occurrences: [] }, RANGE, TODAY);
    expect(o).toMatchObject({
      sessions: 0,
      workingSets: 0,
      volumeKgReps: null,
      records: 0,
      adherence: null,
    });
  });

  it('counts adherence from due occurrences only (future and cancelled left out)', () => {
    const occ = [
      occurrence('2026-12-01', { status: 'completed' }),
      occurrence('2026-12-02', { status: 'missed' }),
      occurrence('2026-12-03', { status: 'cancelled' }),
      occurrence('2026-12-09'),
    ];
    const o = analyticsOverview({ sessions: [], occurrences: occ }, RANGE, TODAY);
    expect(o.adherence).toEqual({ completed: 1, due: 2, percent: 50 });
  });
});

describe('volume (G-02)', () => {
  it('lists each session with its kg·reps, newest first, warm-ups excluded', () => {
    const older = session('2026-12-01', [[10, 60]]);
    const rows = sessionVolumes([older, ac03()], RANGE);
    expect(rows.map((r) => [r.localDate, r.volumeKgReps])).toEqual([
      [TODAY, 1920],
      ['2026-12-01', 600],
    ]);
  });

  it('sums by Monday week and leaves a week with no sessions as null, not 0', () => {
    const weeks = weeklyVolumes([session('2026-11-23', [[10, 60]]), ac03()], {
      from: '2026-11-23',
      to: TODAY,
    });
    expect(weeks.map((w) => [w.week, w.volumeKgReps])).toEqual([
      ['2026-11-23', 600],
      ['2026-11-30', 1920],
    ]);
    const gap = weeklyVolumes([session('2026-11-16', [[10, 60]]), ac03()], {
      from: '2026-11-16',
      to: TODAY,
    });
    expect(gap.map((w) => w.volumeKgReps)).toEqual([600, null, 1920]);
  });
});

describe('progressionSeries (G-03, G-07)', () => {
  it('plots the daily maximum Epley v1 e1RM and leaves unlogged days as gaps', () => {
    const s = [session('2026-12-03', [[5, 70]]), ac03()];
    const [option] = strengthOptions(s);
    const series = progressionSeries(s, option!, { from: '2026-12-03', to: TODAY });
    expect(series.days.map((d) => d.date)).toEqual(['2026-12-03', '2026-12-04', TODAY]);
    expect(series.days[0]!.e1rm).toBeCloseTo(81.6667, 3);
    expect(series.days[1]!.e1rm).toBeNull();
    expect(series.days[2]!.e1rm).toBeCloseTo(101.3333, 3);
    expect(series.days[2]!.load).toBe(80);
  });

  it('lists the sets newest first with their own e1RM; warm-ups are not listed', () => {
    const s = [ac03()];
    const [option] = strengthOptions(s);
    const series = progressionSeries(s, option!, RANGE);
    expect(series.sets).toHaveLength(3);
    expect(series.sets[0]!.e1rm).toBeCloseTo(101.3333, 3);
  });

  it('estimates a v2 set up to 12 reps only, while an older set keeps its v1 estimate', () => {
    const old = session(TODAY, [[13, 20]]);
    const [option] = strengthOptions([old]);
    expect(progressionSeries([old], option!, RANGE).days.at(-1)!.e1rm).toBeCloseTo(28.6667, 3);
    const fresh = {
      ...old,
      sets: old.sets.map((s) => ({ ...s, e1rmFormula: 'epley.v2' as const })),
    };
    expect(progressionSeries([fresh], option!, RANGE).days.at(-1)!.e1rm).toBeNull();
  });

  it('has no e1RM above 30 reps (the formula is for 1 to 30)', () => {
    const s = [session(TODAY, [[31, 20]])];
    const [option] = strengthOptions(s);
    expect(progressionSeries(s, option!, RANGE).days.at(-1)!.e1rm).toBeNull();
  });
});

describe('viewFromParam', () => {
  it('accepts the six views and nothing else', () => {
    expect(viewFromParam('volume')).toBe('volume');
    expect(viewFromParam('formula')).toBe('formula');
    expect(viewFromParam('../x')).toBeNull();
    expect(viewFromParam(undefined)).toBeNull();
  });
});
