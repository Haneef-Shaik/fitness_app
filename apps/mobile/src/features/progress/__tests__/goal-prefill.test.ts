/** G1: a new goal fills in what the app knows, until the member changes it. */
import { bodyGoalName, goalName, startingWeight, strengthGoalName } from '../goal-prefill';
import { validateGoalDraft } from '../goal-model';
import { body, TODAY } from './member-fixtures';

const draft = {
  type: 'loss',
  name: '',
  nameEdited: '',
  baseline: '',
  baselineEdited: '',
  baselineKg: '',
  baselineFrom: '',
  target: '',
  rangeMin: '',
  rangeMax: '',
};
const weighIns = [body('2026-12-01', 80), body('2026-12-04', 78.6)];

describe('starting weight', () => {
  it('is the latest weigh-in, with its day, and keeps the exact kilograms in pounds', () => {
    expect(startingWeight(draft, weighIns, 'kg')).toEqual({
      text: '78.6',
      kg: 78.6,
      from: '2026-12-04',
    });
    expect(startingWeight(draft, weighIns, 'lb')).toEqual({
      text: '173.28',
      kg: 78.6,
      from: '2026-12-04',
    });
  });

  it('is what the member typed, and stays empty once cleared', () => {
    const typed = { ...draft, baseline: '81,5', baselineEdited: 'yes' };
    expect(startingWeight(typed, weighIns, 'kg')).toEqual({ text: '81,5', kg: 81.5, from: null });
    expect(startingWeight({ ...typed, baseline: '' }, weighIns, 'kg')).toEqual({
      text: '',
      kg: null,
      from: null,
    });
  });

  it('is empty with no weigh-in, and what was sent wins over a later weigh-in', () => {
    expect(startingWeight(draft, [], 'kg')).toEqual({ text: '', kg: null, from: null });
    const sent = { ...draft, baseline: '78.6', baselineEdited: 'yes', baselineKg: '78.6' };
    expect(startingWeight(sent, [...weighIns, body(TODAY, 77)], 'kg').kg).toBe(78.6);
  });

  it('still says which weigh-in it came from after a send that failed', () => {
    const sent = { ...draft, baseline: '78.6', baselineKg: '78.6', baselineFrom: '2026-12-04' };
    expect(startingWeight(sent, [...weighIns, body(TODAY, 77)], 'kg')).toEqual({
      text: '78.6',
      kg: 78.6,
      from: '2026-12-04',
    });
  });
});

describe('goal name', () => {
  it('follows the target until the member types a name', () => {
    expect(bodyGoalName(draft, 'kg')).toBe('');
    expect(bodyGoalName({ ...draft, target: '75' }, 'kg')).toBe('Reach 75 kg');
    expect(
      bodyGoalName({ ...draft, type: 'maintenance', rangeMin: '70', rangeMax: '74' }, 'kg'),
    ).toBe('Stay between 70 and 74 kg');
    expect(goalName({ ...draft, name: 'My cut' }, 'Reach 75 kg')).toBe('My cut');
    expect(goalName({ ...draft, nameEdited: 'yes' }, 'Reach 75 kg')).toBe('');
    expect(goalName(draft, 'Reach 75 kg')).toBe('Reach 75 kg');
  });

  it('names a strength goal by its exercise and what it aims for', () => {
    const d = { ...draft, type: 'strength', target: '100' };
    expect(strengthGoalName(d, 'Bench press', 'max_load', null, 'kg')).toBe('Bench press: 100 kg');
    expect(strengthGoalName(d, 'Bench press', 'e1rm', null, 'lb')).toBe('Bench press: 100 lb');
    expect(strengthGoalName({ ...d, target: '12' }, 'Bench press', 'reps', 60, 'kg')).toBe(
      'Bench press: 12 reps at 60 kg',
    );
  });
});

it('refuses a target on the wrong side of the start', () => {
  const d = { ...draft, name: 'x', baseline: '80', deadline: '' };
  expect(validateGoalDraft('loss', { ...d, target: '85' }, TODAY)).toEqual({
    ok: false,
    error: 'goalErrLossTarget',
  });
  expect(validateGoalDraft('gain', { ...d, target: '75' }, TODAY)).toEqual({
    ok: false,
    error: 'goalErrGainTarget',
  });
});
