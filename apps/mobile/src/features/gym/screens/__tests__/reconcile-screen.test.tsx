import { act, fireEvent, screen } from '@testing-library/react-native';
import {
  GYM_ID,
  MEMBER_ID,
  memberState,
  resetScreenState,
  setRole,
  show,
  TEST_USER,
} from './harness';
import { createMemberStore } from '@/data/member-store';
import { emptyMemberData, type LocalCache, type Profile } from '@/data/types';
import { gymCommand, loadGymAccount } from '@/data/gym-api';
import { gymOperations, queueGymCommand, syncGymOutbox } from '@/data/gym-outbox';
import { t } from '@/lib/i18n';
import { ReconcileScreen } from '../ReconcileScreen';

jest.mock('@/data/gym-api', () => ({ gymCommand: jest.fn(), loadGymAccount: jest.fn() }));

const profile: Profile = {
  id: TEST_USER,
  displayName: 'Staff',
  timezone: 'Asia/Kolkata',
  locale: 'en',
  weightUnit: 'kg',
  lengthUnit: 'cm',
  weeklyGoal: 3,
};
// The server says which 409 this is with a stable hint (G17.api); the app never reads the message for it.
const duplicate = () =>
  Object.assign(new Error('Possible duplicate payment reference; review required'), {
    code: 'PT409',
    hint: 'duplicate_reference',
  });
const coded = (code: string, message: string) => Object.assign(new Error(message), { code });

function newStore() {
  let saved: Awaited<ReturnType<LocalCache['read']>> = null;
  const cache: LocalCache = {
    read: async () => saved,
    write: async (data, operations, drafts) => {
      saved = structuredClone({ data, operations, drafts });
    },
    park: async () => 0,
    restoreParked: async () => 0,
    clear: async () => {},
    close: async () => {},
  };
  let n = 0;
  return createMemberStore(
    profile,
    cache,
    { load: async () => emptyMemberData(), send: async () => ({}), assertOwner: async () => {} },
    () => `00000000-0000-4000-8000-0000000004${String((n += 1)).padStart(2, '0')}`,
  );
}

const OP = '00000000-0000-4000-8000-0000000005aa';
const PAY = '00000000-0000-4000-8000-0000000005bb';
const PAYLOAD = {
  memberId: MEMBER_ID,
  expectedRevision: 4,
  paymentId: PAY,
  amountPaise: 150000,
  method: 'upi',
  reference: 'UTR-1',
};

/** Queues a payment and lets the server answer with `outcome` so the operation lands in conflict or rejected. */
async function operationThatFailed(outcome: Error) {
  memberState.store = newStore();
  const store = memberState.store as ReturnType<typeof newStore>;
  jest.mocked(gymCommand).mockRejectedValueOnce(outcome);
  await queueGymCommand(store, GYM_ID, 'payment.record', PAYLOAD, OP);
  // The send starts on its own after the queue write and now checks the account first; wait for that pass to end.
  await syncGymOutbox(store);
  return store;
}

beforeEach(() => {
  resetScreenState();
  jest.mocked(gymCommand).mockReset();
  jest
    .mocked(loadGymAccount)
    .mockResolvedValue({ member: { id: MEMBER_ID, revision: 9 } } as never);
});

