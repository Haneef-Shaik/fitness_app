import { categoryLabel, changeCategories, readCategories } from '../food-categories';

describe('readCategories', () => {
  it('defaults to breakfast, lunch, dinner and snack when nothing is saved or the saved value is not usable', () => {
    const defaults = ['breakfast', 'lunch', 'dinner', 'snack'];
    expect(readCategories({})).toEqual(defaults);
    expect(readCategories({ 'food-categories': 'lunch' })).toEqual(defaults);
    expect(readCategories({ 'food-categories': [] })).toEqual(defaults);
    expect(readCategories({ 'food-categories': [3, ' '] })).toEqual(defaults);
  });

  it('reads a saved list without duplicates', () => {
    expect(readCategories({ 'food-categories': ['lunch', 'pre-workout', 'lunch'] })).toEqual([
      'lunch',
      'pre-workout',
    ]);
  });
});

describe('categoryLabel', () => {
  it('translates a default and keeps a custom name as written', () => {
    expect(categoryLabel('breakfast')).toBe('Breakfast');
    expect(categoryLabel('Pre-workout')).toBe('Pre-workout');
  });
});

describe('changeCategories', () => {
  const list = ['breakfast', 'lunch', 'dinner'];

  it('adds a trimmed name once, up to the limit', () => {
    expect(changeCategories(list, { kind: 'add', name: '  Pre-workout ' })).toEqual([
      ...list,
      'Pre-workout',
    ]);
    expect(changeCategories(list, { kind: 'add', name: 'lunch' })).toEqual(list);
    expect(changeCategories(list, { kind: 'add', name: '   ' })).toEqual(list);
    const full = Array.from({ length: 12 }, (_, i) => `c${i}`);
    expect(changeCategories(full, { kind: 'add', name: 'one more' })).toEqual(full);
  });

  it('renames in place and refuses a name another category has', () => {
    expect(changeCategories(list, { kind: 'rename', from: 'lunch', name: 'Tiffin' })).toEqual([
      'breakfast',
      'Tiffin',
      'dinner',
    ]);
    expect(changeCategories(list, { kind: 'rename', from: 'lunch', name: 'dinner' })).toEqual(list);
  });

  it('keeps a default category’s key when it is renamed to the words already shown, so history stays in one group', () => {
    expect(changeCategories(list, { kind: 'rename', from: 'lunch', name: 'Lunch' })).toEqual(list);
    expect(changeCategories(list, { kind: 'rename', from: 'lunch', name: ' Lunch ' })).toEqual(
      list,
    );
  });

  it('moves one place and stops at the ends', () => {
    expect(changeCategories(list, { kind: 'move', name: 'lunch', by: -1 })).toEqual([
      'lunch',
      'breakfast',
      'dinner',
    ]);
    expect(changeCategories(list, { kind: 'move', name: 'breakfast', by: -1 })).toEqual(list);
    expect(changeCategories(list, { kind: 'move', name: 'dinner', by: 1 })).toEqual(list);
  });

  it('removes a category but never the last one, and never changes its input', () => {
    const before = [...list];
    expect(changeCategories(list, { kind: 'remove', name: 'lunch' })).toEqual([
      'breakfast',
      'dinner',
    ]);
    expect(changeCategories(['snack'], { kind: 'remove', name: 'snack' })).toEqual(['snack']);
    expect(list).toEqual(before);
  });
});
