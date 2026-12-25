import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import {
  GYM_ID,
  MEMBER_ID,
  memberState,
  mockPush,
  mockReplace,
  mockRouteParams,
  resetScreenState,
  setRole,
  show,
  TEST_USER,
} from './harness';
import { createMemberStore } from '@/data/member-store';
import { emptyMemberData, type LocalCache, type Profile } from '@/data/types';
import { gymCommand, loadGymAccount } from '@/data/gym-api';
import { gymOperations, syncGymOutbox } from '@/data/gym-outbox';
import { loadRegister } from '@/data/gym-register-api';
import { t, tf } from '@/lib/i18n';
import { refreshRoster } from '../../roster/roster-store';
import { PaymentScreen } from '../PaymentScreen';

jest.mock('@/data/gym-register-api', () => ({ loadRegister: jest.fn() }));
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
const HOUR = 3_600_000;
// The shape postgrest-js gives a failed fetch: an empty code and the cause's name in front of the message.
const offline = () => Object.assign(new Error('TypeError: Network request failed'), { code: '' });
const coded = (code: string, message: string) => Object.assign(new Error(message), { code });

const ACCOUNT = {
  member: {
    id: MEMBER_ID,
    gym_id: GYM_ID,
    name: 'Asha Rao',
    number: 12,
    revision: 4,
    archived: false,
  },
  memberships: [],
  freezes: [],
  charges: [{ id: 'c1', amount_paise: 150000, due_on: '2026-12-01' }],
  adjustments: [],
  payments: [],
  receipts: [],
  principal: [],
  allocations: [],
  visits: [],
};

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
    () => `00000000-0000-4000-8000-0000000002${String((n += 1)).padStart(2, '0')}`,
  );
}

const rosterRow = {
  id: MEMBER_ID,
  number: 12,
  name: 'Asha Rao',
  ageStatus: 'adult' as const,
  archived: false,
  linkState: 'unlinked' as const,
  revision: 4,
  status: 'active' as const,
  validThrough: null,
  dueAmountPaise: 150000,
  overdueAmountPaise: 0,
  creditAmountPaise: 0,
  pendingRequest: false,
  phone: '+919876500001',
  email: null,
  joinedOn: '2026-01-01',
  tags: [],
  externalId: null,
};

async function seedRoster(ageMs: number) {
  await refreshRoster({
    store: memberState.store as ReturnType<typeof newStore>,
    userId: TEST_USER,
    gymId: GYM_ID,
    role: 'front_desk',
    now: () => Date.now() - ageMs,
    load: async () => ({ rows: [rosterRow], limit: 100, nextCursor: null, today: '2026-12-06' }),
  });
}

async function enterAndConfirm(amount = '1500') {
  fireEvent.changeText(screen.getByLabelText(t('amount')), amount);
  fireEvent.changeText(screen.getByLabelText(t('reference')), 'UTR-77');
  const buttons = screen.getAllByText(t('recordPayment'));
  fireEvent.press(buttons[buttons.length - 1]!);
  fireEvent.press(screen.getByText(t('confirmPayment')));
  await act(async () => {});
}
const queued = () => gymOperations(memberState.store as ReturnType<typeof newStore>);

beforeEach(() => {
  resetScreenState();
  memberState.store = newStore();
  mockRouteParams.memberId = MEMBER_ID;
  jest.mocked(loadGymAccount).mockResolvedValue(ACCOUNT as never);
  jest.mocked(gymCommand).mockResolvedValue({ id: 'p', receipt: 'IW/2026/000001' });
});

