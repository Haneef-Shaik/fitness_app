import { renderHook } from '@testing-library/react-native';
import { recordAnalyticsEvent, useScreenEvent } from '../analytics';

// PL-10: the phone's own two events. One call, never stored, bound to the account that opened the screen, and nothing but the
// event name, a new operation id and that account's id.

const mockRpc = jest.fn(async (..._args: unknown[]) => ({ data: true, error: null }));
let mockBackend: { rpc: typeof mockRpc } | null = { rpc: mockRpc };
jest.mock('@/lib/supabase', () => ({
  get supabase() {
    return mockBackend;
  },
}));
let mockNext = 0;
jest.mock('expo-crypto', () => ({
  randomUUID: () => `00000000-0000-4000-8000-${String(++mockNext).padStart(12, '0')}`,
}));

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const sent = () => mockRpc.mock.calls.map(([, args]) => args as Record<string, string>);

beforeEach(() => {
  mockRpc.mockClear();
  mockBackend = { rpc: mockRpc };
});

it('sends exactly the event, an operation id and the account that did it', async () => {
  await recordAnalyticsEvent('history_previous_opened', A);
  expect(mockRpc).toHaveBeenCalledWith('analytics_record_v1', {
    p_event: 'history_previous_opened',
    p_operation_id: expect.stringMatching(/^[0-9a-f-]{36}$/),
    p_user: A,
  });
});

it('a screen records once per opening, under the account that opened it', async () => {
  const hook = await renderHook(
    ({ user }: { user: string }) => useScreenEvent('history_previous_opened', user),
    { initialProps: { user: A } },
  );
  await hook.rerender({ user: A });
  expect(sent().map((args) => args.p_user)).toEqual([A]);
  await hook.rerender({ user: B });
  expect(sent().map((args) => args.p_user)).toEqual([A, B]);
  expect(sent()[0]?.p_operation_id).not.toBe(sent()[1]?.p_operation_id);
});

it('drops an event it cannot send: nothing is thrown, kept or sent again', async () => {
  mockRpc.mockRejectedValueOnce(new Error('offline'));
  await expect(recordAnalyticsEvent('paywall_opened', A)).resolves.toBeUndefined();
  await recordAnalyticsEvent('paywall_opened', B);
  // The second call carries only the second event: the first was not queued.
  expect(sent()).toHaveLength(2);
  expect(sent()[1]?.p_user).toBe(B);
});

it('sends nothing for an id that is not an account, or without a backend', async () => {
  await recordAnalyticsEvent('paywall_opened', 'Asha Rao');
  mockBackend = null;
  await recordAnalyticsEvent('paywall_opened', A);
  expect(mockRpc).not.toHaveBeenCalled();
});
