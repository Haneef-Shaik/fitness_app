/**
 * MB-6 revoked direct writes on body_entries and goals: the app writes them only as server commands (body.save, body.delete,
 * goal.save, goal.delete) through apply_operation_v1, which keeps a revision history and refuses a stale base revision.
 */
import type { BodyEntry, Goal, Operation } from '@fitlog/domain';
import { deleteBody, deleteGoal, saveBody, saveGoal } from '../api';
import {
  bodyDeleteOperation,
  bodySaveOperation,
  goalDeleteOperation,
  goalSaveOperation,
} from '../body-goal-commands';

const OWNER = '00000000-0000-4000-8000-000000000001';
const OPERATION = '00000000-0000-4000-8000-0000000000aa';
const CREATED = '2026-11-12T08:00:00.000Z';

const mockRpc = jest.fn();
const mockFrom = jest.fn();
jest.mock('@/lib/supabase', () => ({
  requireBackend: () => ({ rpc: mockRpc, from: mockFrom }),
}));
jest.mock('expo-crypto', () => ({ randomUUID: () => '00000000-0000-4000-8000-0000000000aa' }));

const entry: BodyEntry = {
  id: '00000000-0000-4000-8000-000000000010',
  ownerId: OWNER,
  measuredAt: '2026-11-12T03:00:00.000Z',
  localDate: '2026-11-12',
  timezone: 'Asia/Kolkata',
  weightKg: 78.4,
  bodyFat: null,
  measurements: { waist: 82 },
  notes: 'after run',
  deletedAt: null,
  revision: 2,
  source: null,
  externalId: null,
  sourceApp: null,
};
const goal: Goal = {
  id: '00000000-0000-4000-8000-000000000020',
  name: 'Bench 100',
  type: 'strength',
  metric: 'max_load',
  exerciseId: '00000000-0000-4000-8000-000000000030',
  exerciseVersion: 1,
  loadBasis: 'total',
  fixedLoadKg: null,
  baseline: 80,
  baselineSetId: '00000000-0000-4000-8000-000000000040',
  baselineCutoff: '2026-11-01T00:00:00.000Z',
  startDate: '2026-11-01',
  deadline: null,
  target: 100,
  rangeMin: null,
  rangeMax: null,
  status: 'active',
  notes: '',
  revision: 3,
  deletedAt: null,
};

const envelope = (op: Operation) => ({
  id: op.id,
  ownerId: op.ownerId,
  entityId: op.entityId,
  kind: op.kind,
  baseRevision: op.baseRevision,
  payload: op.payload,
});

beforeEach(() => {
  mockRpc.mockReset().mockResolvedValue({ data: { id: entry.id, revision: 1 }, error: null });
  mockFrom.mockReset();
});

describe('body and goal command operations', () => {
  it('body.save carries only the fields the server reads, never the id, owner, date or revision', () => {
    const op = bodySaveOperation(entry, OPERATION, 0, CREATED);
    expect(envelope(op)).toEqual({
      id: OPERATION,
      ownerId: OWNER,
      entityId: entry.id,
      kind: 'body.save',
      baseRevision: 0,
      payload: {
        measuredAt: entry.measuredAt,
        timezone: 'Asia/Kolkata',
        weightKg: 78.4,
        bodyFat: null,
        measurements: { waist: 82 },
        notes: 'after run',
      },
    });
    expect(op).toMatchObject({ createdAt: CREATED, dependencies: [], status: 'pending' });
  });

  it('an edit names the revision it was made from', () => {
    expect(bodySaveOperation(entry, OPERATION, 2, CREATED).baseRevision).toBe(2);
  });

  it('body.delete and goal.delete send the base revision and no payload', () => {
    expect(envelope(bodyDeleteOperation(OWNER, entry.id, 2, OPERATION, CREATED))).toEqual({
      id: OPERATION,
      ownerId: OWNER,
      entityId: entry.id,
      kind: 'body.delete',
      baseRevision: 2,
      payload: {},
    });
    expect(envelope(goalDeleteOperation(OWNER, goal.id, 3, OPERATION, CREATED))).toEqual({
      id: OPERATION,
      ownerId: OWNER,
      entityId: goal.id,
      kind: 'goal.delete',
      baseRevision: 3,
      payload: {},
    });
  });

  it('goal.save carries the goal fields, the baseline set included', () => {
    const op = goalSaveOperation(goal, OWNER, OPERATION, 3, CREATED);
    expect(op.kind).toBe('goal.save');
    expect(op.baseRevision).toBe(3);
    expect(op.payload).toEqual({
      name: 'Bench 100',
      type: 'strength',
      metric: 'max_load',
      exerciseId: goal.exerciseId,
      exerciseVersion: 1,
      loadBasis: 'total',
      fixedLoadKg: null,
      baseline: 80,
      baselineSetId: goal.baselineSetId,
      baselineCutoff: goal.baselineCutoff,
      startDate: '2026-11-01',
      deadline: null,
      target: 100,
      rangeMin: null,
      rangeMax: null,
      status: 'active',
      notes: '',
    });
  });

  it('refuses a record that is not valid before anything is sent', () => {
    expect(() => bodySaveOperation({ ...entry, weightKg: 501 }, OPERATION, 0, CREATED)).toThrow();
    expect(() =>
      goalSaveOperation({ ...goal, deadline: '2026-10-01' }, OWNER, OPERATION, 0, CREATED),
    ).toThrow();
    expect(() => bodySaveOperation(entry, OPERATION, -1, CREATED)).toThrow();
  });
});

