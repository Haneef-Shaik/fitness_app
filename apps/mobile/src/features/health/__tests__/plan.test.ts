import type { BodyEntry } from '@fitlog/domain';
import { planExport, planImport } from '../plan';
import { markerFor, type HealthWeight } from '../types';

const OWNER = '00000000-0000-4000-8000-000000000001';
const NOW = Date.parse('2027-01-11T12:00:00.000Z');
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

function entry(n: number, over: Partial<BodyEntry> = {}): BodyEntry {
  return {
    id: id(n),
    ownerId: OWNER,
    measuredAt: '2027-01-10T02:00:00.000Z',
    localDate: '2027-01-10',
    timezone: 'Asia/Kolkata',
    weightKg: 71.4,
    bodyFat: null,
    measurements: {},
    notes: '',
    deletedAt: null,
    revision: 1,
    source: null,
    externalId: null,
    sourceApp: null,
    ...over,
  };
}
const record = (over: Partial<HealthWeight> = {}): HealthWeight => ({
  externalId: 'hc-1',
  measuredAt: '2027-01-10T20:00:00.000Z',
  weightKg: 70.25,
  sourceApp: 'com.example.scale',
  marker: null,
  ...over,
});
let made = 0;
const planned = (
  records: HealthWeight[],
  entries: BodyEntry[] = [],
  skipped: readonly string[] = [],
) =>
  planImport(records, entries, {
    source: 'health_connect',
    ownerId: OWNER,
    timezone: 'Asia/Kolkata',
    now: NOW,
    newId: () => id(900 + made++),
    skipped,
  });
const plan = (records: HealthWeight[], entries: BodyEntry[] = []) =>
  planned(records, entries).drafts;

describe('planImport', () => {
  it('makes a body entry that keeps the source, external id, source app and the local date', () => {
    const [made1] = plan([record()]);
    expect(made1).toMatchObject({
      ownerId: OWNER,
      weightKg: 70.25,
      measuredAt: '2027-01-10T20:00:00.000Z',
      // 20:00 UTC is 01:30 the next day in Kolkata.
      localDate: '2027-01-11',
      timezone: 'Asia/Kolkata',
      source: 'health_connect',
      externalId: 'hc-1',
      sourceApp: 'com.example.scale',
      bodyFat: null,
      measurements: {},
      notes: '',
    });
  });

  it('never reads back a record FitLog wrote, whichever account or install wrote it', () => {
    expect(plan([record({ marker: markerFor(id(1)) })])).toEqual([]);
    expect(plan([record({ marker: markerFor(id(555)) })])).toEqual([]);
    // Another app's own id is not a FitLog marker.
    expect(plan([record({ marker: 'scale-app:42' })])).toHaveLength(1);
  });

  it('skips an external id already imported from that source, deleted entries included', () => {
    const imported = entry(1, { source: 'health_connect', externalId: 'hc-1' });
    expect(plan([record()], [imported])).toEqual([]);
    expect(plan([record()], [{ ...imported, deletedAt: '2027-01-11T00:00:00.000Z' }])).toEqual([]);
    expect(plan([record()], [{ ...imported, source: 'apple_health' }])).toHaveLength(1);
  });

  it('skips a copy of a weight already here: the same instant and weight', () => {
    const typed = entry(1, { measuredAt: '2027-01-10T20:00:00+00:00', weightKg: 70.25 });
    expect(plan([record()], [typed])).toEqual([]);
    expect(plan([record({ weightKg: 70.4 })], [typed])).toHaveLength(1);
    expect(plan([record({ measuredAt: '2027-01-10T20:00:01.000Z' })], [typed])).toHaveLength(1);
  });

  it('takes one of two records with one id', () => {
    expect(plan([record(), record({ weightKg: 71 })])).toHaveLength(1);
  });

  it('takes one of two records with different ids, the same instant and weight', () => {
    const out = planned([
      record(),
      record({ externalId: 'hc-2', sourceApp: 'com.example.mirror' }),
    ]);
    expect(out.drafts.map((e) => e.externalId)).toEqual(['hc-1']);
    expect(out.copies).toEqual(['hc-2']);
  });

  it('names the copies of a weight already here, and leaves out a copy named before', () => {
    const typed = entry(1, { measuredAt: '2027-01-10T20:00:00.000Z', weightKg: 70.25 });
    expect(planned([record()], [typed]).copies).toEqual(['hc-1']);
    // The entry was corrected since: the copy of its old value stays out.
    expect(planned([record()], [{ ...typed, weightKg: 69 }], ['hc-1']).drafts).toEqual([]);
  });

  it('does not bring back a deleted typed weight through an unmarked copy', () => {
    const gone = entry(1, {
      measuredAt: '2027-01-10T20:00:00.000Z',
      weightKg: 70.25,
      deletedAt: '2027-01-11T00:00:00.000Z',
    });
    expect(plan([record()], [gone])).toEqual([]);
  });

  it('calls weights within ten grams at one instant the same, and no further apart', () => {
    const typed = entry(1, { measuredAt: '2027-01-10T20:00:00.000Z', weightKg: 70.25 });
    expect(plan([record({ weightKg: 70.255 })], [typed])).toEqual([]);
    expect(plan([record({ weightKg: 70.27 })], [typed])).toHaveLength(1);
  });

  it('takes a record at each limit', () => {
    const out = plan([
      record({ externalId: 'heaviest', weightKg: 500 }),
      record({ externalId: 'x'.repeat(200) }),
      record({ externalId: 'soon', measuredAt: '2027-01-11T12:04:00.000Z' }),
    ]);
    expect(out).toHaveLength(3);
  });

  it('leaves out a record that cannot be stored, and keeps the rest', () => {
    const bad = [
      record({ externalId: 'zero', weightKg: 0 }),
      record({ externalId: 'heavy', weightKg: 500.5 }),
      record({ externalId: 'nan', weightKg: Number.NaN }),
      record({ externalId: 'future', measuredAt: '2027-01-11T12:10:00.000Z' }),
      record({ externalId: 'when', measuredAt: 'yesterday' }),
      record({ externalId: '' }),
      record({ externalId: 'x'.repeat(201) }),
    ];
    const out = plan([...bad, record({ externalId: 'good' })]);
    expect(out.map((e) => e.externalId)).toEqual(['good']);
  });

  it('rounds to a gram, and drops an over-long source app name rather than the weight', () => {
    const [out] = plan([record({ weightKg: 70.123456, sourceApp: 'x'.repeat(201) })]);
    expect(out?.weightKg).toBe(70.123);
    expect(out?.sourceApp).toBeNull();
  });
});

