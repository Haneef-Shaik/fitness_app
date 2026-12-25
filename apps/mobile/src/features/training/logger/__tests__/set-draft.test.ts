import { draftFrom, draftToInput, stepDraft, type SetDraft } from '../set-draft';
import { exercise, instance } from './logger-fixtures';

const bench = instance(exercise());
const plank = instance(exercise({ type: 'timed', loadBasis: 'none', name: 'Plank' }));
const pullUp = instance(exercise({ type: 'bodyweight', loadBasis: 'none', name: 'Pull-up' }));
const empty = { loadKg: null, reps: null, durationSeconds: null, distanceMetres: null };

describe('draftFrom', () => {
  it('shows a prefilled load in the member unit, and empty fields as empty', () => {
    expect(draftFrom({ ...empty, loadKg: 80, reps: 8 }, 'kg')).toMatchObject({
      load: '80',
      reps: '8',
      duration: '',
    });
    expect(draftFrom({ ...empty, loadKg: 45.359237 }, 'lb')).toMatchObject({ load: '100' });
    expect(draftFrom(empty, 'kg')).toMatchObject({ load: '', reps: '', type: 'working' });
  });
});

describe('stepDraft', () => {
  const draft = draftFrom({ ...empty, loadKg: 80, reps: 8 }, 'kg');
  it('steps load by 2.5 kg or 5 lb and reps by one, never below zero or one', () => {
    expect(stepDraft(draft, 'load', 1, 'kg').load).toBe('82.5');
    expect(stepDraft(draft, 'load', -1, 'kg').load).toBe('77.5');
    expect(stepDraft({ ...draft, load: '100' }, 'load', 1, 'lb').load).toBe('105');
    expect(stepDraft({ ...draft, load: '1' }, 'load', -1, 'kg').load).toBe('0');
    expect(stepDraft(draft, 'reps', 1, 'kg').reps).toBe('9');
    expect(stepDraft({ ...draft, reps: '1' }, 'reps', -1, 'kg').reps).toBe('1');
    expect(stepDraft({ ...draft, reps: '' }, 'reps', 1, 'kg').reps).toBe('1');
  });

  it('counts from the 0 an empty field shows, so the first + always moves the figure', () => {
    const blank = draftFrom(empty, 'kg');
    expect(stepDraft(blank, 'load', 1, 'kg').load).toBe('2.5');
    expect(stepDraft(blank, 'load', 1, 'lb').load).toBe('5');
    expect(stepDraft(blank, 'load', -1, 'kg').load).toBe('0');
    expect(stepDraft(blank, 'reps', -1, 'kg').reps).toBe('1');
    expect(stepDraft(blank, 'duration', 1, 'kg').duration).toBe('5');
    expect(stepDraft(blank, 'distance', 1, 'kg').distance).toBe('50');
  });

  it('returns a new draft and leaves the old one as it was', () => {
    const next = stepDraft(draft, 'reps', 1, 'kg');
    expect(next).not.toBe(draft);
    expect(draft.reps).toBe('8');
  });
});

describe('draftToInput', () => {
  const base: SetDraft = {
    load: '80',
    reps: '8',
    duration: '',
    distance: '',
    rpe: '',
    rir: '',
    notes: '',
    type: 'working',
  };

  it('turns a resistance draft into canonical kilograms', () => {
    expect(draftToInput(base, bench, 'kg')).toEqual({
      ok: true,
      input: {
        instanceId: bench.id,
        loadKg: 80,
        reps: 8,
        durationSeconds: null,
        distanceMetres: null,
        rpe: null,
        rir: null,
        type: 'working',
        notes: '',
      },
    });
    const lb = draftToInput({ ...base, load: '100' }, bench, 'lb');
    expect(lb.ok && lb.input.loadKg).toBeCloseTo(45.359237, 6);
  });

  it('accepts a decimal comma, RPE in halves and an RIR', () => {
    const result = draftToInput({ ...base, load: '82,5', rpe: '8.5', rir: '2' }, bench, 'kg');
    expect(result).toMatchObject({ ok: true, input: { loadKg: 82.5, rpe: 8.5, rir: 2 } });
  });

  it('refuses what the exercise needs but is missing, and values outside PRD 7.2', () => {
    expect(draftToInput({ ...base, reps: '' }, bench, 'kg').ok).toBe(false);
    expect(draftToInput({ ...base, load: '' }, bench, 'kg').ok).toBe(false);
    expect(draftToInput({ ...base, reps: '0' }, bench, 'kg').ok).toBe(false);
    expect(draftToInput({ ...base, reps: '8.5' }, bench, 'kg').ok).toBe(false);
    expect(draftToInput({ ...base, load: '2001' }, bench, 'kg').ok).toBe(false);
    expect(draftToInput({ ...base, load: 'abc' }, bench, 'kg').ok).toBe(false);
    expect(draftToInput({ ...base, rpe: '8.3' }, bench, 'kg').ok).toBe(false);
    expect(draftToInput({ ...base, rir: '11' }, bench, 'kg').ok).toBe(false);
    expect(draftToInput({ ...base, duration: '', reps: '' }, plank, 'kg').ok).toBe(false);
  });

  it('keeps only the fields the exercise uses', () => {
    expect(draftToInput({ ...base, load: '', reps: '12' }, pullUp, 'kg')).toMatchObject({
      ok: true,
      input: { loadKg: null, reps: 12, durationSeconds: null },
    });
    expect(draftToInput({ ...base, duration: '45' }, plank, 'kg')).toMatchObject({
      ok: true,
      input: { reps: null, loadKg: null, durationSeconds: 45 },
    });
  });
});
