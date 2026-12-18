import {
  changesOf,
  editableSets,
  mergeDraft,
  outcomeOf,
  setRow,
  startDraft,
} from '../history/session-edit-model';
import { exercise, session } from './train-fixtures';

/** F-04 as plain data (AP-2): what the draft changes, what it leaves alone, and what the save recomputes (PRD 8.1, AC17). */
const bench = exercise();
const timed = exercise({
  id: '20000000-0000-4000-8000-000000000002',
  name: 'Plank',
  type: 'timed',
});

function pastBench() {
  return session(
    '2026-12-02',
    [
      [5, 100],
      [10, 90],
      [8, 80],
    ],
    { exercise: bench },
  );
}

describe('startDraft', () => {
  it('shows the stored load in the member unit and the reps as typed text, one row per live set', () => {
    const w = pastBench();
    const d = startDraft(w, 'kg');
    expect(editableSets(w).map((s) => d[s.id])).toEqual([
      { reps: '5', load: '100', removed: false },
      { reps: '10', load: '90', removed: false },
      { reps: '8', load: '80', removed: false },
    ]);
    expect(startDraft(w, 'lb')[w.sets[0]!.id]!.load).toBe('220.46');
  });
  it('skips sets that are already removed', () => {
    const w = pastBench();
    const gone = {
      ...w,
      sets: w.sets.map((s, i) => (i === 0 ? { ...s, deletedAt: w.endedAt } : s)),
    };
    expect(Object.keys(startDraft(gone, 'kg'))).toHaveLength(2);
  });
});

describe('changesOf', () => {
  it('is empty for an untouched draft, in either unit (the rounded lb text never drifts the stored kg)', () => {
    const w = pastBench();
    for (const unit of ['kg', 'lb'] as const) {
      expect(changesOf(w, startDraft(w, unit), unit)).toEqual({
        edits: [],
        removals: [],
        invalid: [],
      });
    }
  });
  it('turns a changed reps or load into the whole set with its other values kept, and a removal into an id', () => {
    const w = pastBench();
    const [a, b, c] = w.sets;
    let d = startDraft(w, 'kg');
    d = setRow(d, a!.id, { reps: '6', load: '102.5' });
    d = setRow(d, b!.id, { removed: true });
    const changes = changesOf(w, d, 'kg');
    expect(changes.removals).toEqual([b!.id]);
    expect(changes.edits).toEqual([{ ...a!, reps: 6, loadKg: 102.5 }]);
    expect(changes.edits.map((s) => s.id)).not.toContain(c!.id);
  });
  it('converts a typed pound load to kilograms', () => {
    const w = pastBench();
    const d = setRow(startDraft(w, 'lb'), w.sets[2]!.id, { load: '200' });
    expect(changesOf(w, d, 'lb').edits[0]?.loadKg).toBeCloseTo(90.718474, 6);
  });
  it('never edits a set that is also removed, and ignores its text', () => {
    const w = pastBench();
    const d = setRow(startDraft(w, 'kg'), w.sets[0]!.id, { reps: 'abc', removed: true });
    expect(changesOf(w, d, 'kg')).toEqual({ edits: [], removals: [w.sets[0]!.id], invalid: [] });
  });
  it.each([
    ['text for reps', { reps: 'many' }],
    ['no reps', { reps: '' }],
    ['zero reps', { reps: '0' }],
    ['a fractional rep', { reps: '5.5' }],
    ['a negative load', { load: '-5' }],
    ['text for the load', { load: 'heavy' }],
    ['an exponent as reps', { reps: '1e2' }],
    ['hex as the load', { load: '0x10' }],
    ['negative reps', { reps: '-3' }],
    ['a sign on the load', { load: '+80' }],
  ])('flags %s and sends nothing for it', (_name, patch) => {
    const w = pastBench();
    const id = w.sets[1]!.id;
    const changes = changesOf(w, setRow(startDraft(w, 'kg'), id, patch), 'kg');
    expect(changes.invalid).toEqual([id]);
    expect(changes.edits).toEqual([]);
  });
  it('leaves timed work to the set screen: no row of it is editable here', () => {
    const w = session('2026-12-02', [[1, null]], { exercise: timed });
    expect(changesOf(w, startDraft(w, 'kg'), 'kg').edits).toEqual([]);
    const typedOver = setRow(startDraft(w, 'kg'), w.sets[0]!.id, { reps: '5', load: '20' });
    expect(changesOf(w, typedOver, 'kg')).toEqual({ edits: [], removals: [], invalid: [] });
  });
  it('is not an edit to type the same numbers again', () => {
    const w = pastBench();
    const d = setRow(startDraft(w, 'kg'), w.sets[0]!.id, { reps: '5.0', load: '100.00' });
    expect(changesOf(w, d, 'kg').edits).toEqual([]);
  });
});

