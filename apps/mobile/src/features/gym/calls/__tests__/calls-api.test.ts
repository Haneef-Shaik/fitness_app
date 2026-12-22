import { loadCalls, sendAlertCommand } from '../calls-api';

const GYM = '11111111-1111-4111-8111-111111111111';
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const mockRpc = jest.fn();
const mockSelect = jest.fn();
const mockEq = jest.fn();
const mockIn = jest.fn();
const mockFrom = jest.fn((_table: string) => ({ select: mockSelect }));
jest.mock('@/lib/supabase', () => ({
  requireBackend: () => ({
    rpc: (name: string, args: unknown) => mockRpc(name, args),
    from: (table: string) => mockFrom(table),
  }),
}));

const renewal = (n: number) => ({
  memberId: id(n),
  membershipId: id(1000 + n),
  lastIncluded: '2026-12-01',
  daysOverdue: 3,
  contactAllowed: true,
});
const calls = (count: number) => ({
  asOf: '2026-12-23',
  coverage: { mode: 'partial', days: [] },
  overdueRenewals: Array.from({ length: count }, (_, i) => renewal(i + 1)),
  absenceHigh: [],
  absenceLow: [],
  praise: [],
});

beforeEach(() => {
  jest.clearAllMocks();
  mockSelect.mockReturnValue({ eq: mockEq });
  mockEq.mockReturnValue({ in: mockIn });
  mockIn.mockImplementation(async (_c: string, ids: string[]) => ({
    data: ids.map((memberId) => ({ id: memberId, name: 'M', number: 1, phone: null })),
    error: null,
  }));
});

it('reads the lists, then only name, number and phone of the listed members of this gym', async () => {
  mockRpc.mockResolvedValue({ data: calls(2), error: null });
  const result = await loadCalls(GYM);
  expect(mockRpc).toHaveBeenCalledWith('gym_calls_v1', { p_gym: GYM });
  expect(mockFrom).toHaveBeenCalledWith('gym_members');
  expect(mockSelect).toHaveBeenCalledWith('id,name,number,phone');
  expect(mockEq).toHaveBeenCalledWith('gym_id', GYM);
  expect(mockIn).toHaveBeenCalledWith('id', [id(1), id(2)]);
  expect(result.members.get(id(2))?.name).toBe('M');
});

it('asks for long lists in pieces of at most 100', async () => {
  mockRpc.mockResolvedValue({ data: calls(230), error: null });
  const result = await loadCalls(GYM);
  expect(mockIn.mock.calls.map((c) => c[1].length)).toEqual([100, 100, 30]);
  expect(result.members.size).toBe(230);
});

it('asks for no members when the lists are empty', async () => {
  mockRpc.mockResolvedValue({ data: calls(0), error: null });
  await loadCalls(GYM);
  expect(mockFrom).not.toHaveBeenCalled();
});

it('refuses an answer that does not fit the contract', async () => {
  mockRpc.mockResolvedValue({ data: { ...calls(1), extra: 1 }, error: null });
  await expect(loadCalls(GYM)).rejects.toThrow();
});

it('passes on a refused read and a refused member read', async () => {
  mockRpc.mockResolvedValueOnce({ data: null, error: { code: '42501', message: 'no' } });
  await expect(loadCalls(GYM)).rejects.toMatchObject({ code: '42501' });
  mockRpc.mockResolvedValue({ data: calls(1), error: null });
  mockIn.mockResolvedValueOnce({ data: null, error: { code: '42501', message: 'no' } });
  await expect(loadCalls(GYM)).rejects.toMatchObject({ code: '42501' });
});

it('sends one command with the id it was given and reads the answer', async () => {
  mockRpc.mockResolvedValue({ data: { alertId: id(5), status: 'resolved' }, error: null });
  await sendAlertCommand({
    id: id(9),
    gymId: GYM,
    kind: 'alert.resolve',
    payload: { alertId: id(5) },
  });
  expect(mockRpc).toHaveBeenCalledWith('gym_alert_command_v1', {
    p_command: { id: id(9), gymId: GYM, kind: 'alert.resolve', payload: { alertId: id(5) } },
  });
});

it('refuses to send a command that carries free text', async () => {
  await expect(
    sendAlertCommand({
      id: id(9),
      gymId: GYM,
      kind: 'alert.resolve',
      payload: { alertId: id(5), note: 'x' },
    } as never),
  ).rejects.toThrow();
  expect(mockRpc).not.toHaveBeenCalled();
});
