import {
  claimInvite,
  GYM_JOIN_NOTICE_VERSION,
  linkFailureKind,
  loadMyGymCard,
  lookupInvite,
  setUtilityMessages,
  unlinkGym,
} from '../gym-link-api';

/**
 * G18.app: the member side of gym linking. Every answer is parsed against the contract the server was proved to give (G18.api,
 * 0.15.0). The card is read into a view model made of named fields only, so a column nobody decided on is never shown (H1).
 */
const mockRpc = jest.fn();
jest.mock('@/lib/supabase', () => ({
  requireBackend: () => ({ rpc: (...a: unknown[]) => mockRpc(...a) }),
}));

const GYM = 'cad98471-6aeb-4171-a07b-292ec9fa115a';
const MEMBER = '496ba828-f7b8-4409-961f-b7a9d37df00e';
const OTHER = '3e983a7c-dd6a-45ae-906c-083fa90dedb9';
const at = '2026-12-20T20:50:50.996+00:00';

const baseCard = () => ({
  gym: { id: GYM, code: 'GD18E2FBF54', name: 'Iron Works', timezone: 'Asia/Kolkata' },
  member: {
    id: MEMBER,
    name: 'Asha Rao',
    email: null,
    phone: '+916000000101',
    gym_id: GYM,
    number: 30,
    archived: false,
    revision: 6,
    joined_on: '2026-11-21',
    age_status: 'adult',
    created_at: at,
    updated_at: at,
    linked_user_id: OTHER,
    notice_version: 'dev',
  },
  permissions: { noticeVersion: 'dev', utilityMessages: true, operationalLinkSince: at },
  memberships: [
    {
      id: '06d2a116-2ea8-4873-92e6-ebb8c39197fd',
      starts_on: '2026-12-16',
      ends_on: '2027-01-16',
      cancelled_on: null,
      snapshot: { name: 'One month', fee_paise: 100000, notes: 'PLANTED-SNAPSHOT-NOTE' },
    },
  ],
  charges: [],
  adjustments: [],
  payments: [],
  receipts: [
    {
      id: '9d77fc37-b82c-4d7c-8d50-257a1ffeb245',
      kind: 'payment',
      number: 'GD18/2026/RC/000001',
      status: 'issued',
      issued_at: at,
      snapshot: { amountPaise: 120000, balance: { due: 0, credit: 0 } },
    },
  ],
  principal: [],
  allocations: [],
  visits: [
    {
      id: 'e157ca6a-01ec-4fcc-8714-952296097085',
      local_date: '2026-12-21',
      verification: 'staff_verified',
      reason: 'PLANTED-VISIT-REASON',
    },
  ],
  freezes: [
    {
      id: 'dc9677ab-500f-487b-8df0-0ba7e606da4a',
      status: 'pending',
      starts_on: '2026-12-22',
      ends_on: '2026-12-24',
    },
  ],
  balance: {
    due: 25000,
    net: 25000,
    credit: 0,
    charges: 100000,
    allocated: 75000,
    principal: 75000,
  },
});

beforeEach(() => {
  jest.resetAllMocks();
});

describe('lookupInvite', () => {
  test('sends the code in the server’s own form: upper case, no hyphens or spaces', async () => {
    mockRpc.mockResolvedValue({
      data: { status: 'valid', gymName: 'Iron Works', expiresAt: '2026-12-27T00:00:00+00:00' },
      error: null,
    });
    const found = await lookupInvite(' abcd-efgh jklm ');
    expect(mockRpc).toHaveBeenCalledWith('gym_invite_lookup_v1', { p_token: 'ABCDEFGHJKLM' });
    expect(found).toEqual({
      status: 'valid',
      gymName: 'Iron Works',
      expiresAt: '2026-12-27T00:00:00+00:00',
    });
  });

  test.each(['', 'ABCD', 'ABCD-EFGH-JKL0', 'ABCD-EFGH-JKLMN'])(
    'refuses a code that cannot be real (%p) without a round trip',
    async (code) => {
      expect(await lookupInvite(code)).toEqual({ status: 'invalid' });
      expect(mockRpc).not.toHaveBeenCalled();
    },
  );

  test('an answer the contract does not know is an error, never a guess', async () => {
    mockRpc.mockResolvedValue({ data: { status: 'maybe' }, error: null });
    await expect(lookupInvite('ABCD-EFGH-JKLM')).rejects.toThrow();
  });

  test('keeps the HTTP status and the hint on a refusal, so a rate limit can be told from a dropped line', async () => {
    mockRpc.mockResolvedValue({
      data: null,
      error: { message: 'Too many', code: 'PT429', hint: 'claim_rate_limited' },
      status: 429,
    });
    const failure = await lookupInvite('ABCD-EFGH-JKLM').catch((e: unknown) => e);
    expect(failure).toMatchObject({ status: 429, hint: 'claim_rate_limited' });
    expect(linkFailureKind(failure)).toBe('rate_limited');
  });
});