describe('typed numbers', () => {
  it('reads a decimal comma as a decimal point', () => {
    const w = pastBench();
    const d = setRow(startDraft(w, 'kg'), w.sets[0]!.id, { load: '102,5' });
    expect(changesOf(w, d, 'kg').edits[0]?.loadKg).toBe(102.5);
  });
  it('lets a zero load through for bodyweight work, and flags an empty load on a loaded lift', () => {
    const w = pastBench();
    const d = setRow(startDraft(w, 'kg'), w.sets[0]!.id, { load: '' });
    const out = changesOf(w, d, 'kg');
    expect(out.edits.length + out.invalid.length).toBe(1);
  });
});

describe('mergeDraft', () => {
  it('lays what was touched over the workout as it is now, so an untouched row follows a sync', () => {
    const w = pastBench();
    const [a, b] = w.sets;
    const touched = { [a!.id]: { reps: '9' } };
    const synced = { ...w, sets: w.sets.map((s) => (s.id === b!.id ? { ...s, reps: 12 } : s)) };
    const d = mergeDraft(startDraft(synced, 'kg'), touched);
    expect(d[a!.id]!.reps).toBe('9');
    expect(d[b!.id]!.reps).toBe('12');
    expect(changesOf(synced, d, 'kg').edits.map((e) => e.id)).toEqual([a!.id]);
  });
  it('ignores a touched row the workout no longer has', () => {
    const w = pastBench();
    expect(Object.keys(mergeDraft(startDraft(w, 'kg'), { gone: { reps: '1' } }))).toHaveLength(3);
  });
});

describe('setRow', () => {
  it('returns a new draft and leaves the old one alone', () => {
    const w = pastBench();
    const d = startDraft(w, 'kg');
    const next = setRow(d, w.sets[0]!.id, { reps: '9' });
    expect(d[w.sets[0]!.id]!.reps).toBe('5');
    expect(next[w.sets[0]!.id]!.reps).toBe('9');
  });
  it('ignores an unknown set', () => {
    const w = pastBench();
    const d = startDraft(w, 'kg');
    expect(setRow(d, 'nope', { reps: '9' })).toBe(d);
  });
});

describe('outcomeOf (AC17: what recomputed)', () => {
  it('says the record did not move when another session holds it, and the workout is gone from it', () => {
    const before = pastBench();
    const other = session('2026-11-20', [[8, 140]], { exercise: bench });
    const after = {
      ...before,
      sets: before.sets.map((s) => ({ ...s, deletedAt: '2026-12-05T06:00:00Z' })),
    };
    const o = outcomeOf([before, other], [after, other], before.id);
    expect(o.records[0]).toMatchObject({ name: 'Bench press', moved: false });
    expect(o.volume.after).toBeNull();
  });
  it('reports a record that vanishes when it was the only one', () => {
    const before = pastBench();
    const after = {
      ...before,
      sets: before.sets.map((s) => ({ ...s, deletedAt: '2026-12-05T06:00:00Z' })),
    };
    const o = outcomeOf([before], [after], before.id);
    expect(o.records[0]).toMatchObject({ after: null, moved: true });
  });
  it('refuses a workout that is not in the history', () => {
    const w = pastBench();
    expect(() => outcomeOf([w], [w], 'nope')).toThrow('Workout not found');
  });
  it('names the volume and the best e1RM before and after, and the record moving to the next best set', () => {
    const before = pastBench();
    const strongest = before.sets[1]!; // 90 x 10 has the best e1RM (120)
    const after = {
      ...before,
      sets: before.sets.map((s) =>
        s.id === strongest.id ? { ...s, deletedAt: '2026-12-05T06:00:00Z' } : s,
      ),
    };
    const o = outcomeOf([before], [after], before.id);
    expect(o.volume).toEqual({ before: 500 + 900 + 640, after: 500 + 640 });
    expect(o.workingSets).toEqual({ before: 3, after: 2 });
    expect(o.records).toHaveLength(1);
    expect(o.records[0]).toMatchObject({ name: 'Bench press', moved: true });
    expect(o.records[0]!.before!).toBeCloseTo(120, 6);
    expect(o.records[0]!.after!).toBeCloseTo(116.666667, 5);
  });
  it('says nothing moved when only a lighter set changed', () => {
    const before = pastBench();
    const weakest = before.sets[2]!;
    const after = {
      ...before,
      sets: before.sets.map((s) => (s.id === weakest.id ? { ...s, reps: 6, revision: 2 } : s)),
    };
    const o = outcomeOf([before], [after], before.id);
    expect(o.records.every((r) => !r.moved)).toBe(true);
    expect(o.volume).toEqual({ before: 2040, after: 500 + 900 + 480 });
  });
  it('counts the rest of the history: another session can hold the record', () => {
    const before = pastBench();
    const other = session('2026-11-20', [[8, 110]], { exercise: bench });
    const after = { ...before, sets: [] };
    const o = outcomeOf([before, other], [after, other], before.id);
    expect(o.records[0]!.after!).toBeCloseTo(110 * (1 + 8 / 30), 6);
  });
  it('gives null volume for a workout with no external-load set, never zero', () => {
    const w = session('2026-12-02', [[1, null]], { exercise: timed });
    expect(outcomeOf([w], [w], w.id).volume).toEqual({ before: null, after: null });
  });
});
