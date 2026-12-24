import { programmeSchema, type Exercise } from '@fitlog/domain';
import { availableStarters, STARTERS, starterProgramme } from '../programmes/starters';

const NOW = '2026-12-24T10:00:00.000Z';
const library: Exercise[] = [
  ...new Map(
    STARTERS.flatMap((s) => s.days.flatMap((d) => d.exercises.map((e) => e.exercise))).map((e) => [
      e.id,
      e,
    ]),
  ).values(),
];
let n = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;

describe('starter programmes (PRD 6.1: three general, editable templates)', () => {
  it('ships the three reviewed programmes', () => {
    expect(STARTERS.map((s) => s.name)).toEqual([
      'Full body, three days',
      'Upper and lower, four days',
      'Home, bodyweight and dumbbells',
    ]);
  });

  it('offers a starter only when the library holds every exercise it uses, none archived', () => {
    expect(availableStarters(library)).toHaveLength(3);
    expect(availableStarters([])).toHaveLength(0);
    const first = STARTERS[0]!.days[0]!.exercises[0]!.exercise.id;
    const without = availableStarters(library.filter((e) => e.id !== first));
    expect(without.map((s) => s.slug)).not.toContain(STARTERS[0]!.slug);
    const archived = availableStarters(
      library.map((e) => (e.id === first ? { ...e, archived: true } : e)),
    );
    expect(archived.map((s) => s.slug)).not.toContain(STARTERS[0]!.slug);
  });

  it("makes the member's own copy: a valid programme with fresh ids, the library's exercises and their unit", () => {
    const renamed = library.map((e) => ({ ...e, instructions: 'From the library.' }));
    for (const starter of STARTERS) {
      const copy = starterProgramme(starter, renamed, {
        uuid,
        now: NOW,
        unit: 'lb',
        current: false,
      });
      expect(programmeSchema.parse(copy)).toBeTruthy();
      expect(copy).toMatchObject({ name: starter.name, current: false, archived: false });
      expect(copy.id).not.toBe(starter.id);
      const ids = copy.days.flatMap((d) => [d.id, ...d.exercises.map((e) => e.id)]);
      const templateIds = starter.days.flatMap((d) => [d.id, ...d.exercises.map((e) => e.id)]);
      expect(new Set(ids).size).toBe(ids.length);
      expect(ids.filter((id) => templateIds.includes(id))).toEqual([]);
      expect(copy.days.map((d) => d.weekdays)).toEqual(starter.days.map((d) => d.weekdays));
      for (const rx of copy.days.flatMap((d) => d.exercises)) {
        expect(rx.exercise.instructions).toBe('From the library.');
        if (rx.progression) expect(rx.progression.incrementUnit).toBe('lb');
      }
    }
  });
});
