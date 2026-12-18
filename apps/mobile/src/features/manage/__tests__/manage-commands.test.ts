import { foodPayloadSchemas, planPayloadSchemas } from '@fitlog/domain';
import {
  deleteExercise,
  deleteFood,
  deleteOperation,
  deleteProgramme,
  isInUseRefusal,
} from '../manage-commands';
import { exercise, programme } from '@/features/training/__tests__/train-fixtures';
import { food } from '@/features/food/__tests__/food-fixtures';

const OWNER = '00000000-0000-4000-8000-0000000000aa';
const OP = '00000000-0000-4000-8000-0000000000bb';
const mockRpc = jest.fn();
jest.mock('@/lib/supabase', () => ({ requireBackend: () => ({ rpc: mockRpc }) }));
const sent = () => mockRpc.mock.calls.map(([, args]) => args.p_operation);

beforeEach(() => mockRpc.mockReset().mockResolvedValue({ data: {}, error: null }));

describe('delete commands (server programme.delete, exercise.delete, food.delete, AP-1)', () => {
  it('builds a delete at the version the member saw, with the empty payload the server takes', () => {
    const op = deleteOperation(
      'programme.delete',
      '00000000-0000-4000-8000-0000000000e1',
      4,
      OWNER,
      OP,
    );
    expect(op).toMatchObject({
      id: OP,
      ownerId: OWNER,
      kind: 'programme.delete',
      baseRevision: 4,
      payload: {},
      status: 'pending',
    });
    expect(planPayloadSchemas['programme.delete'].safeParse(op.payload).success).toBe(true);
  });
  it('deleteProgramme sends programme.delete for the programme at its version', async () => {
    const p = programme({ version: 7 });
    await deleteProgramme(p, OWNER, { operationId: OP });
    expect(sent()).toEqual([
      expect.objectContaining({
        kind: 'programme.delete',
        entityId: p.id,
        baseRevision: 7,
        id: OP,
      }),
    ]);
  });
  it('deleteExercise sends exercise.delete at the latest version', async () => {
    const e = exercise({ version: 3, ownerId: OWNER });
    await deleteExercise(e, OWNER, { operationId: OP });
    expect(sent()[0]).toMatchObject({ kind: 'exercise.delete', entityId: e.id, baseRevision: 3 });
    expect(planPayloadSchemas['exercise.delete'].safeParse(sent()[0].payload).success).toBe(true);
  });
  it('deleteFood sends food.delete at the food version', async () => {
    const f = food({ version: 2, ownerId: OWNER });
    await deleteFood(f, OWNER, { operationId: OP });
    expect(sent()[0]).toMatchObject({ kind: 'food.delete', entityId: f.id, baseRevision: 2 });
    expect(foodPayloadSchemas['food.delete'].safeParse(sent()[0].payload).success).toBe(true);
  });
  it('lets a server refusal through so the screen can tell "in use" from a failure', async () => {
    mockRpc.mockResolvedValueOnce({ data: null, error: { code: '23503', message: 'In use' } });
    await expect(deleteProgramme(programme(), OWNER, { operationId: OP })).rejects.toMatchObject({
      code: '23503',
    });
  });
});

describe('isInUseRefusal', () => {
  it('is true only for the server answer that says the item is used', () => {
    expect(isInUseRefusal({ code: '23503', message: 'x' })).toBe(true);
    for (const other of [
      { code: '40001', message: 'x' },
      { code: '42501' },
      new Error('network'),
      null,
      undefined,
      'x',
    ])
      expect(isInUseRefusal(other)).toBe(false);
  });
});
