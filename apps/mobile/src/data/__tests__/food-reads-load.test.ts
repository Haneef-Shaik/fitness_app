/** loadRecipes and loadFavourites: a backend error is thrown, never swallowed into an empty list; no rows is a new member. */
import { loadFavourites, loadRecipes } from '../food-reads';

let mockResult: { data: unknown; error: unknown } = { data: [], error: null };
jest.mock('@/lib/supabase', () => ({
  requireBackend: () => ({
    from: () => ({ select: () => ({ order: () => Promise.resolve(mockResult) }) }),
  }),
}));

beforeEach(() => {
  mockResult = { data: [], error: null };
});

describe('loadRecipes', () => {
  it('gives an empty list for a member with no recipes', async () => {
    await expect(loadRecipes()).resolves.toEqual([]);
  });

  it('throws a backend error instead of returning an empty list', async () => {
    mockResult = { data: null, error: { code: '42501', message: 'denied' } };
    await expect(loadRecipes()).rejects.toMatchObject({ code: '42501' });
  });

  it('throws on a row that is not a recipe', async () => {
    mockResult = { data: [{ id: 'not-a-recipe' }], error: null };
    await expect(loadRecipes()).rejects.toThrow();
  });
});

describe('loadFavourites', () => {
  it('gives an empty list for a member with no favourites', async () => {
    await expect(loadFavourites()).resolves.toEqual([]);
  });

  it('throws a backend error instead of returning an empty list', async () => {
    mockResult = { data: null, error: { code: 'PGRST301', message: 'jwt' } };
    await expect(loadFavourites()).rejects.toMatchObject({ code: 'PGRST301' });
  });

  it('reads the subject id as the favourite id', async () => {
    const id = '00000000-0000-4000-8000-0000000000a1';
    mockResult = { data: [{ kind: 'food', subject_id: id }], error: null };
    await expect(loadFavourites()).resolves.toEqual([{ kind: 'food', id }]);
  });
});
