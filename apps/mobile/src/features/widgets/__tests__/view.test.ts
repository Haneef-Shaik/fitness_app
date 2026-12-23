import { widgetView } from '../view';
import type { WidgetSnapshot } from '../snapshot';
import { NOW, TODAY, USER, ZONE } from './fixtures';

const snapshot = (over: Partial<WidgetSnapshot> = {}): WidgetSnapshot => ({
  version: 1,
  userId: USER,
  date: TODAY,
  timezone: ZONE,
  locale: 'en',
  asOf: NOW.toISOString(),
  workout: { state: 'planned', name: 'Leg day', exercises: 3 },
  protein: { grams: 86, target: 140, incomplete: false },
  lockDetails: false,
  ...over,
});

const figures = (over: Partial<WidgetSnapshot> = {}, surface: 'home' | 'lock' = 'home') => {
  const view = widgetView(snapshot(over), surface, NOW, 'en');
  if (view.kind !== 'figures') throw new Error(`expected figures, got ${view.kind}`);
  return view;
};

describe('widgetView', () => {
  it('asks to open the app when nothing has been saved, in the given language', () => {
    expect(widgetView(null, 'home', NOW, 'en')).toMatchObject({
      kind: 'setup',
      title: 'FitLog',
      hint: 'Open FitLog to set up',
    });
    expect(widgetView(null, 'home', NOW, 'hi')).toMatchObject({ kind: 'setup' });
    expect(JSON.stringify(widgetView(null, 'home', NOW, 'hi'))).toMatch(/[\u0900-\u097F]/);
  });

  it('always carries the absolute date and time of its figures, never a bare "today"', () => {
    const view = figures();
    expect(view.date).toBe('Thu 24 Dec');
    expect(view.asOf).toBe('As of 9:40 pm');
  });

  it('shows the planned workout and protein against the target', () => {
    const view = figures();
    expect(view.workout).toEqual({
      state: 'planned',
      label: 'Planned',
      title: 'Leg day',
      detail: '3 exercises',
    });
    expect(view.protein).toEqual({
      label: 'Protein',
      amount: '86 g',
      target: 'of 140 g',
      note: null,
      ratio: 86 / 140,
    });
  });

  it.each([
    [
      { state: 'active' as const, name: 'Push day', sets: 1 },
      'In progress',
      'Push day',
      '1 set logged',
    ],
    [
      { state: 'active' as const, name: 'Push day', sets: 5 },
      'In progress',
      'Push day',
      '5 sets logged',
    ],
    [{ state: 'done' as const, name: null, sets: 2 }, 'Done', 'Workout', '2 sets logged'],
    [{ state: 'planned' as const, name: null, exercises: null }, 'Planned', 'Workout', null],
    [{ state: 'none' as const }, 'Workout', 'Nothing planned', 'Tap to start one'],
  ])('describes a %s workout', (workout, label, title, detail) => {
    expect(figures({ workout }).workout).toMatchObject({ label, title, detail });
  });

  it('shows no workout block when it could not be read', () => {
    expect(figures({ workout: null }).workout).toBeNull();
    expect(figures({ protein: null }).protein).toBeNull();
  });

  it('never draws unknown protein as zero', () => {
    const view = figures({ protein: { grams: null, target: 140, incomplete: false } });
    expect(view.protein).toMatchObject({ amount: '—', note: 'Nothing logged', ratio: null });
    expect(JSON.stringify(view.protein)).not.toMatch(/\b0 g/);
  });

  it('says a partly stated total is a lower bound and draws no ring share for it', () => {
    const view = figures({ protein: { grams: 20, target: 140, incomplete: true } });
    expect(view.protein).toMatchObject({
      amount: '≥20 g',
      note: 'At least; some food has no protein',
      ratio: null,
    });
    const unstated = figures({ protein: { grams: null, target: null, incomplete: true } });
    expect(unstated.protein).toMatchObject({
      amount: '—',
      note: 'Protein not stated',
      target: null,
    });
  });

  it('caps the ring at a full turn', () => {
    expect(
      figures({ protein: { grams: 200, target: 140, incomplete: false } }).protein?.ratio,
    ).toBe(1);
  });

  it('writes a spoken sentence carrying every figure and its time', () => {
    const view = figures();
    for (const part of ['Thu 24 Dec', '9:40 pm', 'Leg day', '86 g', '140 g'])
      expect(view.spoken).toContain(part);
  });

  describe('stale figures', () => {
    const tomorrow = new Date('2026-12-25T00:05:00+05:30');

    it('drops every figure once the member’s date has moved on, and says when it was last updated', () => {
      const view = widgetView(snapshot(), 'home', tomorrow, 'en');
      expect(view).toEqual({
        kind: 'stale',
        title: 'A new day',
        hint: 'Open FitLog to see it',
        updated: 'Last updated Thu 24 Dec, 9:40 pm',
      });
      expect(JSON.stringify(view)).not.toMatch(/Leg day|86|140/);
    });

    it('turns stale at the member’s midnight, not the UTC one', () => {
      const justBefore = new Date('2026-12-24T23:59:00+05:30');
      expect(widgetView(snapshot(), 'home', justBefore, 'en').kind).toBe('figures');
      expect(widgetView(snapshot(), 'home', new Date('2026-12-25T00:00:00+05:30'), 'en').kind).toBe(
        'stale',
      );
    });

    it('treats figures from a later date (a moved clock) as stale too', () => {
      const earlier = new Date('2026-12-23T10:00:00+05:30');
      expect(widgetView(snapshot(), 'home', earlier, 'en').kind).toBe('stale');
    });
  });

  describe('lock screen privacy', () => {
    it('by default shows no workout, figure or time on the lock screen', () => {
      const view = widgetView(snapshot(), 'lock', NOW, 'en');
      expect(view).toEqual({
        kind: 'private',
        title: 'Tap to see today',
        hint: 'Details are hidden on the lock screen',
      });
      expect(JSON.stringify(view)).not.toMatch(/Leg day|86|140|9:40/);
    });

    it('stays private when stale, so not even the date of the last use shows', () => {
      const view = widgetView(snapshot(), 'lock', new Date('2026-12-25T09:00:00+05:30'), 'en');
      expect(view.kind).toBe('private');
    });

    it('shows the figures once the member has chosen to', () => {
      expect(figures({ lockDetails: true }, 'lock').protein?.amount).toBe('86 g');
    });

    it('never hides anything on the home screen', () => {
      expect(figures({ lockDetails: false }, 'home').workout?.title).toBe('Leg day');
    });
  });

  it('writes the snapshot’s own language', () => {
    const view = figures({ locale: 'hi' });
    expect(view.protein?.label).toMatch(/[\u0900-\u097F]/);
    expect(view.workout?.label).toMatch(/[\u0900-\u097F]/);
    expect(view.asOf).toMatch(/[\u0900-\u097F]/);
  });
});

describe('a partial protein total', () => {
  it('reads as a floor in the amount itself, and an exact one does not', () => {
    const amount = (incomplete: boolean, grams: number | null = 42) => {
      const view = widgetView(
        {
          version: 1,
          userId: 'u',
          date: '2026-12-24',
          timezone: 'Asia/Kolkata',
          locale: 'en',
          asOf: '2026-12-24T16:10:00.000Z',
          workout: null,
          protein: { grams, target: 150, incomplete },
          lockDetails: false,
        },
        'home',
        new Date('2026-12-24T16:10:00.000Z'),
        'en',
      );
      return view.kind === 'figures' ? view.protein?.amount : null;
    };
    expect(amount(true)).toBe('≥42 g');
    expect(amount(false)).toBe('42 g');
    expect(amount(true, null)).toBe('—');
  });
});
