/** The licensed catalogue search as the app asks it: Open Food Facts products only, checked before they are shown. */
import { searchPackagedFoods } from '../food-catalogue';

const mockRpc = jest.fn();
jest.mock('@/lib/supabase', () => ({
  requireBackend: () => ({ rpc: (...args: unknown[]) => mockRpc(...args) }),
}));

const off = (over: object = {}) => ({
  source: 'open-food-facts',
  id: '5f0e8a52-6c3f-5d0f-9a55-0123456789ab',
  sourceRecordId: '8901262010320',
  name: 'Amul Butter',
  brand: 'Amul',
  aliases: ['makkhan'],
  referenceQuantity: 100,
  referenceUnit: 'g',
  nutrients: { kcal: 724, protein: 1, carbs: 0, fat: 80, fibre: null },
  portions: [{ name: '10gm', quantity: 10, unit: 'g' }],
  licence: 'ODbL-1.0',
  sourceVersion: '2026-12-12',
  sourceUrl: 'https://world.openfoodfacts.org/product/8901262010320',
  ...over,
});
const usda = { source: 'usda-fdc', id: 'x', sourceRecordId: '173410', name: 'Butter, salted' };

describe('searchPackagedFoods', () => {
  beforeEach(() => mockRpc.mockReset());

  it('leaves out the USDA records, which the device already has as catalogue foods', async () => {
    mockRpc.mockResolvedValueOnce({ data: [usda, off()], error: null });
    expect(await searchPackagedFoods('butter')).toEqual([
      {
        code: '8901262010320',
        name: 'Amul Butter',
        brand: 'Amul',
        nutrients: { kcal: 724, protein: 1, carbs: 0, fat: 80, fibre: null },
        portions: [{ name: '10gm', quantity: 10, unit: 'g' }],
      },
    ]);
  });

  it('asks for the most the server gives, so USDA records do not crowd the products out', async () => {
    mockRpc.mockResolvedValueOnce({ data: [], error: null });
    await searchPackagedFoods('milk');
    expect(mockRpc).toHaveBeenCalledWith('search_catalogue_v1', { p_query: 'milk', p_limit: 100 });
  });

  it('refuses an answer that is not a catalogue answer instead of showing it', async () => {
    for (const data of [
      null,
      {},
      [off({ sourceRecordId: '../evil' })],
      [off({ referenceUnit: 'ml' })],
      [off({ nutrients: { kcal: -1 } })],
    ]) {
      mockRpc.mockResolvedValueOnce({ data, error: null });
      await expect(searchPackagedFoods('butter')).rejects.toBeTruthy();
    }
  });

  it('leaves out one bad record rather than hiding the good ones with it', async () => {
    mockRpc.mockResolvedValueOnce({ data: [off({ name: '' }), off()], error: null });
    expect((await searchPackagedFoods('butter')).map((p) => p.name)).toEqual(['Amul Butter']);
  });

  it('passes a server failure on', async () => {
    const error = { code: 'PGRST301', message: 'JWT expired' };
    mockRpc.mockResolvedValueOnce({ data: null, error });
    await expect(searchPackagedFoods('butter')).rejects.toBe(error);
  });
});