describe('claimInvite', () => {
  test('sends the code and the notice version the member confirmed, and parses a link', async () => {
    mockRpc.mockResolvedValue({
      data: { status: 'linked', gymId: GYM, memberId: MEMBER, gymName: 'Iron Works' },
      error: null,
    });
    const claimed = await claimInvite('abcd-efgh-jklm');
    expect(mockRpc).toHaveBeenCalledWith('gym_invite_claim_v1', {
      p_token: 'ABCDEFGHJKLM',
      p_notice: GYM_JOIN_NOTICE_VERSION,
    });
    expect(claimed).toEqual({
      status: 'linked',
      gymId: GYM,
      memberId: MEMBER,
      gymName: 'Iron Works',
    });
  });

  test.each([
    'invalid',
    'expired',
    'phone_unverified',
    'phone_mismatch',
    'not_adult',
    'contact_gym',
    'duplicate_identity',
  ])('returns the refusal %s as a value the screen can name', async (reason) => {
    mockRpc.mockResolvedValue({ data: { status: 'rejected', reason }, error: null });
    expect(await claimInvite('ABCD-EFGH-JKLM')).toEqual({ status: 'rejected', reason });
  });

  test('a code that cannot be real is refused locally and nothing is sent', async () => {
    expect(await claimInvite('nope')).toEqual({ status: 'rejected', reason: 'invalid' });
    expect(mockRpc).not.toHaveBeenCalled();
  });

  test('an unknown refusal reason fails the contract', async () => {
    mockRpc.mockResolvedValue({
      data: { status: 'rejected', reason: 'trainer_review' },
      error: null,
    });
    await expect(claimInvite('ABCD-EFGH-JKLM')).rejects.toThrow();
  });
});

describe('linkFailureKind', () => {
  test.each([
    [{ status: 429 }, 'rate_limited'],
    [{ code: 'PT429' }, 'rate_limited'],
    [{ code: '42501', status: 403 }, 'not_active'],
    [new Error('Network request failed'), 'offline'],
    // The shape the app really gets for a dropped line: supabase-js reports a fetch failure as status 0 (code-review finding, G18.app).
    [
      Object.assign(new Error('TypeError: Network request failed'), { status: 0, code: '' }),
      'offline',
    ],
    [{ message: 'TypeError: Network request failed', status: 0, code: '' }, 'offline'],
    [{ message: 'boom', status: 500 }, 'general'],
    [null, 'general'],
  ])('%p is %s', (error, kind) => expect(linkFailureKind(error)).toBe(kind));
});

