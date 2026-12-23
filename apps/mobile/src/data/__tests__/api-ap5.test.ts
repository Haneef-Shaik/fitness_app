/** AP-5: what the server read carries back to the phone: the formula each set keeps, and where a moved workout came from. */
import { loadMemberData } from '../api';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const at = '2026-12-01T10:00:00+00:00';
const set = (n: number, formula: string) => ({
  id: id(n),
  session_id: id(1),
  mutation_id: id(n + 100),
  instance_id: id(2),
  reps: 15,
  load_kg: 60,
  duration_seconds: null,
  distance_metres: null,
  rpe: null,
  rir: null,
  set_type: 'working',
  notes: '',
  performed_at: at,
  revision: 1,
  deleted_at: null,
  e1rm_formula: formula,
});
const mockTables: Record<string, unknown[]> = {
  workout_sessions: [
    {
      id: id(1),
      owner_id: id(9),
      name: 'Push',
      status: 'completed',
      instances: [],
      pauses: [],
      notes: '',
      revision: 1,
      timezone: 'Asia/Kolkata',
      programme_id: null,
      day_id: null,
      occurrence_id: null,
      started_at: at,
      ended_at: at,
      local_date: '2026-12-01',
      deleted_at: null,
    },
  ],
  performed_sets: [set(3, 'epley.v1'), set(4, 'epley.v2')],
  schedule_occurrences: [
    {
      id: id(5),
      programme_id: id(6),
      day_id: id(7),
      local_date: '2026-12-09',
      original_date: '2026-12-07',
      timezone: 'Asia/Kolkata',
      status: 'pending',
      session_id: null,
      revision: 2,
    },
  ],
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
      // As the real builder: every step returns it, and awaiting it gives the page.
      const query = {
        select: () => query,
        order: () => query,
        range: () => query,
        then: (done: (page: unknown) => void) =>
          done({ data: mockTables[table] ?? [], error: null }),
      };
      return query;
    },
  }),
}));

it('keeps each set’s formula version and a moved workout’s own date', async () => {
  const data = await loadMemberData();
  expect(data.sessions[0]!.sets.map((s) => s.e1rmFormula)).toEqual(['epley.v1', 'epley.v2']);
  expect(data.occurrences[0]).toMatchObject({ date: '2026-12-09', originalDate: '2026-12-07' });
});