describe('payment entry online', () => {
  test('G18.app: the reference is labelled as visible to the member, and the note as staff only', async () => {
    await show(<PaymentScreen />);
    expect(screen.getByText(t('paymentReferenceMemberVisible'))).toBeOnTheScreen();
    expect(screen.getByText(t('paymentNoteStaffOnly'))).toBeOnTheScreen();
  });

  test('owner confirms a payment: the server receipt number replaces the acknowledgement', async () => {
    await show(<PaymentScreen />);
    await enterAndConfirm();
    expect(await screen.findByText('IW/2026/000001')).toBeOnTheScreen();
    const [, kind, payload] = jest.mocked(gymCommand).mock.calls[0]!;
    expect(kind).toBe('payment.record');
    expect(payload).toMatchObject({
      memberId: MEMBER_ID,
      expectedRevision: 4,
      amountPaise: 150000,
      method: 'cash',
      reference: 'UTR-77',
      reviewDuplicateReference: false,
    });
  });

  test.each(['owner', 'manager'] as const)(
    '%s sends the duplicate-review flag as a real boolean',
    async (role) => {
      setRole(role);
      await show(<PaymentScreen />);
      await enterAndConfirm();
      await waitFor(() => expect(gymCommand).toHaveBeenCalled());
      expect(jest.mocked(gymCommand).mock.calls[0]![2]).toHaveProperty(
        'reviewDuplicateReference',
        false,
      );
    },
  );

  test('front desk never sends the duplicate-review key in any form (AC21)', async () => {
    setRole('front_desk');
    await show(<PaymentScreen />);
    await enterAndConfirm();
    await waitFor(() => expect(gymCommand).toHaveBeenCalled());
    expect(Object.keys(jest.mocked(gymCommand).mock.calls[0]![2])).not.toContain(
      'reviewDuplicateReference',
    );
  });

  test('a possible duplicate reference is Needs attention, not a lost payment, and points to reconciliation', async () => {
    jest.mocked(gymCommand).mockRejectedValue(
      Object.assign(coded('40001', 'Possible duplicate payment reference; review required'), {
        hint: 'duplicate_reference',
      }),
    );
    await show(<PaymentScreen />);
    await enterAndConfirm();
    expect(await screen.findByText(t('ownReconcileTitle'))).toBeOnTheScreen();
    expect(queued()[0]).toMatchObject({ status: 'conflict' });
    expect(screen.queryByText(/duplicate payment reference/)).toBeNull();
  });

  test('the full amount owed is one tap, and what will be saved is read back before it is', async () => {
    await show(<PaymentScreen />);
    fireEvent.press(screen.getByText(tf('deskPayAll', { amount: '₹1,500' })));
    expect(screen.getByLabelText(t('amount')).props.value).toBe('1500');
    fireEvent.press(screen.getByText(t('upi')));
    fireEvent.press(screen.getAllByText(t('recordPayment')).at(-1)!);
    expect(screen.getByText(t('deskCheckPayment'))).toBeOnTheScreen();
    expect(screen.getByText('₹1,500')).toBeOnTheScreen();
    expect(screen.getByText(t('upi'))).toBeOnTheScreen();
    expect(screen.getByText(t('deskOwesNothing'))).toBeOnTheScreen();
    expect(gymCommand).not.toHaveBeenCalled();
    fireEvent.press(screen.getByText(t('deskChangePayment')));
    expect(screen.getByLabelText(t('amount')).props.value).toBe('1500');
  });

  test('once it is recorded, the receipt is one tap away', async () => {
    await show(<PaymentScreen />);
    await enterAndConfirm();
    fireEvent.press(await screen.findByText(t('deskOpenReceipt')));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/gym/[gymId]/receipt',
      params: { gymId: GYM_ID, memberId: MEMBER_ID, receiptNumber: 'IW/2026/000001' },
    });
  });

  test('opened with no member, it asks who paid first', async () => {
    delete mockRouteParams.memberId;
    jest.mocked(loadRegister).mockResolvedValue({
      rows: [rosterRow],
      limit: 30,
      nextCursor: null,
      today: '2026-12-06',
    });
    await show(<PaymentScreen />);
    expect(screen.queryByLabelText(t('amount'))).toBeNull();
    fireEvent.press(screen.getByText('Asha Rao · #12'));
    expect(mockReplace).toHaveBeenCalledWith({
      pathname: '/gym/[gymId]/payment',
      params: { gymId: GYM_ID, memberId: MEMBER_ID },
    });
  });

  test('works in English and Hindi, in both themes', async () => {
    for (const locale of ['en', 'hi'] as const) {
      for (const scheme of ['dark', 'light'] as const) {
        const view = await show(<PaymentScreen />, { locale, scheme });
        expect(screen.getByLabelText(t('amount', locale))).toBeOnTheScreen();
        view.unmount();
      }
    }
  });
});

