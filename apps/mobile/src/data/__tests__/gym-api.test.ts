import { gymCommandSchema } from '@fitlog/domain';
import { gymCommand } from '../gym-api';

/**
 * The one place a gym command leaves the phone for `gym_command_v1` (decision D16): every envelope names the account that
 * queued it. A command with an account (the outbox passes the one it stamped when the work was queued) is sent as written; a
 * screen's direct call, which is not queued, names the session it is made in.
 */
const mockRpc = jest.fn();
const mockGetSession = jest.fn();
jest.mock('@/lib/supabase', () => ({
  requireBackend: () => ({
    rpc: (...args: unknown[]) => mockRpc(...args),
    auth: { getSession: () => mockGetSession() },
  }),
}));
jest.mock('expo-crypto', () => ({ randomUUID: () => '00000000-0000-4000-8000-0000000000f0' }));

const A = '00000000-0000-4000-8000-00000000000a';
const B = '00000000-0000-4000-8000-00000000000b';
const GYM = '00000000-0000-4000-8000-000000000002';
const OP = '00000000-0000-4000-8000-000000000003';
const MEMBER = '00000000-0000-4000-8000-000000000105';
const payload = { memberId: MEMBER, visitId: OP, occurredAt: '2026-12-06T07:00:00.000Z' };
const sentCommand = () => mockRpc.mock.calls.at(-1)?.[1]?.p_command;

beforeEach(() => {
  jest.resetAllMocks();
  mockRpc.mockResolvedValue({ data: { ok: true }, error: null });
  mockGetSession.mockResolvedValue({ data: { session: { user: { id: B } } }, error: null });
});

describe('gymCommand', () => {
  test('sends the owner id it was given, even when another account is signed in now', async () => {
    await gymCommand(GYM, 'visit.record', payload, OP, A);
    expect(mockRpc).toHaveBeenCalledWith('gym_command_v1', {
      p_command: { id: OP, gymId: GYM, ownerId: A, kind: 'visit.record', payload },
    });
    expect(mockGetSession).not.toHaveBeenCalled();
    expect(gymCommandSchema.safeParse(sentCommand()).success).toBe(true);
  });

  test('a direct call with no owner id names the account signed in when it is made', async () => {
    await gymCommand(GYM, 'visit.record', payload, OP);
    expect(sentCommand()).toEqual({
      id: OP,
      gymId: GYM,
      ownerId: B,
      kind: 'visit.record',
      payload,
    });
    expect(gymCommandSchema.safeParse(sentCommand()).success).toBe(true);
  });

  test('a direct call with nobody signed in sends nothing and says the account changed', async () => {
    mockGetSession.mockResolvedValue({ data: { session: null }, error: null });
    await expect(gymCommand(GYM, 'visit.record', payload, OP)).rejects.toMatchObject({
      code: 'ACCOUNT_CHANGED',
    });
    expect(mockRpc).not.toHaveBeenCalled();
  });

  test('a session that cannot be read sends nothing', async () => {
    const failure = Object.assign(new Error('storage unavailable'), { code: 'X1' });
    mockGetSession.mockResolvedValue({ data: { session: null }, error: failure });
    await expect(gymCommand(GYM, 'visit.record', payload, OP)).rejects.toBe(failure);
    expect(mockRpc).not.toHaveBeenCalled();
  });

  test('a kind the server does not serve, or an owner id that is not an id, is refused before a request is made', async () => {
    await expect(gymCommand(GYM, 'member.unknown', payload, OP, A)).rejects.toMatchObject({
      name: 'ZodError',
    });
    // An empty id is not "no id": it is not replaced by the session's.
    for (const bad of ['not-an-id', '']) {
      await expect(gymCommand(GYM, 'visit.record', payload, OP, bad)).rejects.toMatchObject({
        name: 'ZodError',
      });
    }
    expect(mockRpc).not.toHaveBeenCalled();
  });

  test('the server refusal reaches the caller with its code and hint', async () => {
    const refusal = { code: 'PT412', hint: 'owner_mismatch', message: 'refused' };
    mockRpc.mockResolvedValue({ data: null, error: refusal });
    await expect(gymCommand(GYM, 'visit.record', payload, OP, A)).rejects.toBe(refusal);
  });

  test('the payload is sent as plain data: undefined fields are dropped, nothing else changes', async () => {
    await gymCommand(GYM, 'visit.record', { ...payload, note: undefined }, OP, A);
    expect(sentCommand().payload).toEqual(payload);
  });
});
