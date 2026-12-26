import { act, renderHook } from '@testing-library/react-native';
import { freezeCommand, freezePreview } from '../../freeze-api';
import { usePauses, type Freeze } from '../use-pauses';

jest.mock('@react-native-async-storage/async-storage', () => ({}));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'operation-1' }));
jest.mock('../../freeze-api', () => ({
  freezeCommand: jest.fn(),
  freezePreview: jest.fn(),
  freezeReviewSchema: { parse: (value: unknown) => value },
}));

const FREEZE = { id: 'f1' } as Freeze;
const DATA = { previewHash: 'hash-1' };
const refresh = jest.fn(async () => ({}) as never);
const coded = (code: string) => Object.assign(new Error('raw words from the server'), { code });
const start = () => renderHook(() => usePauses({ gymId: 'g', memberId: 'm', refresh })).result;

beforeEach(() => {
  refresh.mockClear();
  jest
    .mocked(freezeCommand)
    .mockReset()
    .mockResolvedValue(DATA as never);
  jest
    .mocked(freezePreview)
    .mockReset()
    .mockResolvedValue(DATA as never);
});

test('a decision is previewed, then saved with the preview it was made from', async () => {
  const hook = start();
  await act(async () => void (await hook.current.preview(FREEZE, 'approve')));
  expect(hook.current.review).toMatchObject({ kind: 'approve', data: DATA });
  expect(freezeCommand).not.toHaveBeenCalled();
  await act(async () => void (await hook.current.confirm()));
  expect(freezeCommand).toHaveBeenCalledWith(
    'g',
    'approve',
    { memberId: 'm', freezeId: 'f1', shiftRenewals: true, previewHash: 'hash-1' },
    'operation-1',
  );
  expect(hook.current.outcome).toMatchObject({ kind: 'approve' });
  expect(hook.current.review).toBeNull();
  expect(refresh).toHaveBeenCalledTimes(1);
});

test('a refusal is one of the app’s own sentences, and what was asked can be sent again', async () => {
  jest.mocked(freezeCommand).mockRejectedValueOnce(coded('PT422'));
  const hook = start();
  let sent = true;
  await act(async () => {
    sent = await hook.current.send('request', { reason: 'Travel' }, 'operation-1');
  });
  expect(sent).toBe(false);
  expect(hook.current.problem).toBe('ownErrRejected');
  expect(hook.current.busy).toBe(false);
  await act(async () => {
    sent = await hook.current.send('request', { reason: 'Travel' }, 'operation-1');
  });
  expect(sent).toBe(true);
  expect(hook.current.problem).toBeNull();
});

test('a request that was saved unanswered is said so, read again, and the caller can renew its ids', async () => {
  const reused = Object.assign(new Error('Command ID reused'), { code: '22023' });
  jest.mocked(freezeCommand).mockRejectedValueOnce(reused);
  const hook = start();
  const savedBefore = jest.fn();
  await act(async () => void (await hook.current.send('request', {}, 'operation-1', savedBefore)));
  expect(savedBefore).toHaveBeenCalledTimes(1);
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(hook.current.problem).toBe('deskErrSavedBefore');
});

test('dates that changed elsewhere close the review and read the member again', async () => {
  const hook = start();
  await act(async () => void (await hook.current.preview(FREEZE, 'approve')));
  jest.mocked(freezeCommand).mockRejectedValueOnce(coded('PT409'));
  await act(async () => void (await hook.current.confirm()));
  expect(hook.current.review).toBeNull();
  expect(hook.current.outcome).toBeNull();
  expect(hook.current.problem).toBe('ownErrChanged');
  expect(refresh).toHaveBeenCalledTimes(1);
});

test('two taps send once', async () => {
  const hook = start();
  await act(async () => {
    await Promise.all([
      hook.current.send('cancel', { freezeId: 'f1' }, 'operation-1'),
      hook.current.send('cancel', { freezeId: 'f1' }, 'operation-1'),
    ]);
  });
  expect(freezeCommand).toHaveBeenCalledTimes(1);
});