describe('O-10 reconcile', () => {
  test('nothing waiting is an empty state', async () => {
    memberState.store = newStore();
    await show(<ReconcileScreen />);
    expect(screen.getByText(t('ownReconcileEmpty'))).toBeOnTheScreen();
  });

  test('a stale-balance conflict is sent again against the freshly read revision, with the same operation ID', async () => {
    const store = await operationThatFailed(coded('PT409', 'stale'));
    await show(<ReconcileScreen />);
    expect(screen.getByText(t('ownReconcileStale'))).toBeOnTheScreen();
    jest.mocked(gymCommand).mockResolvedValueOnce({ receipt: 'R-1' });
    await act(async () => {
      fireEvent.press(screen.getByText(t('ownReconcileSendAgain')));
    });
    const [, , payload, id] = jest.mocked(gymCommand).mock.calls.at(-1)!;
    expect(id).toBe(OP);
    expect(payload).toMatchObject({ expectedRevision: 9, paymentId: PAY });
    expect(payload).not.toHaveProperty('reviewDuplicateReference');
    expect(gymOperations(store).find((o) => o.id === OP)?.status).toBe('confirmed');
  });

  test.each(['owner', 'manager'] as const)(
    '%s reviews a duplicate reference with a real boolean',
    async (role) => {
      setRole(role);
      await operationThatFailed(duplicate());
      await show(<ReconcileScreen />);
      expect(screen.getByText(t('ownReconcileDuplicate'))).toBeOnTheScreen();
      jest.mocked(gymCommand).mockResolvedValueOnce({ receipt: 'R-1' });
      await act(async () => {
        fireEvent.press(screen.getByText(t('ownReconcileReviewDuplicate')));
      });
      expect(jest.mocked(gymCommand).mock.calls.at(-1)![2]).toMatchObject({
        reviewDuplicateReference: true,
      });
    },
  );

  test('front desk is told to ask, and has no review control and never sends the flag', async () => {
    setRole('front_desk');
    await operationThatFailed(duplicate());
    await show(<ReconcileScreen />);
    expect(screen.getByText(t('ownReconcileAskManager'))).toBeOnTheScreen();
    expect(screen.queryByText(t('ownReconcileReviewDuplicate'))).toBeNull();
    expect(screen.queryByText(t('ownReconcileSendAgain'))).toBeNull();
    expect(jest.mocked(gymCommand)).toHaveBeenCalledTimes(1);
  });

  test('a refused payment stays listed as denied, with no resend control', async () => {
    await operationThatFailed(coded('42501', 'permission denied for gym_payments'));
    await show(<ReconcileScreen />);
    expect(screen.getByText(t('ownReconcileDenied'))).toBeOnTheScreen();
    expect(screen.queryByText(t('ownReconcileSendAgain'))).toBeNull();
    expect(screen.queryByText(/gym_payments/)).toBeNull();
  });

  test('a resend that fails shows words, not the server text', async () => {
    await operationThatFailed(coded('PT409', 'stale'));
    await show(<ReconcileScreen />);
    jest.mocked(gymCommand).mockRejectedValueOnce(new Error('Network request failed'));
    await act(async () => {
      fireEvent.press(screen.getByText(t('ownReconcileSendAgain')));
    });
    expect(screen.queryByText(/Network request failed/)).toBeNull();
  });

  test.each([
    ['a refused payment', coded('42501', 'permission denied')],
    ['a duplicate front desk cannot review', duplicate()],
  ])('%s can be removed from the phone, after asking once', async (_name, outcome) => {
    setRole('front_desk');
    const store = await operationThatFailed(outcome);
    await show(<ReconcileScreen />);
    await act(async () => {
      fireEvent.press(screen.getByText(t('ownReconcileDiscard')));
    });
    expect(gymOperations(store)).toHaveLength(1);
    expect(screen.getByText(t('ownReconcileDiscardConfirm'))).toBeOnTheScreen();
    await act(async () => {
      fireEvent.press(screen.getByText(t('ownReconcileDiscardYes')));
    });
    expect(gymOperations(store)).toEqual([]);
    expect(JSON.stringify(store.getSnapshot().drafts)).not.toContain('UTR-1');
  });

  test('a payment still waiting to reach the server cannot be removed', async () => {
    memberState.store = newStore();
    const store = memberState.store as ReturnType<typeof newStore>;
    jest.mocked(gymCommand).mockRejectedValueOnce(new Error('Network request failed'));
    await queueGymCommand(store, GYM_ID, 'payment.record', PAYLOAD, OP);
    await show(<ReconcileScreen />);
    expect(screen.getByText(t('ownReconcileProvisional'))).toBeOnTheScreen();
    expect(screen.queryByText(t('ownReconcileDiscard'))).toBeNull();
  });

  test('an owner demoted to front desk after queueing resends without the review key', async () => {
    setRole('front_desk');
    memberState.store = newStore();
    const store = memberState.store as ReturnType<typeof newStore>;
    jest.mocked(gymCommand).mockRejectedValueOnce(coded('PT409', 'stale'));
    await queueGymCommand(
      store,
      GYM_ID,
      'payment.record',
      { ...PAYLOAD, reviewDuplicateReference: false },
      OP,
    );
    await syncGymOutbox(store);
    await show(<ReconcileScreen />);
    jest.mocked(gymCommand).mockResolvedValueOnce({ receipt: 'R-1' });
    await act(async () => {
      fireEvent.press(screen.getByText(t('ownReconcileSendAgain')));
    });
    expect(jest.mocked(gymCommand).mock.calls.at(-1)![2]).not.toHaveProperty(
      'reviewDuplicateReference',
    );
  });
});