describe('loadMyGymCard', () => {
  test('asks for the card of this gym and returns named fields only', async () => {
    mockRpc.mockResolvedValue({ data: baseCard(), error: null });
    const card = await loadMyGymCard(GYM);
    expect(mockRpc).toHaveBeenCalledWith('my_gym_card_v1', { p_gym: GYM });
    expect(card.gym).toEqual({ id: GYM, name: 'Iron Works', timezone: 'Asia/Kolkata' });
    expect(card.memberNumber).toBe(30);
    expect(card.memberships[0]).toEqual({
      id: '06d2a116-2ea8-4873-92e6-ebb8c39197fd',
      startsOn: '2026-12-16',
      endsOn: '2027-01-16',
      cancelledOn: null,
      planName: 'One month',
    });
    expect(card.receipts[0]).toMatchObject({ number: 'GD18/2026/RC/000001', amountPaise: 120000 });
    expect(card.visits[0]).toEqual({
      id: 'e157ca6a-01ec-4fcc-8714-952296097085',
      localDate: '2026-12-21',
      verification: 'staff_verified',
    });
    expect(card.freezes[0]).toEqual({
      id: 'dc9677ab-500f-487b-8df0-0ba7e606da4a',
      status: 'pending',
      startsOn: '2026-12-22',
      endsOn: '2026-12-24',
    });
    expect(card.balance).toEqual({ duePaise: 25000, creditPaise: 0 });
    expect(card.permissions).toEqual({ linkedSince: at, utilityMessages: true });
  });

  test('H1: nothing but the named fields reaches the view, whatever a row carries', async () => {
    mockRpc.mockResolvedValue({ data: baseCard(), error: null });
    const text = JSON.stringify(await loadMyGymCard(GYM));
    for (const planted of ['PLANTED-SNAPSHOT-NOTE', 'PLANTED-VISIT-REASON', '+916000000101'])
      expect(text).not.toContain(planted);
    for (const key of ['notes', 'tags', 'external_id', 'linked_user_id', 'reason', 'phone'])
      expect(text).not.toContain(`"${key}"`);
  });

  test('H1: a card that carries a staff-only member field is refused whole, never shown', async () => {
    for (const field of ['notes', 'tags', 'external_id']) {
      const card = baseCard();
      mockRpc.mockResolvedValue({
        data: { ...card, member: { ...card.member, [field]: 'PLANTED-STAFF-ONLY' } },
        error: null,
      });
      await expect(loadMyGymCard(GYM)).rejects.toThrow();
    }
  });

  test('a card for another gym than the one asked for is refused', async () => {
    const card = baseCard();
    mockRpc.mockResolvedValue({
      data: { ...card, gym: { ...card.gym, id: OTHER }, member: { ...card.member, gym_id: OTHER } },
      error: null,
    });
    await expect(loadMyGymCard(GYM)).rejects.toThrow(/gym/i);
  });

  test('a card with no freezes list (a client older than the server’s card) is refused', async () => {
    const { freezes: _freezes, ...rest } = baseCard();
    mockRpc.mockResolvedValue({ data: rest, error: null });
    await expect(loadMyGymCard(GYM)).rejects.toThrow();
  });

  test('the server’s error reaches the caller', async () => {
    mockRpc.mockResolvedValue({
      data: null,
      error: { message: 'not found', code: 'PT404' },
      status: 404,
    });
    await expect(loadMyGymCard(GYM)).rejects.toMatchObject({ code: 'PT404', status: 404 });
  });
});

describe('permissions', () => {
  test('setUtilityMessages sends the choice for this gym and returns what the server now holds', async () => {
    mockRpc.mockResolvedValue({ data: { gymId: GYM, utilityMessages: false }, error: null });
    expect(await setUtilityMessages(GYM, false)).toBe(false);
    expect(mockRpc).toHaveBeenCalledWith('gym_utility_set_v1', { p_gym: GYM, p_enabled: false });
  });

  test('unlinkGym leaves the gym and says so only when the server confirms it', async () => {
    mockRpc.mockResolvedValue({ data: { gymId: GYM, status: 'unlinked' }, error: null });
    await expect(unlinkGym(GYM)).resolves.toBeUndefined();
    expect(mockRpc).toHaveBeenCalledWith('gym_unlink_v1', { p_gym: GYM });
    mockRpc.mockResolvedValue({ data: { gymId: GYM, status: 'still_here' }, error: null });
    await expect(unlinkGym(GYM)).rejects.toThrow();
  });

  test('a refused unlink is an error', async () => {
    mockRpc.mockResolvedValue({ data: null, error: { message: 'no', code: '42501' }, status: 403 });
    await expect(unlinkGym(GYM)).rejects.toMatchObject({ code: '42501' });
  });
});
