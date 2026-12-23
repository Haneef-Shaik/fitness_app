/** AP-11 box 1: which exercises are offered as substitutes, in what order, and why (PRD §24, TR11). */
import {
  defaultFilter,
  equipmentChoices,
  substitutesFor,
  toggleIn,
  type MovementLookup,
  type SubstitutionFilter,
} from '../substitution/substitution-model';
import { movementOf } from '../substitution/movement';
import { MOVEMENT_BY_ID } from '../substitution/movements.generated';
import { exercise, session, set } from './train-fixtures';

const id = (n: number) => `20000000-0000-4000-8000-0000000001${String(n).padStart(2, '0')}`;
const make = (n: number, name: string, over = {}) => exercise({ id: id(n), name, ...over });

const bench = make(1, 'Barbell bench press', {
  equipment: 'Barbell',
  primaryMuscles: ['Chest', 'Triceps'],
});
const dbPress = make(2, 'Dumbbell bench press', {
  equipment: 'Dumbbells',
  primaryMuscles: ['chest'],
  loadBasis: 'per_hand',
});
const pushUp = make(3, 'Push-up', {
  equipment: 'Bodyweight',
  type: 'bodyweight',
  loadBasis: 'none',
  primaryMuscles: ['Chest', 'Triceps'],
});
const pushdown = make(4, 'Cable pushdown', {
  equipment: 'Cable machine',
  primaryMuscles: ['Triceps'],
});
const inclineBarbell = make(5, 'Incline barbell press', {
  equipment: 'barbell',
  primaryMuscles: ['Chest'],
});
const squat = make(6, 'Squat', { equipment: 'Barbell', primaryMuscles: ['Quadriceps'] });
const custom = make(7, 'My chest thing', {
  equipment: 'Machine',
  primaryMuscles: ['Chest'],
  ownerId: '00000000-0000-4000-8000-0000000000aa',
});
const archived = make(8, 'Old press', { equipment: 'Machine', archived: true });

const movements: Record<string, ReturnType<MovementLookup>> = {
  [bench.id]: 'push_horizontal',
  [dbPress.id]: 'push_horizontal',
  [pushUp.id]: 'push_horizontal',
  [pushdown.id]: 'isolation_upper',
  [inclineBarbell.id]: 'push_horizontal',
  [squat.id]: 'squat',
  [archived.id]: 'push_horizontal',
};
const lookup: MovementLookup = (e) => movements[e.id] ?? null;
const library = [bench, dbPress, pushUp, pushdown, inclineBarbell, squat, custom, archived];

const names = (filter: SubstitutionFilter, current = bench, sessions = []) =>
  substitutesFor(current, library, filter, lookup, sessions).map((s) => s.exercise.name);

