import { exerciseArchivePayloadSchema, exerciseSavePayloadSchema } from '@fitlog/domain';
import {
  archiveExercise,
  exerciseArchiveOperation,
  exerciseSaveOperation,
  saveExercise,
} from '../library/exercise-commands';
import { exercise } from './train-fixtures';

const OWNER = '00000000-0000-4000-8000-0000000000aa';
const OP = '00000000-0000-4000-8000-0000000000bb';
const mockRpc = jest.fn();
jest.mock('@/lib/supabase', () => ({ requireBackend: () => ({ rpc: mockRpc }) }));

const mine = exercise({
  ownerId: OWNER,
  name: 'Cable fly',
  equipment: 'Cable',
  primaryMuscles: ['Chest'],
});

describe('exercise commands (server exercise.save and exercise.archive, MB-2)', () => {
  beforeEach(() => mockRpc.mockReset().mockResolvedValue({ data: {}, error: null }));
  it('builds exercise.save with base 0 for a new exercise and the current version for an edit, carrying only what the member wrote', () => {
    const created = exerciseSaveOperation(mine, OWNER, OP, 0, '2026-12-05T06:00:00.000Z');
    expect(created).toMatchObject({
      kind: 'exercise.save',
      entityId: mine.id,
      baseRevision: 0,
      ownerId: OWNER,
      status: 'pending',
    });
    expect(exerciseSavePayloadSchema.parse(created.payload).exercise).toMatchObject({
      name: 'Cable fly',
      primaryMuscles: ['Chest'],
    });
    expect(JSON.stringify(created.payload)).not.toContain('ownerId');
    expect(exerciseSaveOperation(mine, OWNER, OP, 3).baseRevision).toBe(3);
  });
  it('builds exercise.archive and exercise.restore as the archived flag', () => {
    expect(
      exerciseArchivePayloadSchema.parse(
        exerciseArchiveOperation(mine.id, OWNER, OP, 2, true).payload,
      ),
    ).toEqual({ archived: true });
    expect(
      exerciseArchivePayloadSchema.parse(
        exerciseArchiveOperation(mine.id, OWNER, OP, 2, false).payload,
      ),
    ).toEqual({ archived: false });
  });
  it('sends through apply_operation_v1 with the operation id the caller keeps, so a retry replays and does not apply twice', async () => {
    await saveExercise(mine, OWNER, { baseRevision: 0, operationId: OP });
    await archiveExercise(mine, OWNER, true, { operationId: OP });
    expect(mockRpc).toHaveBeenCalledTimes(2);
    expect(mockRpc.mock.calls[0]![0]).toBe('apply_operation_v1');
    expect(mockRpc.mock.calls[0]![1].p_operation.id).toBe(OP);
    expect(mockRpc.mock.calls[1]![1].p_operation).toMatchObject({
      kind: 'exercise.archive',
      baseRevision: mine.version,
    });
  });
  it('throws the server refusal so the screen can show it with a reference', async () => {
    mockRpc.mockResolvedValueOnce({
      data: null,
      error: new Error('Catalogue exercises are read-only'),
    });
    await expect(saveExercise(mine, OWNER, { baseRevision: 1, operationId: OP })).rejects.toThrow(
      'read-only',
    );
  });
});