describe('payment entry offline (AC37)', () => {
  beforeEach(() => {
    jest.mocked(loadGymAccount).mockRejectedValue(offline());
    jest.mocked(gymCommand).mockRejectedValue(offline());
    setRole('front_desk');
  });

  test('from a fresh roster: a provisional acknowledgement only, never a receipt', async () => {
    await seedRoster(2 * HOUR);
    await show(<PaymentScreen />);
    expect(await screen.findByText('Asha Rao · #12')).toBeOnTheScreen();
    await enterAndConfirm();
    expect(await screen.findByText(t('ownOfflinePaymentTitle'))).toBeOnTheScreen();
    expect(screen.queryByText(t('paymentConfirmed'))).toBeNull();
    expect(screen.queryByText(/\/2026\//)).toBeNull();
    expect(queued()).toHaveLength(1);
    expect(queued()[0]).toMatchObject({ status: 'pending', result: null, kind: 'payment.record' });
    expect(queued()[0]!.payload).toMatchObject({
      memberId: MEMBER_ID,
      expectedRevision: 4,
      amountPaise: 150000,
    });
  });

  test('before it is saved the screen says what confirming will do, not that it is already saved; receivedAt is the moment of confirming', async () => {
    await seedRoster(2 * HOUR);
    await show(<PaymentScreen />);
    expect(await screen.findByText(t('ownOfflinePaymentPre'))).toBeOnTheScreen();
    expect(screen.queryByText(t('ownOfflinePaymentTitle'))).toBeNull();
    const before = Date.now();
    await enterAndConfirm();
    const receivedAt = Date.parse(String(queued()[0]!.payload.receivedAt));
    expect(receivedAt).toBeGreaterThanOrEqual(before);
    expect(receivedAt).toBeLessThanOrEqual(Date.now());
  });

  test('then reconnecting issues exactly one receipt, with the same operation and payment ID', async () => {
    await seedRoster(2 * HOUR);
    await show(<PaymentScreen />);
    await screen.findByText('Asha Rao · #12');
    await enterAndConfirm();
    await screen.findByText(t('ownOfflinePaymentTitle'));
    const [operation] = queued();
    jest.mocked(gymCommand).mockResolvedValue({ id: 'p', receipt: 'IW/2026/000009' });
    await act(async () => {
      fireEvent.press(screen.getByText(t('syncNow')));
    });
    expect(await screen.findByText('IW/2026/000009')).toBeOnTheScreen();
    // A second sync (a foreground, a retry) finds nothing to send.
    await act(async () => {
      await syncGymOutbox(memberState.store as ReturnType<typeof newStore>);
    });
    const calls = jest.mocked(gymCommand).mock.calls.filter((c) => c[0] === GYM_ID);
    expect(calls).toHaveLength(2);
    expect(calls.every((c) => c[3] === operation!.id)).toBe(true);
    expect(
      calls.every(
        (c) => (c[2] as { paymentId: string }).paymentId === operation!.payload.paymentId,
      ),
    ).toBe(true);
    expect(queued()).toHaveLength(1);
  });

  test('from a roster older than 24 hours it stops: no form, nothing queued', async () => {
    await seedRoster(25 * HOUR);
    await show(<PaymentScreen />);
    expect(await screen.findByText(t('ownRosterStopped'))).toBeOnTheScreen();
    expect(screen.queryByLabelText(t('amount'))).toBeNull();
    expect(queued()).toEqual([]);
  });

  test('with no roster downloaded it shows a recoverable error, not a form', async () => {
    await show(<PaymentScreen />);
    expect(await screen.findByText(t('errorTitle'))).toBeOnTheScreen();
    expect(screen.queryByLabelText(t('amount'))).toBeNull();
  });

  test('a roster for another member is not used for this one', async () => {
    await seedRoster(HOUR);
    mockRouteParams.memberId = '55555555-5555-4555-8555-555555555555';
    await show(<PaymentScreen />);
    expect(await screen.findByText(t('errorTitle'))).toBeOnTheScreen();
  });
});

describe('a revoked queued payment is Needs attention and the money stays on record (AC21)', () => {
  test('the server refuses the role: the operation is kept as rejected', async () => {
    jest.mocked(gymCommand).mockRejectedValue(coded('42501', 'A staff role is required'));
    await show(<PaymentScreen />);
    await enterAndConfirm();
    expect(await screen.findByText(t('ownReconcileTitle'))).toBeOnTheScreen();
    expect(queued()[0]).toMatchObject({ status: 'rejected', result: null });
    expect(queued()[0]!.payload).toMatchObject({ amountPaise: 150000 });
  });
});