describe('planExport', () => {
  const since = '2027-01-01T00:00:00.000Z';

  it('writes a typed weight with its marker and revision', () => {
    expect(planExport([entry(1, { revision: 3 })], {}, since)).toEqual({
      writes: [
        {
          entryId: id(1),
          marker: markerFor(id(1)),
          version: 3,
          measuredAt: '2027-01-10T02:00:00.000Z',
          weightKg: 71.4,
        },
      ],
      removes: [],
    });
  });

  it('never writes an imported weight back to a health store', () => {
    const entries = [
      entry(1, { source: 'health_connect', externalId: 'hc-1' }),
      entry(2, { source: 'apple_health', externalId: 'ah-1' }),
    ];
    expect(planExport(entries, {}, since).writes).toEqual([]);
  });

  it('writes again only after an edit', () => {
    const entries = [entry(1, { revision: 2 })];
    expect(planExport(entries, { [id(1)]: 2 }, since).writes).toEqual([]);
    expect(planExport(entries, { [id(1)]: 1 }, since).writes).toHaveLength(1);
  });

  it('writes again a copy whose entry was moved to before the window', () => {
    const moved = entry(1, { measuredAt: '2026-12-01T00:00:00.000Z', revision: 2 });
    expect(planExport([moved], { [id(1)]: 1 }, since).writes).toMatchObject([
      { measuredAt: '2026-12-01T00:00:00.000Z', version: 2 },
    ]);
  });

  it('writes nothing without a weight, when deleted, or from before the window', () => {
    const entries = [
      entry(1, { weightKg: null, notes: 'waist only' }),
      entry(2, { deletedAt: '2027-01-11T00:00:00.000Z' }),
      entry(3, { measuredAt: '2026-12-01T00:00:00.000Z' }),
    ];
    expect(planExport(entries, {}, since)).toEqual({ writes: [], removes: [] });
  });

  it('removes a copy it wrote once the entry is deleted or its weight cleared, and nothing else', () => {
    const entries = [
      entry(1, { deletedAt: '2027-01-11T00:00:00.000Z' }),
      entry(2, { weightKg: null, notes: 'x' }),
      entry(3, { deletedAt: '2027-01-11T00:00:00.000Z' }),
      entry(4),
    ];
    const plan_ = planExport(entries, { [id(1)]: 1, [id(2)]: 1, [id(4)]: 1, [id(77)]: 1 }, since);
    expect(plan_.removes).toEqual([id(1), id(2)]);
  });
});