describe('the api sends body and goal writes as commands', () => {
  it('saveBody creates through apply_operation_v1 and never writes the table', async () => {
    await saveBody(entry);
    expect(mockFrom).not.toHaveBeenCalled();
    expect(mockRpc).toHaveBeenCalledTimes(1);
    const [name, args] = mockRpc.mock.calls[0]!;
    expect(name).toBe('apply_operation_v1');
    expect(args.p_operation).toMatchObject({
      id: OPERATION,
      kind: 'body.save',
      entityId: entry.id,
      baseRevision: 0,
    });
  });

  it('saveBody edits from a base revision, and deleteBody and deleteGoal send their commands', async () => {
    await saveBody(entry, { baseRevision: 2, operationId: '00000000-0000-4000-8000-0000000000bb' });
    await deleteBody(entry, { operationId: '00000000-0000-4000-8000-0000000000cc' });
    await deleteGoal(goal, OWNER);
    expect(
      mockRpc.mock.calls.map(([, a]) => [
        a.p_operation.id,
        a.p_operation.kind,
        a.p_operation.baseRevision,
      ]),
    ).toEqual([
      ['00000000-0000-4000-8000-0000000000bb', 'body.save', 2],
      ['00000000-0000-4000-8000-0000000000cc', 'body.delete', 2],
      [OPERATION, 'goal.delete', 3],
    ]);
    expect(mockFrom).not.toHaveBeenCalled();
  });

  it('saveGoal creates a goal through apply_operation_v1', async () => {
    await saveGoal(goal, OWNER);
    const [name, args] = mockRpc.mock.calls[0]!;
    expect(name).toBe('apply_operation_v1');
    expect(args.p_operation).toMatchObject({ kind: 'goal.save', ownerId: OWNER, baseRevision: 0 });
    expect(mockFrom).not.toHaveBeenCalled();
  });

  it('throws the server refusal instead of reporting success', async () => {
    mockRpc.mockResolvedValue({
      data: null,
      error: { code: '40001', message: 'Body entry changed' },
    });
    await expect(saveBody(entry, { baseRevision: 1 })).rejects.toMatchObject({ code: '40001' });
    await expect(saveGoal(goal, OWNER)).rejects.toMatchObject({ code: '40001' });
  });
});

// AP-10: an imported weight carries where it came from on its create only; the server keeps it through later edits.
describe('body.save provenance', () => {
  const imported: BodyEntry = {
    ...entry,
    source: 'health_connect',
    externalId: 'hc-record-1',
    sourceApp: 'com.example.scale',
  };

  it('sends the source, external id and source app when the entry is created', () => {
    expect(bodySaveOperation(imported, OPERATION, 0, CREATED).payload).toMatchObject({
      source: 'health_connect',
      externalId: 'hc-record-1',
      sourceApp: 'com.example.scale',
    });
  });

  it('sends no provenance on an edit, nor for a typed entry', () => {
    for (const payload of [
      bodySaveOperation(imported, OPERATION, 2, CREATED).payload,
      bodySaveOperation(entry, OPERATION, 0, CREATED).payload,
    ]) {
      expect(payload).not.toHaveProperty('source');
      expect(payload).not.toHaveProperty('externalId');
      expect(payload).not.toHaveProperty('sourceApp');
    }
  });
});
