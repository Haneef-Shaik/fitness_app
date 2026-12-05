import {
  acceptedPurposes,
  isAuthFailure,
  loadAcceptedConsent,
  loadGymAccess,
  toGymAccess,
} from '../access';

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

  it('fails closed on a tie in time: an acceptance never beats a withdrawal, in either row order', () => {
    const at = '2026-02-01T00:00:00Z';
    const accepted = { purpose: 'photos', decision: 'accepted', recorded_at: at };
    const withdrawn = { purpose: 'photos', decision: 'withdrawn', recorded_at: at };
    expect(acceptedPurposes([accepted, withdrawn]).has('photos')).toBe(false);
    expect(acceptedPurposes([withdrawn, accepted]).has('photos')).toBe(false);
  });

  it('compares instants, not text: a later event written with a time-zone offset still wins', () => {
    // 03:00+05:30 on 1 Feb is 21:30Z on 31 Jan, so the acceptance at 22:00Z is newer even though its text sorts first.
    const accepted = acceptedPurposes([
      { purpose: 'photos', decision: 'withdrawn', recorded_at: '2026-02-01T03:00:00+05:30' },
      { purpose: 'photos', decision: 'accepted', recorded_at: '2026-01-31T22:00:00Z' },
    ]);
    expect(accepted.has('photos')).toBe(true);
    const withdrawnLater = acceptedPurposes([
      { purpose: 'photos', decision: 'accepted', recorded_at: '2026-02-01T03:00:00+05:30' },
      { purpose: 'photos', decision: 'withdrawn', recorded_at: '2026-01-31T22:00:00Z' },
    ]);
    expect(withdrawnLater.has('photos')).toBe(false);
  });

  it('treats an unreadable time as the oldest, so it cannot hide a newer withdrawal', () => {
    const rows = [
      { purpose: 'photos', decision: 'accepted', recorded_at: 'not a time' },
      { purpose: 'photos', decision: 'withdrawn', recorded_at: '2026-01-01T00:00:00Z' },
    ];
    expect(acceptedPurposes(rows).has('photos')).toBe(false);
    expect(acceptedPurposes([...rows].reverse()).has('photos')).toBe(false);
  });

  it('keeps an acceptance when the only withdrawal has an unreadable time', () => {
    const accepted = acceptedPurposes([
      { purpose: 'photos', decision: 'withdrawn', recorded_at: 'garbage' },
      { purpose: 'photos', decision: 'accepted', recorded_at: '2026-01-01T00:00:00Z' },
    ]);
    expect(accepted.has('photos')).toBe(true);
  });
});

describe('isAuthFailure', () => {
  it.each([
    { status: 401 },
    { status: 403 },
    { code: 'PGRST301' },
    { code: 'PGRST302' },
    { code: 'PGRST303' },
    { code: '42501' },
  ])('recognises %o as the session or role being gone', (error) =>
    expect(isAuthFailure(error)).toBe(true),
  );

  it.each([
    new Error('Network request failed'),
    { status: 500 },
    { status: 404 },
    { code: 'PGRST304' },
    { code: 'PGRST3010' },
    { code: '08006' },
    null,
    undefined,
    'offline',
    42,
  ])('treats %p as a dropped connection', (error) => expect(isAuthFailure(error)).toBe(false));
});

function query(result: { data: unknown; error: unknown; status?: number }) {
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

  it('asks only for this user’s active roles and this user’s linked register rows', async () => {
    const chains: Record<string, ReturnType<typeof query>> = {};
    const chain = (table: string) => {
      const found = chains[table];
      if (!found) throw new Error(`table ${table} was not read`);
      return found;
    };
    mockFrom.mockImplementation((table: string) => {
      chains[table] = query({ data: [], error: null });
      return chains[table];
    });
    await loadGymAccess('u1');
    expect(chain('gym_roles').select).toHaveBeenCalledWith('gym_id,role,user_id,revoked_at');
    expect(chain('gym_roles').eq).toHaveBeenCalledWith('user_id', 'u1');
    expect(chain('gym_roles').is).toHaveBeenCalledWith('revoked_at', null);
    expect(chain('gym_members').select).toHaveBeenCalledWith('id,gym_id');
    expect(chain('gym_members').eq).toHaveBeenCalledWith('linked_user_id', 'u1');
  });

  it('keeps the HTTP status beside the code on a failed read, so an auth failure is seen as one', async () => {
    mockFrom.mockImplementation(() =>
      query({ data: null, error: { message: 'jwt expired', code: 'PGRST301' }, status: 401 }),
    );
    const failure = await loadGymAccess('u1').catch((error: unknown) => error);
    expect(failure).toMatchObject({ message: 'jwt expired', code: 'PGRST301', status: 401 });
    expect(isAuthFailure(failure)).toBe(true);
    const consent = await loadAcceptedConsent().catch((error: unknown) => error);
    expect(isAuthFailure(consent)).toBe(true);
  });

  it('does not call a dropped connection an auth failure', async () => {
    mockFrom.mockImplementation(() =>
      query({ data: null, error: { message: 'fetch failed', code: '' }, status: 0 }),
    );
    expect(isAuthFailure(await loadGymAccess('u1').catch((error: unknown) => error))).toBe(false);
  });

  it('rejects when only one of the two reads fails', async () => {
    mockFrom.mockImplementation((table: string) =>
      table === 'gym_roles'
        ? query({ data: [], error: null })
        : query({ data: null, error: new Error('links down') }),
    );
    await expect(loadGymAccess('u1')).rejects.toThrow('links down');
    mockFrom.mockImplementation((table: string) =>
      table === 'gym_roles'
        ? query({ data: null, error: new Error('roles down') })
        : query({ data: [], error: null }),
    );
    await expect(loadGymAccess('u1')).rejects.toThrow('roles down');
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

  it('reads the consent events newest first, leaving scoping to the member to row-level security', async () => {
    const chain = query({ data: [], error: null });
    mockFrom.mockImplementation(() => chain);
    await loadAcceptedConsent();
    expect(mockFrom).toHaveBeenCalledWith('consent_events');
    expect(chain.select).toHaveBeenCalledWith('purpose,decision,recorded_at');
    expect(chain.order).toHaveBeenCalledWith('recorded_at', { ascending: false });
  });
});
