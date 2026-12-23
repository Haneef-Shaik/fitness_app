import { gymCheckin, loadMyVisits, loadStaffVisits, previewVisitImport } from '../gym-visits-api';

// G19.app: the wire wrapper of the visit RPCs. Its parse of the command is the last thing between a stray key (a coordinate) and the network,
// and its errors keep code, hint and status so callers decide on those and never on the server's words.
const mockRpc = jest.fn();
jest.mock('@/lib/supabase', () => ({
  requireBackend: () => ({ rpc: (...a: unknown[]) => mockRpc(...a) }),
}));

const GYM = 'cad98471-6aeb-4171-a07b-292ec9fa115a';
const CMD = '00000000-0000-4000-8000-000000000003';
const VISIT = '00000000-0000-4000-8000-000000000004';
const AT = '2026-12-21T05:00:00.000Z';
const command = (payload: Record<string, unknown> = {}) => ({
  id: CMD,
  gymId: GYM,
  kind: 'visit.checkin',
  payload: { visitId: VISIT, occurredAt: AT, clientNow: AT, locationBand: 'unknown', ...payload },
});
const answer = {
  eventId: VISIT,
  visitId: VISIT,
  occurredAt: AT,
  localDate: '2026-12-21',
  verification: 'unverified',
  eligible: false,
  reasons: ['unverified'],
  eligibilityVersion: 1,
  counted: true,
  duplicate: false,
};

beforeEach(() => mockRpc.mockReset());

describe('gymCheckin', () => {
  test('sends the command to gym_checkin_v1 as p_command and returns the parsed answer', async () => {
    mockRpc.mockResolvedValue({ data: answer, error: null, status: 200 });
    await expect(gymCheckin(command())).resolves.toMatchObject({ visitId: VISIT });
    expect(mockRpc).toHaveBeenCalledWith('gym_checkin_v1', { p_command: command() });
  });

  test.each([
    ['latitude', 12.97],
    ['longitude', 77.59],
    ['surprise', true],
  ])('a command carrying %s never reaches the network', async (field, value) => {
    await expect(gymCheckin(command({ [field]: value }))).rejects.toThrow();
    expect(mockRpc).not.toHaveBeenCalled();
  });

  test('a refusal keeps the code, hint and status and not only the words', async () => {
    mockRpc.mockResolvedValue({
      data: null,
      error: { message: 'words', code: 'PT422', hint: 'poster_invalid' },
      status: 422,
    });
    await expect(gymCheckin(command())).rejects.toMatchObject({
      code: 'PT422',
      hint: 'poster_invalid',
      status: 422,
    });
  });

  test('an answer that does not fit the contract is rejected', async () => {
    mockRpc.mockResolvedValue({ data: { ...answer, latitude: 1 }, error: null, status: 200 });
    await expect(gymCheckin(command())).rejects.toThrow();
  });
});

describe('the reads', () => {
  test('my visits asks for one gym and a limit', async () => {
    mockRpc.mockResolvedValue({ data: { visits: [] }, error: null, status: 200 });
    await loadMyVisits(GYM, 20);
    expect(mockRpc).toHaveBeenCalledWith('gym_my_visits_v1', { p_gym: GYM, p_limit: 20 });
  });

  test('staff visits send only the filters that were asked for', async () => {
    mockRpc.mockResolvedValue({ data: { visits: [] }, error: null, status: 200 });
    await loadStaffVisits(GYM, { status: 'needs_review', member: VISIT, limit: 7 });
    expect(mockRpc).toHaveBeenLastCalledWith('gym_visits_v1', {
      p_gym: GYM,
      p_status: 'needs_review',
      p_member: VISIT,
      p_limit: 7,
    });
    await loadStaffVisits(GYM, { status: 'all' });
    expect(mockRpc).toHaveBeenLastCalledWith('gym_visits_v1', { p_gym: GYM, p_limit: 50 });
  });

  test('a read that fails throws with the status of the answer', async () => {
    mockRpc.mockResolvedValue({ data: null, error: { message: 'x', code: 'PT404' }, status: 404 });
    await expect(loadMyVisits(GYM)).rejects.toMatchObject({ code: 'PT404', status: 404 });
  });

  test('the import preview names the gym, the device and the rows', async () => {
    mockRpc.mockResolvedValue({ data: { nope: true }, error: null, status: 200 });
    await expect(previewVisitImport(GYM, 'door-1', [{ a: 1 }])).rejects.toThrow();
    expect(mockRpc).toHaveBeenCalledWith('gym_visit_import_preview_v1', {
      p_gym: GYM,
      p_device: 'door-1',
      p_rows: [{ a: 1 }],
    });
  });
});
