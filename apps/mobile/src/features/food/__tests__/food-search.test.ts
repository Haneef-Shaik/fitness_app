import { searchSubjects, subjectName } from '../food-search';
import { food, nextId, OWNER, recipe } from './food-fixtures';

const names = (list: ReturnType<typeof searchSubjects>) => list.map(subjectName);
const base = {
  foods: [
    food({ name: 'Paneer tikka', aliases: ['paneer tika'] }),
    food({ name: 'Paneer, raw', aliases: ['cottage cheese'] }),
    food({ name: 'Palak paneer' }),
    food({ name: 'Roti', aliases: ['chapati', 'phulka'] }),
    food({ name: 'Chapati wrap', ownerId: OWNER }),
    food({ name: 'Paneer old', archived: true }),
  ],
  recipes: [recipe({ name: 'Paneer wrap' })],
  favourites: [],
  scope: 'all' as const,
};

describe('searchSubjects', () => {
  it('ranks the member’s own items first, then exact names and aliases, then prefixes, then other matches', () => {
    expect(names(searchSubjects({ ...base, query: 'paneer' }))).toEqual([
      'Paneer wrap', // a recipe is the member’s own
      'Paneer tikka', // prefix, then by name
      'Paneer, raw', // prefix
      'Palak paneer', // a later word
    ]);
    expect(names(searchSubjects({ ...base, query: 'chapati' }))).toEqual(['Chapati wrap', 'Roti']);
  });

  it('finds an item by alias and ignores case and extra spaces', () => {
    expect(names(searchSubjects({ ...base, query: '  COTTAGE   cheese ' }))).toEqual([
      'Paneer, raw',
    ]);
  });

  it('never lists an archived food', () => {
    expect(names(searchSubjects({ ...base, query: 'old' }))).toEqual([]);
  });

  it('lists only the member’s own archived foods in the archived scope (AP-1), never the catalogue or recipes', () => {
    const foods = [
      ...base.foods,
      food({ name: 'Old dal', ownerId: OWNER, archived: true }),
      food({ name: 'Live dal', ownerId: OWNER }),
    ];
    const list = searchSubjects({ ...base, foods, scope: 'archived', query: '' });
    expect(names(list)).toEqual(['Old dal']);
    expect(names(searchSubjects({ ...base, foods, scope: 'archived', query: 'old' }))).toEqual([
      'Old dal',
    ]);
    expect(names(searchSubjects({ ...base, foods, scope: 'archived', query: 'paneer' }))).toEqual(
      [],
    );
    expect(names(searchSubjects({ ...base, foods, scope: 'mine', query: 'dal' }))).toEqual([
      'Live dal',
    ]);
  });

  it('filters by scope: mine, recipes and favourites', () => {
    expect(names(searchSubjects({ ...base, scope: 'mine', query: '' }))).toEqual([
      'Chapati wrap',
      'Paneer wrap',
    ]);
    expect(names(searchSubjects({ ...base, scope: 'recipes', query: '' }))).toEqual([
      'Paneer wrap',
    ]);
    const roti = base.foods[3]!;
    expect(
      names(
        searchSubjects({
          ...base,
          scope: 'favourites',
          query: '',
          favourites: [{ kind: 'food', id: roti.id }],
        }),
      ),
    ).toEqual(['Roti']);
  });

  it('lists favourites first when nothing is typed', () => {
    const roti = base.foods[3]!;
    const list = searchSubjects({
      ...base,
      query: '',
      favourites: [{ kind: 'food', id: roti.id }],
    });
    expect(subjectName(list[0]!)).toBe('Roti');
  });

  it('returns nothing for a query that matches nothing, and caps the list', () => {
    expect(searchSubjects({ ...base, query: 'zzz' })).toEqual([]);
    const many = Array.from({ length: 80 }, (_, i) => food({ id: nextId(), name: `Dal ${i}` }));
    expect(searchSubjects({ ...base, foods: many, query: 'dal' })).toHaveLength(50);
    expect(searchSubjects({ ...base, foods: many, query: 'dal', limit: 5 })).toHaveLength(5);
  });

  it('does not read past the 100-character query limit', () => {
    expect(searchSubjects({ ...base, query: `paneer${' '.repeat(200)}x` }).length).toBeGreaterThan(
      0,
    );
  });
});
