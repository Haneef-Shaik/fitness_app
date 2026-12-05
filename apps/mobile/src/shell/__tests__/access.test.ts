import { acceptedPurposes, loadAcceptedConsent, loadGymAccess, toGymAccess } from '../access';

const mockFrom = jest.fn();
jest.mock('@/lib/supabase', () => ({ requireBackend: () => ({ from: mockFrom }) }));

const G1 = 'AAAAAAAA-1111-4111-8111-111111111111';
const g1 = G1.toLowerCase();
const G2 = '22222222-2222-4222-8222-222222222222';

describe('toGymAccess', () => {
  it('keeps only this user’s active roles, keyed by lower-case gym id', () => {
    const access = toGymAccess(
      'u1',
      [
        { gym_id: G1, role: 'owner', user_id: 'u1', revoked_at: null },
        { gym_id: G2, role: 'manager', user_id: 'u2', revoked_at: null },
        { gym_id: 'gym-3', role: 'front_desk', user_id: 'u1', revoked_at: '2026-01-01T00:00:00Z' },
      ],
      [],
    );
    expect([...access.roles]).toEqual([[g1, 'owner']]);
  });

  it('maps each linked gym to the first register row linked for it', () => {
    const access = toGymAccess(
      'u1',
      [],
      [
        { id: 'm1', gym_id: G1 },
        { id: 'm2', gym_id: G1 },
        { id: 'm3', gym_id: G2 },
      ],
    );
    expect([...access.linked]).toEqual([
      [g1, 'm1'],
      [G2, 'm3'],
    ]);
  });
});

describe('acceptedPurposes: the newest decision for a purpose wins', () => {
  it('drops a purpose that was accepted and later withdrawn', () => {
    const accepted = acceptedPurposes([
      { purpose: 'photos', decision: 'accepted', recorded_at: '2026-01-01T00:00:00Z' },
      { purpose: 'photos', decision: 'withdrawn', recorded_at: '2026-02-01T00:00:00Z' },
      { purpose: 'terms', decision: 'accepted', recorded_at: '2026-01-01T00:00:00Z' },
    ]);
    expect([...accepted]).toEqual(['terms']);
  });

  it('re-adds a purpose accepted again after a withdrawal, whatever the row order', () => {
    const accepted = acceptedPurposes([
      { purpose: 'photos', decision: 'accepted', recorded_at: '2026-03-01T00:00:00Z' },
      { purpose: 'photos', decision: 'withdrawn', recorded_at: '2026-02-01T00:00:00Z' },
    ]);
    expect(accepted.has('photos')).toBe(true);
  });

  it('treats a declined decision as not accepted and ignores unknown purposes', () => {
    const accepted = acceptedPurposes([
      { purpose: 'marketing', decision: 'declined', recorded_at: '2026-01-01T00:00:00Z' },
      {
        purpose: 'staff_health_sharing',
        decision: 'accepted',
        recorded_at: '2026-01-01T00:00:00Z',
      },
    ]);
    expect(accepted.size).toBe(0);
  });
});

function query(result: { data: unknown; error: unknown }) {
  const chain: Record<string, jest.Mock> = {};
  for (const name of ['select', 'eq', 'is', 'order']) chain[name] = jest.fn(() => chain);
  Object.assign(chain, { then: (resolve: (value: unknown) => unknown) => resolve(result) });
  return chain;
}

describe('loaders', () => {
  it('reads roles and links for the signed-in user', async () => {
    mockFrom.mockImplementation((table: string) =>
      table === 'gym_roles'
        ? query({
            data: [{ gym_id: G1, role: 'manager', user_id: 'u1', revoked_at: null }],
            error: null,
          })
        : query({ data: [{ id: 'm1', gym_id: G2 }], error: null }),
    );
    const access = await loadGymAccess('u1');
    expect(access.roles.get(g1)).toBe('manager');
    expect(access.linked.get(G2)).toBe('m1');
  });

  it('rejects when a read fails, so the gate fails closed instead of showing nothing is wrong', async () => {
    mockFrom.mockImplementation(() => query({ data: null, error: new Error('rls') }));
    await expect(loadGymAccess('u1')).rejects.toThrow('rls');
    await expect(loadAcceptedConsent()).rejects.toThrow('rls');
  });

  it('reads the accepted consent purposes', async () => {
    mockFrom.mockImplementation(() =>
      query({
        data: [{ purpose: 'terms', decision: 'accepted', recorded_at: '2026-01-01T00:00:00Z' }],
        error: null,
      }),
    );
    expect([...(await loadAcceptedConsent())]).toEqual(['terms']);
  });
});
