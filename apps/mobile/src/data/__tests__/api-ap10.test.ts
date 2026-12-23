/** AP-10: what the server read carries back to the phone: where an imported weight came from, deleted ones included. */
import { loadMemberData } from '../api';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const at = '2027-01-10T02:00:00+00:00';
const mockRow = {
  id: id(1),
  owner_id: id(9),
  measured_at: at,
  local_date: '2027-01-10',
  timezone: 'Asia/Kolkata',
  weight_kg: 70.2,
  body_fat: null,
  measurements: {},
  notes: '',
  deleted_at: at,
  revision: 2,
  source: 'health_connect',
  external_id: 'hc-1',
  source_app: 'com.example.scale',
};
jest.mock('expo-crypto', () => ({ randomUUID: () => 'x' }));
jest.mock('../food-reads', () => ({
  loadRecipes: async () => [],
  loadFavourites: async () => [],
}));
jest.mock('@/lib/supabase', () => ({
  requireBackend: () => ({
    rpc: async () => ({ error: null }),
    from: (table: string) => {
      const query = {
        select: () => query,
        order: () => query,
        range: () => query,
        then: (done: (page: unknown) => void) =>
          done({ data: table === 'body_entries' ? [mockRow] : [], error: null }),
      };
      return query;
    },
  }),
}));

it('keeps the source, external id and source app of an imported weight', async () => {
  const data = await loadMemberData();
  // The planner relies on a deleted one coming back too: what a member deleted stays deleted.
  expect(data.body).toMatchObject([
    {
      source: 'health_connect',
      externalId: 'hc-1',
      sourceApp: 'com.example.scale',
      deletedAt: at,
    },
  ]);
});