describe('substitutesFor (AP-11 box 1)', () => {
  it('by default offers the same movement and a shared primary muscle, without the busy equipment', () => {
    const filter = defaultFilter(bench, lookup);
    expect(filter).toEqual({
      equipmentOff: ['barbell'],
      muscles: ['Chest', 'Triceps'],
      sameMovement: true,
    });
    expect(names(filter)).toEqual(['Push-up', 'Dumbbell bench press']);
  });

  it('never offers the exercise itself, an archived one, or one with no shared primary muscle', () => {
    const all = names({ equipmentOff: [], muscles: ['Chest', 'Triceps'], sameMovement: false });
    expect(all).not.toContain('Barbell bench press');
    expect(all).not.toContain('Old press');
    expect(all).not.toContain('Squat');
    expect(all).toHaveLength(5);
  });

  it('never offers another version of the same exercise', () => {
    const newer = { ...bench, version: 2 };
    expect(
      substitutesFor(bench, [newer], { ...defaultFilter(bench, lookup), equipmentOff: [] }, lookup),
    ).toEqual([]);
  });

  it('filters by equipment, comparing names without regard to case', () => {
    const base = defaultFilter(bench, lookup);
    expect(names({ ...base, equipmentOff: [] })).toContain('Incline barbell press');
    expect(names({ ...base, equipmentOff: ['barbell', 'bodyweight'] })).toEqual([
      'Dumbbell bench press',
    ]);
  });

  it('filters by movement until the member turns it off', () => {
    const base = defaultFilter(bench, lookup);
    expect(names(base)).not.toContain('Cable pushdown');
    expect(names({ ...base, sameMovement: false })).toContain('Cable pushdown');
    // A movement nobody recorded is not claimed to be the same one.
    expect(names(base)).not.toContain('My chest thing');
    expect(names({ ...base, sameMovement: false })).toContain('My chest thing');
  });

  it('filters by the primary muscles the member keeps selected', () => {
    const base = { ...defaultFilter(bench, lookup), sameMovement: false, muscles: ['Triceps'] };
    expect(names(base)).toEqual(['Push-up', 'Cable pushdown']);
  });

  it('matches by muscle alone when the exercise being replaced has no recorded movement', () => {
    const filter = defaultFilter(custom, lookup);
    expect(filter.sameMovement).toBe(false);
    expect(names(filter, custom)).toContain('Dumbbell bench press');
    // Even a filter that asks for the same movement cannot narrow on an unknown one.
    expect(names({ ...filter, sameMovement: true }, custom)).toContain('Dumbbell bench press');
  });

  it('says why each fits', () => {
    const [first] = substitutesFor(
      bench,
      library,
      { ...defaultFilter(bench, lookup), equipmentOff: ['barbell', 'bodyweight'] },
      lookup,
    );
    expect(first).toMatchObject({
      movement: 'push_horizontal',
      sameMovement: true,
      sharedMuscles: ['Chest'],
      sameEquipment: false,
      history: null,
    });
    const [unknown] = substitutesFor(
      bench,
      [custom],
      { ...defaultFilter(bench, lookup), sameMovement: false },
      lookup,
    );
    expect(unknown).toMatchObject({ movement: null, sameMovement: false });
  });

  it('carries each suggestion its own last performance, without warm-ups, latest set last', () => {
    const done = session('2026-12-01', [], { exercise: dbPress });
    const instanceId = done.instances[0]!.id;
    const at = (minute: number) => `2026-12-01T04:0${minute}:00Z`;
    const sets = [
      set(instanceId, 10, 22.5, { performedAt: at(2) }),
      set(instanceId, 12, 20, { performedAt: at(1) }),
      set(instanceId, 15, 5, { performedAt: at(3), type: 'warmup' }),
    ];
    const [found] = substitutesFor(bench, [dbPress], defaultFilter(bench, lookup), lookup, [
      { ...done, sets },
    ]);
    expect(found!.history).toMatchObject({ localDate: '2026-12-01', set: { loadKg: 22.5 } });
    const warmupOnly = substitutesFor(bench, [dbPress], defaultFilter(bench, lookup), lookup, [
      { ...done, sets: [sets[2]!] },
    ]);
    expect(warmupOnly[0]!.history!.set).toMatchObject({ loadKg: 5 });
  });

  // Each pair ties on every earlier key, and the expected winner is later both in the library and by name.
  it.each([
    ['logged the same way', { type: 'bodyweight' as const, loadBasis: 'none' as const }, {}],
    ['done before', {}, {}],
    ['fewer other muscles', { primaryMuscles: ['Chest', 'Lats'] }, { primaryMuscles: ['Chest'] }],
    ['name', {}, { name: 'Aaa' }],
  ])('breaks a tie by %s', (key, loser, winner) => {
    const first = make(20, 'Bbb', { equipment: 'Machine', primaryMuscles: ['Chest'], ...loser });
    const second = make(21, 'Ccc', { equipment: 'Machine', primaryMuscles: ['Chest'], ...winner });
    const past =
      key === 'done before' ? [session('2026-12-01', [[10, 20]], { exercise: second })] : [];
    const found = substitutesFor(
      bench,
      [first, second],
      { equipmentOff: [], muscles: ['Chest'], sameMovement: false },
      () => null,
      past,
    );
    expect(found[0]!.exercise.id).toBe(second.id);
  });

  it('ranks the same movement above another, then more shared muscles', () => {
    expect(names({ equipmentOff: [], muscles: ['Chest', 'Triceps'], sameMovement: false })).toEqual(
      [
        'Push-up',
        'Dumbbell bench press',
        'Incline barbell press',
        'Cable pushdown',
        'My chest thing',
      ],
    );
  });
});

describe('equipmentChoices', () => {
  it('lists the equipment of everything the other filters match, the busy one included', () => {
    expect(equipmentChoices(bench, library, defaultFilter(bench, lookup), lookup)).toEqual([
      'Barbell',
      'Bodyweight',
      'Dumbbells',
    ]);
  });
});

describe('toggleIn', () => {
  it('adds and removes without touching the list it was given', () => {
    const list = ['a'];
    expect(toggleIn(list, 'b')).toEqual(['a', 'b']);
    expect(toggleIn(list, 'a')).toEqual([]);
    expect(list).toEqual(['a']);
  });
});

describe('movementOf', () => {
  it('reads a catalogue exercise by its id and knows nothing about any other', () => {
    const [catalogueId, movement] = Object.entries(MOVEMENT_BY_ID)[0]!;
    expect(movementOf(exercise({ id: catalogueId }))).toBe(movement);
    expect(movementOf(exercise({ id: id(99) }))).toBeNull();
  });
});
