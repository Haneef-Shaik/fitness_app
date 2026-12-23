import {
  confirmJoin,
  declineJoin,
  joinFailureHint,
  loadJoinRequests,
  loadMyJoinRequests,
  needsStaffConfirmation,
  requestJoin,
  unlinkMember,
  withdrawJoin,
} from '../gym-join-api';

/** G18.join: the app side of joining without a verified phone. Every answer is parsed against the published contract (0.20.0). */
const mockRpc = jest.fn();
const mockGetSession = jest.fn();
jest.mock('@/lib/supabase', () => ({
  requireBackend: () => ({
    rpc: (...a: unknown[]) => mockRpc(...a),
    auth: { getSession: () => mockGetSession() },
  }),
}));
jest.mock('expo-crypto', () => ({ randomUUID: () => '99999999-9999-4999-8999-999999999999' }));

const GYM = 'cad98471-6aeb-4171-a07b-292ec9fa115a';
const MEMBER = '496ba828-f7b8-4409-961f-b7a9d37df00e';
const REQUEST = '3e983a7c-dd6a-45ae-906c-083fa90dedb9';
const at = '2026-12-23T09:00:00+00:00';
const CMD = '88888888-8888-4888-8888-888888888888';
const answer = (data: unknown) => mockRpc.mockResolvedValue({ data, error: null, status: 200 });
const pending = {
  status: 'requested',
  requestId: REQUEST,
  gymName: 'Iron Works',
  matchCode: '004211',
  expiresAt: at,
};

beforeEach(() => {
  mockRpc.mockReset();
  mockGetSession.mockReset();
});

test('a request sends the normalised code, the notice and the email choice and returns the code to show', async () => {
  answer(pending);
  await expect(requestJoin('abcd-efgh-jklm', false)).resolves.toEqual(pending);
  expect(mockRpc).toHaveBeenCalledWith('gym_join_request_v1', {
    p_token: 'ABCDEFGHJKLM',
    p_notice: 'development-notice:v1',
    p_share_email: false,
  });
});

test('a code of the wrong shape never reaches the server', async () => {
  await expect(requestJoin('ABC', true)).resolves.toEqual({
    status: 'rejected',
    reason: 'invalid',
  });
  expect(mockRpc).not.toHaveBeenCalled();
});

test('an answer outside the contract is thrown, not shown', async () => {
  answer({ ...pending, memberName: 'Asha Rao' });
  await expect(requestJoin('ABCDEFGHJKLM', false)).rejects.toThrow();
  answer([{ requestId: REQUEST, userId: REQUEST }]);
  await expect(loadJoinRequests(GYM)).rejects.toThrow();
});

test('the member reads and withdraws their own requests', async () => {
  const item = {
    requestId: REQUEST,
    gymId: GYM,
    gymName: 'Iron Works',
    status: 'pending',
    requestedAt: at,
    expiresAt: at,
    matchCode: '004211',
  };
  answer([item]);
  await expect(loadMyJoinRequests()).resolves.toEqual([item]);
  expect(mockRpc).toHaveBeenLastCalledWith('gym_join_status_v1', {});
  answer({ requestId: REQUEST, status: 'withdrawn' });
  await withdrawJoin(REQUEST);
  expect(mockRpc).toHaveBeenLastCalledWith('gym_join_withdraw_v1', { p_request: REQUEST });
});

test('staff commands carry their own kind, payload and command id', async () => {
  answer({ status: 'code_mismatch', attemptsLeft: 3 });
  await expect(confirmJoin(GYM, REQUEST, '12 34 56', CMD)).resolves.toEqual({
    status: 'code_mismatch',
    attemptsLeft: 3,
  });
  expect(mockRpc).toHaveBeenLastCalledWith('gym_join_command_v1', {
    p_command: {
      id: CMD,
      gymId: GYM,
      kind: 'join.confirm',
      payload: { requestId: REQUEST, matchCode: '123456' },
    },
  });
  answer({ status: 'declined', requestId: REQUEST });
  await declineJoin(GYM, REQUEST);
  expect(mockRpc.mock.calls.at(-1)?.[1].p_command).toMatchObject({
    kind: 'join.decline',
    payload: { requestId: REQUEST },
  });
  answer({ status: 'unlinked', memberId: MEMBER });
  await unlinkMember(GYM, MEMBER, 4);
  expect(mockRpc.mock.calls.at(-1)?.[1].p_command).toMatchObject({
    kind: 'member.unlink',
    payload: { memberId: MEMBER, expectedRevision: 4 },
  });
});

test('a refused command keeps the server hint so the screen can say why', async () => {
  mockRpc.mockResolvedValue({
    data: null,
    error: { message: 'x', code: 'PT409', hint: 'already_linked' },
    status: 409,
  });
  const error = await declineJoin(GYM, REQUEST).catch((e: unknown) => e);
  expect(joinFailureHint(error)).toBe('already_linked');
  expect(joinFailureHint(new Error('boom'))).toBeNull();
});

test('only a session without a confirmed phone needs the gym to confirm; an unknown session does not decide', async () => {
  const session = (user: object) =>
    mockGetSession.mockResolvedValue({ data: { session: { user } }, error: null });
  session({ phone: '916000000101', phone_confirmed_at: at });
  await expect(needsStaffConfirmation()).resolves.toBe(false);
  session({ phone: '916000000101' });
  await expect(needsStaffConfirmation()).resolves.toBe(true);
  session({ email: 'a@example.invalid' });
  await expect(needsStaffConfirmation()).resolves.toBe(true);
  mockGetSession.mockResolvedValue({ data: { session: null }, error: null });
  await expect(needsStaffConfirmation()).resolves.toBe(false);
  mockGetSession.mockRejectedValue(new Error('no session'));
  await expect(needsStaffConfirmation()).resolves.toBe(false);
});
