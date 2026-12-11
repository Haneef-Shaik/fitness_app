/** I-02/I-03/I-04/I-06: body series without interpolation, entry validation and tracked fields (SC-3, AC19). */
import {
  BODY_FIELDS,
  DEFAULT_FIELDS,
  bodyChange,
  bodySeries,
  metricEntries,
  metricFromParam,
  parseFields,
  rangeDates,
  validateBodyDraft,
} from '../body-model';
import { body, TODAY } from './member-fixtures';

const draft = (over: Partial<Record<string, string>> = {}) => ({
  weight: '',
  bodyFat: '',
  waist: '',
  chest: '',
  arm: '',
  thigh: '',
  notes: '',
  ...over,
});
const units = { weightUnit: 'kg' as const, lengthUnit: 'cm' as const };

describe('body series (AC19)', () => {
  const entries = [
    body('2026-12-01', 80),
    body('2026-12-03', 79.4, { measuredAt: '2026-12-03T01:00:00Z' }),
    body('2026-12-03', 79, { measuredAt: '2026-12-03T05:00:00Z' }),
    body('2026-12-05', 78),
    body('2026-12-04', 70, { deletedAt: '2026-12-04T09:00:00Z' }),
  ];

  it('has one point per day: the latest value of the day, null for a day not measured', () => {
    const series = bodySeries(entries, 'weight', '2026-12-01', '2026-12-05');
    expect(series.map((p) => [p.date, p.value])).toEqual([
      ['2026-12-01', 80],
      ['2026-12-02', null],
      ['2026-12-03', 79],
      ['2026-12-04', null],
      ['2026-12-05', 78],
    ]);
  });

  it('gives the seven-day mean of measured days only, with its count', () => {
    const last = bodySeries(entries, 'weight', '2026-12-05', '2026-12-05')[0]!;
    expect(last.average?.value).toBeCloseTo(79);
    expect(last.average?.count).toBe(3);
  });

  it('states a change only between two measured days', () => {
    expect(bodyChange(bodySeries(entries, 'weight', '2026-12-01', '2026-12-05'))).toEqual({
      start: { date: '2026-12-01', value: 80 },
      end: { date: '2026-12-05', value: 78 },
      change: -2,
    });
    expect(bodyChange(bodySeries(entries, 'weight', '2026-12-04', '2026-12-05'))).toBeNull();
    expect(bodyChange(bodySeries([], 'weight', '2026-12-01', '2026-12-05'))).toBeNull();
  });

  it('lists the live entries that hold the metric, newest first', () => {
    const list = metricEntries([...entries, body('2026-12-02', null, { bodyFat: 18 })], 'weight');
    expect(list.map((e) => e.weightKg)).toEqual([78, 79, 79.4, 80]);
  });

  it('reads waist and other fields as measurements, and refuses an unknown route value', () => {
    expect(metricFromParam('weight')).toBe('weight');
    expect(metricFromParam('bodyFat')).toBe('bodyFat');
    expect(metricFromParam('waist')).toBe('measurement:waist');
    expect(metricFromParam('../x')).toBeNull();
    expect(metricFromParam(undefined)).toBeNull();
  });

  it('turns a range choice into dates ending today; a custom range must be real and in order', () => {
    expect(rangeDates('7', '2026-12-05')).toEqual({ from: '2026-11-29', to: '2026-12-05' });
    expect(rangeDates('90', '2026-12-05')).toEqual({ from: '2026-09-07', to: '2026-12-05' });
    expect(rangeDates('custom', '2026-12-05', { from: '2026-11-01', to: '2026-11-30' })).toEqual({
      from: '2026-11-01',
      to: '2026-11-30',
    });
    expect(rangeDates('custom', '2026-12-05', { from: '2026-11-30', to: '2026-11-01' })).toBeNull();
    expect(rangeDates('custom', '2026-12-05', { from: '2026-02-31', to: '2026-03-02' })).toBeNull();
  });
});

describe('body entry validation (PRD 11.1)', () => {
  it('needs at least one value or a note', () => {
    expect(validateBodyDraft(draft(), units, null)).toEqual({ ok: false, error: 'bodyErrEmpty' });
    expect(validateBodyDraft(draft({ notes: 'Felt light' }), units, null)).toMatchObject({
      ok: true,
      weightKg: null,
      notes: 'Felt light',
    });
  });

  it('keeps weight and lengths above 0 and at most 500, body fat from 0 to 100', () => {
    expect(validateBodyDraft(draft({ weight: '0' }), units, null)).toMatchObject({
      error: 'bodyErrWeightRange',
    });
    expect(validateBodyDraft(draft({ weight: '501' }), units, null)).toMatchObject({
      error: 'bodyErrWeightRange',
    });
    expect(validateBodyDraft(draft({ bodyFat: '101' }), units, null)).toMatchObject({
      error: 'bodyErrFatRange',
    });
    expect(validateBodyDraft(draft({ waist: '0' }), units, null)).toMatchObject({
      error: 'bodyErrLengthRange',
    });
    expect(validateBodyDraft(draft({ weight: 'abc' }), units, null)).toMatchObject({
      error: 'bodyErrNumber',
    });
  });

  it('stores kilograms and centimetres whatever the member types in', () => {
    const result = validateBodyDraft(
      draft({ weight: '176,4', waist: '33' }),
      { weightUnit: 'lb', lengthUnit: 'in' },
      null,
    );
    expect(result.ok && result.weightKg).toBeCloseTo(80.0137, 3);
    expect(result.ok && result.measurements.waist).toBeCloseTo(83.82, 2);
  });

  it('warns on a change of more than a tenth from the last weight, and still allows it', () => {
    expect(validateBodyDraft(draft({ weight: '90' }), units, 78)).toMatchObject({
      ok: true,
      warning: true,
    });
    expect(validateBodyDraft(draft({ weight: '79' }), units, 78)).toMatchObject({
      ok: true,
      warning: false,
    });
  });
});

describe('tracked fields (I-06)', () => {
  it('tracks weight, body fat and waist by default and repairs a stored list', () => {
    expect(parseFields(null)).toEqual(DEFAULT_FIELDS);
    expect(DEFAULT_FIELDS).toEqual(['weight', 'bodyFat', 'waist']);
    expect(parseFields(['chest', 'nope', 'chest', 'weight'])).toEqual(['weight', 'chest']);
    expect(BODY_FIELDS).toEqual(['weight', 'bodyFat', 'waist', 'chest', 'arm', 'thigh']);
  });
});

describe('AC19 latest daily value (SC-3 review)', () => {
  it('takes the reading measured latest, not the list order or the lowest value', () => {
    const later = body(TODAY, 79, { measuredAt: `${TODAY}T10:00:00Z` });
    const earlier = body(TODAY, 78, { measuredAt: `${TODAY}T02:00:00Z` });
    const [day] = bodySeries([later, earlier], 'weight', TODAY, TODAY);
    expect(day!.value).toBe(79);
  });
});
