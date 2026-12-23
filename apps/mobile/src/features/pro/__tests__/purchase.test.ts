/**
 * G15.app: what the phone does with a store purchase. The server's answer decides; anything but a definite refusal keeps the
 * purchase in "verifying" so the member is never asked to pay twice, and the store is finished only after the server has it.
 */
import type { ProStatus } from '@fitlog/domain';
import { ProError, type ProClient, type ProErrorCode } from '@/data/pro';
import { reconcile, settle } from '../purchase';
import { billingStore } from '../store-adapter';
import { proStatus, standInStore } from './pro-fixtures';

const client = (answers: Record<string, ProStatus | ProErrorCode>): ProClient => ({
  status: jest.fn(async () => proStatus()),
  verify: jest.fn(async (_provider: string, token: string) => {
    const answer = answers[token] ?? 'failed';
    if (typeof answer === 'string') throw new ProError(answer);
    return { outcome: 'applied' as const, status: answer };
  }),
});

test('there is no store until a provider is chosen', () => {
  expect(billingStore()).toBeNull();
});

test('a confirmed purchase is finished with the store and leaves no mark', async () => {
  const store = standInStore();
  const out = await settle(client({ a: proStatus('pro_active') }), store, ['a'], true);
  expect(out.mark).toBe('none');
  expect(out.status?.entitlement.state).toBe('pro_active');
  expect(store.finish).toHaveBeenCalledWith('a');
});

test('a purchase the store has not completed is pending and is never finished', async () => {
  const store = standInStore();
  const out = await settle(client({ a: proStatus('free', { pending: true }) }), store, ['a'], true);
  expect(out.mark).toBe('pending');
  expect(store.finish).not.toHaveBeenCalled();
});

test('a server answer that is not entitled is definitive: no mark, nothing finished', async () => {
  const store = standInStore();
  const out = await settle(client({ a: proStatus('expired') }), store, ['a'], true);
  expect(out.mark).toBe('none');
  expect(store.finish).not.toHaveBeenCalled();
});

test.each(['offline', 'failed', 'unauthorized', 'not_configured', 'not_found'] as const)(
  'after a purchase, %s keeps it verifying and unfinished',
  async (code) => {
    const store = standInStore();
    const out = await settle(client({ a: code }), store, ['a'], true);
    expect(out.mark).toBe('verifying');
    expect(store.finish).not.toHaveBeenCalled();
  },
);

test('on restore, a purchase the store no longer knows is nothing to restore', async () => {
  const out = await settle(client({ a: 'not_found' }), standInStore(), ['a'], false);
  expect(out.mark).toBe('none');
});

test.each([
  ['in_use', 'conflict'],
  ['account', 'refused'],
] as const)('%s is a refusal (%s), not something to keep trying', async (code, mark) => {
  const store = standInStore();
  const out = await settle(client({ a: code }), store, ['a'], true);
  expect(out.mark).toBe(mark);
  expect(store.finish).not.toHaveBeenCalled();
});

test('an entitled answer is Pro whatever the order, and what is still unconfirmed stays marked', async () => {
  const answers = {
    old: 'in_use' as const,
    live: proStatus('pro_active'),
    odd: 'offline' as const,
  };
  for (const tokens of [
    ['old', 'live', 'odd'],
    ['odd', 'old', 'live'],
  ]) {
    const out = await settle(client(answers), standInStore(), tokens, true);
    expect(out.status?.entitlement.state).toBe('pro_active');
    expect(out.mark).toBe('verifying');
  }
  const settled = await settle(client(answers), standInStore(), ['old', 'live'], true);
  expect(settled.mark).toBe('none');
});

test.each([
  [{ a: proStatus('expired'), b: 'offline' }, 'verifying'],
  [{ a: proStatus('expired'), b: proStatus('free', { pending: true }) }, 'pending'],
  [{ a: proStatus('expired'), b: 'in_use' }, 'conflict'],
  [{ a: 'in_use', b: 'offline' }, 'verifying'],
  [{ a: 'account', b: proStatus('expired') }, 'refused'],
] as const)(
  'an old purchase never clears what is unconfirmed about another (%#)',
  async (answers, mark) => {
    for (const tokens of [
      ['a', 'b'],
      ['b', 'a'],
    ])
      expect((await settle(client(answers), standInStore(), tokens, true)).mark).toBe(mark);
  },
);

test('a paid purchase is finished even while another one is pending', async () => {
  const store = standInStore();
  const both = proStatus('pro_active', { pending: true });
  const out = await settle(client({ a: both }), store, ['a'], true);
  expect(store.finish).toHaveBeenCalledWith('a');
  expect(out.mark).toBe('pending');
});

test('one finish that fails keeps the mark, though another purchase finished', async () => {
  const store = standInStore();
  store.finish.mockResolvedValueOnce().mockRejectedValueOnce(new Error('busy'));
  const answers = { a: proStatus('pro_active'), b: proStatus('pro_active') };
  expect((await settle(client(answers), store, ['a', 'b'], true)).mark).toBe('verifying');
});

test('reconcile asks the store what it holds; nothing held clears the mark', async () => {
  const store = standInStore();
  store.owned.mockResolvedValue([]);
  const out = await reconcile(client({}), store, true);
  expect(out).toMatchObject({ mark: 'none', found: 0 });
});

test('a store that cannot be asked leaves the purchase verifying', async () => {
  const store = standInStore();
  store.owned.mockRejectedValue(new Error('store offline'));
  const out = await reconcile(client({}), store, true);
  expect(out.mark).toBe('verifying');
  expect(out.found).toBeNull();
});
