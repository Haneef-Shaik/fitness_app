import { act, fireEvent, screen } from '@testing-library/react-native';
import {
  GYM_ID,
  MEMBER_ID,
  mockPush,
  mockReplace,
  mockRouteParams,
  resetScreenState,
  setRole,
  show,
  mockRefreshGym,
} from './harness';
import { gymCommand, loadGymAccount } from '@/data/gym-api';
import * as api from '@/data/gym-register-api';
import { formatDate, formatMoney, t, tf } from '@/lib/i18n';
import { CorrectionScreen } from '../CorrectionScreen';
import { CoverageScreen } from '../CoverageScreen';
import { DuesScreen } from '../DuesScreen';
import { RegisterListScreen } from '../RegisterListScreen';
import { GymMembershipScreen, RenewScreen, RequestScreen } from '../MembershipFormScreen';
import { ReportsScreen } from '../ReportsScreen';
import { RequestsScreen } from '../RequestsScreen';
import { StaffScreen } from '../StaffScreen';

jest.mock('@/data/gym-api', () => ({ gymCommand: jest.fn(), loadGymAccount: jest.fn() }));
jest.mock('@/data/gym-register-api', () => ({
  loadRegister: jest.fn(),
  staffList: jest.fn(),
  adminCommand: jest.fn(),
  listExports: jest.fn(),
  getExport: jest.fn(),
  exportFile: jest.fn(),
  lifecycleCommand: jest.fn(),
  offboardPreview: jest.fn(),
  previewRequest: jest.fn(),
}));
jest.mock('../../dashboard', () => ({
  useDashboard: () => ({
    data: {
      date: '2026-12-06',
      visitsToday: 7,
      activeMembers: 41,
      money: { totalDue: 250000, collections: 1250000, recentPayments: [] },
    },
    failure: null,
    reload: jest.fn(),
  }),
}));

const coded = (code: string, message: string) => Object.assign(new Error(message), { code });

const row = (n: number, extra: Record<string, unknown> = {}) => ({
  id: `00000000-0000-4000-8000-0000000003${String(n).padStart(2, '0')}`,
  number: n,
  name: `Member ${n}`,
  phone: null,
  email: null,
  ageStatus: 'adult',
  joinedOn: '2026-01-01',
  tags: [],
  archived: false,
  linkState: 'unlinked',
  externalId: null,
  revision: 1,
  status: 'active',
  validThrough: '2026-12-31',
  dueAmountPaise: 0,
  overdueAmountPaise: 0,
  creditAmountPaise: 0,
  pendingRequest: false,
  ...extra,
});
const page = (rows: unknown[], nextCursor: number | null = null) => ({
  rows,
  limit: 50,
  nextCursor,
  today: '2026-12-06',
});

const ACCOUNT = {
  member: {
    id: MEMBER_ID,
    gym_id: GYM_ID,
    name: 'Asha Rao',
    number: 12,
    revision: 4,
    archived: false,
  },
  memberships: [{ id: 'ms-1', starts_on: '2026-11-06', ends_on: '2026-12-06', cancelled_on: null }],
  freezes: [],
  charges: [{ id: 'c1', amount_paise: 100000, due_on: '2026-11-06' }],
  adjustments: [],
  payments: [{ id: 'p1', amount_paise: 150000 }],
  receipts: [],
  principal: [],
  allocations: [{ payment_id: 'p1', charge_id: 'c1', delta_paise: 100000 }],
  visits: [],
  requests: [
    {
      id: 'r1',
      type: 'membership.renew',
      status: 'pending',
      revision: 1,
      reason: 'Asked at the desk',
    },
  ],
};

beforeEach(() => {
  resetScreenState();
  mockRouteParams.memberId = MEMBER_ID;
  jest.mocked(api.loadRegister).mockResolvedValue(page([]) as never);
  jest.mocked(loadGymAccount).mockResolvedValue(ACCOUNT as never);
  jest.mocked(gymCommand).mockResolvedValue({});
});

describe('O-03 register list', () => {
  test('lists members, searches through the register read and shows dues only to roles that may see money', async () => {
    jest
      .mocked(api.loadRegister)
      .mockResolvedValue(page([row(1, { dueAmountPaise: 50000, pendingRequest: true })]) as never);
    await show(<RegisterListScreen />);
    expect(screen.getByText('Member 1')).toBeOnTheScreen();
    // The membership, what is owed and what is waiting, in one line.
    const line = screen.getByText(new RegExp(tf('deskOwes', { amount: '₹500' })));
    expect(line).toBeOnTheScreen();
    expect(screen.getByText(new RegExp(t('ownMembersPending')))).toBeOnTheScreen();
  });

  test('front desk sees no dues amounts and no Overdue filter, but may import and add', async () => {
    setRole('front_desk');
    jest
      .mocked(api.loadRegister)
      .mockResolvedValue(page([row(1, { dueAmountPaise: 50000 })]) as never);
    await show(<RegisterListScreen />);
    expect(screen.queryByText(/₹/)).toBeNull();
    expect(screen.queryByText(t('ownMembersFilterDue'))).toBeNull();
    expect(screen.getByText(t('addMember'))).toBeOnTheScreen();
    // A list that has members starts with the search; import waits in More.
    expect(screen.queryByText(t('deskImportInstead'))).toBeNull();
  });

  test('an empty gym is offered both ways in: add one, or bring a spreadsheet', async () => {
    setRole('front_desk');
    await show(<RegisterListScreen />);
    fireEvent.press(screen.getByText(t('deskImportInstead')));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/gym/[gymId]/import',
      params: { gymId: GYM_ID },
    });
    expect(screen.getAllByText(t('addMember')).length).toBeGreaterThan(0);
  });

  test('a search with no match is the filtered-empty state, an empty register the empty state', async () => {
    await show(<RegisterListScreen />);
    expect(screen.getByText(t('noMembers'))).toBeOnTheScreen();
    fireEvent.press(screen.getByText(t('archivedRegister')));
    await act(async () => {});
    expect(await screen.findByText(t('ownMembersEmptyFiltered'))).toBeOnTheScreen();
    expect(jest.mocked(api.loadRegister).mock.calls.at(-1)![1]).toMatchObject({
      archived: 'archived',
    });
  });

  test('pages by cursor: Show more asks for the next page and appends', async () => {
    jest
      .mocked(api.loadRegister)
      .mockResolvedValueOnce(page([row(1)], 1) as never)
      .mockResolvedValueOnce(page([row(2)]) as never);
    await show(<RegisterListScreen />);
    await act(async () => {
      fireEvent.press(screen.getByText(t('ownLoadMore')));
    });
    expect(screen.getByText('Member 1')).toBeOnTheScreen();
    expect(screen.getByText('Member 2')).toBeOnTheScreen();
    expect(jest.mocked(api.loadRegister).mock.calls[1]![1]).toMatchObject({ after: 1 });
  });

  test('a failure for one filter is not shown again after another filter loaded and the first is chosen again', async () => {
    jest
      .mocked(api.loadRegister)
      .mockRejectedValueOnce(new Error('first read failed'))
      .mockResolvedValue(page([row(1)]) as never);
    await show(<RegisterListScreen />);
    expect(screen.getByText(t('errorTitle'))).toBeOnTheScreen();
    await act(async () => {
      fireEvent.press(screen.getByText(t('ownMembersFilterDue')));
    });
    expect(await screen.findByText('Member 1')).toBeOnTheScreen();
    await act(async () => {
      fireEvent.press(screen.getByText(t('ownMembersFilterAll')));
    });
    expect(await screen.findByText('Member 1')).toBeOnTheScreen();
    expect(screen.queryByText(t('errorTitle'))).toBeNull();
  });

  test('a failed read is a recoverable error with no raw message', async () => {
    jest
      .mocked(api.loadRegister)
      .mockRejectedValueOnce(new Error('relation "gym_members" does not exist'));
    await show(<RegisterListScreen />);
    expect(screen.getByText(t('errorTitle'))).toBeOnTheScreen();
    expect(screen.queryByText(/relation/)).toBeNull();
  });
});

describe('O-11 dues', () => {
  test('a member whose whole debt is late reads Overdue, with the amount said once', async () => {
    jest
      .mocked(api.loadRegister)
      .mockResolvedValue(
        page([row(3, { dueAmountPaise: 90000, overdueAmountPaise: 90000 })]) as never,
      );
    await show(<DuesScreen />);
    expect(
      screen.getByRole('button', { name: /^Member 3 · #3, Overdue, ₹900$/ }),
    ).toBeOnTheScreen();
  });

  test('lists everyone who owes, so it adds up to the total that opened it, and the overdue ones alone on request', async () => {
    jest
      .mocked(api.loadRegister)
      .mockResolvedValue(
        page([row(3, { dueAmountPaise: 90000, overdueAmountPaise: 40000 })]) as never,
      );
    await show(<DuesScreen />);
    expect(jest.mocked(api.loadRegister).mock.calls[0]![1]).toMatchObject({
      due: 'any',
      archived: 'active',
    });
    expect(screen.getByText('₹900')).toBeOnTheScreen();
    expect(screen.getByText(tf('ownDuePart', { overdue: '₹400' }))).toBeOnTheScreen();
    fireEvent.press(screen.getByText('Member 3 · #3'));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/gym/[gymId]/member',
      params: { gymId: GYM_ID, memberId: expect.any(String) },
    });
  });

  test('nobody owing, and nobody overdue, are each an empty state in their own words', async () => {
    await show(<DuesScreen />);
    expect(screen.getByText(t('deskDuesNone'))).toBeOnTheScreen();
    await act(async () => {
      fireEvent.press(screen.getByText(t('ownMembersFilterDue')));
    });
    expect(jest.mocked(api.loadRegister).mock.calls.at(-1)![1]).toMatchObject({ due: 'overdue' });
    expect(screen.getByText(t('ownDuesEmpty'))).toBeOnTheScreen();
  });
});

describe('O-15 staff', () => {
  const roster = {
    staff: [
      {
        userId: 'u-owner',
        displayName: 'Owner One',
        role: 'owner',
        status: 'active',
        revision: 1,
        since: '2026-01-01T00:00:00Z',
      },
      {
        userId: 'u-desk',
        displayName: 'Desk Two',
        role: 'front_desk',
        status: 'active',
        revision: 3,
        since: '2026-02-01T00:00:00Z',
      },
    ],
    invites: [],
  };
  beforeEach(() => {
    jest.mocked(api.staffList).mockResolvedValue(roster as never);
    jest.mocked(api.adminCommand).mockResolvedValue({});
  });

  test('the date beside a role says what it is', async () => {
    await show(<StaffScreen />);
    expect(
      screen.getByText(
        `${t('roleOwner')} · ${tf('ownStaffSince', { date: formatDate('2026-01-01') })}`,
      ),
    ).toBeOnTheScreen();
  });

  test('the owner has no controls on the owner row; others can change role or lose access', async () => {
    await show(<StaffScreen />);
    expect(screen.getByText(t('ownStaffOwnerNote'))).toBeOnTheScreen();
    expect(screen.getAllByText(t('ownStaffRevoke'))).toHaveLength(1);
  });

  test('a role change names the revision the owner saw', async () => {
    await show(<StaffScreen />);
    await act(async () => {
      fireEvent.press(screen.getAllByText(t('roleManager'))[0]!);
    });
    expect(api.adminCommand).toHaveBeenCalledWith(
      GYM_ID,
      'staff.change_role',
      { userId: 'u-desk', role: 'manager', expectedRevision: 3 },
      expect.any(String),
    );
  });

  test('removing access asks first, and then names the revision', async () => {
    await show(<StaffScreen />);
    fireEvent.press(screen.getAllByText(t('ownStaffRevoke'))[0]!);
    expect(api.adminCommand).not.toHaveBeenCalledWith(
      GYM_ID,
      'staff.revoke',
      expect.anything(),
      expect.anything(),
    );
    await act(async () => {
      fireEvent.press(screen.getAllByText(t('ownStaffRevoke')).at(-1)!);
    });
    expect(api.adminCommand).toHaveBeenCalledWith(
      GYM_ID,
      'staff.revoke',
      { userId: 'u-desk', expectedRevision: 3 },
      expect.any(String),
    );
  });

  test('an invite sends the email and the chosen role', async () => {
    await show(<StaffScreen />);
    fireEvent.changeText(screen.getByLabelText(t('ownStaffInviteEmail')), 'new@example.invalid');
    await act(async () => {
      fireEvent.press(screen.getByText(t('ownStaffInvite')));
    });
    expect(api.adminCommand).toHaveBeenCalledWith(
      GYM_ID,
      'staff.invite',
      expect.objectContaining({ email: 'new@example.invalid', role: 'front_desk' }),
      expect.any(String),
    );
  });

  test('a refused change shows words, never the server text', async () => {
    jest
      .mocked(api.adminCommand)
      .mockRejectedValue(
        Object.assign(new Error('Owner role required for gym_roles'), { code: '42501' }),
      );
    await show(<StaffScreen />);
    await act(async () => {
      fireEvent.press(screen.getAllByText(t('roleManager'))[0]!);
    });
    expect(screen.getByText(t('ownErrDenied'))).toBeOnTheScreen();
    expect(screen.queryByText(/gym_roles/)).toBeNull();
  });
});

describe('O-08 renewal and the front-desk request (AC43)', () => {
  // The fixture membership ends on 2026-12-06 and a renewal starts that day, so the date the screen
  // reads must not follow the real clock. Only Date is faked; timers and microtasks stay real.
  beforeAll(() => {
    jest.useFakeTimers({
      now: new Date('2026-12-06T12:00:00Z'),
      doNotFake: [
        'setTimeout',
        'clearTimeout',
        'setInterval',
        'clearInterval',
        'setImmediate',
        'clearImmediate',
        'nextTick',
        'queueMicrotask',
        'requestAnimationFrame',
        'cancelAnimationFrame',
        'requestIdleCallback',
        'cancelIdleCallback',
        'performance',
        'hrtime',
      ],
    });
  });
  afterAll(() => {
    jest.useRealTimers();
  });

  async function choosePlanAndSend(label: string) {
    await show(label === 'renew' ? <RenewScreen /> : <RequestScreen />);
    await screen.findByText('Asha Rao · #12');
    fireEvent.press(screen.getByText(/^Monthly · ₹1,500 · /));
  }

  test('a plan changed on another phone is read again, so the next try can work', async () => {
    jest.mocked(gymCommand).mockRejectedValueOnce(coded('40001', 'Plan changed; review price'));
    await choosePlanAndSend('renew');
    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name: t('ownMembersRenew') }));
    });
    expect(mockRefreshGym).toHaveBeenCalledTimes(1);
    expect(screen.getByText(t('deskChangedUpdated'))).toBeOnTheScreen();
  });

  test('owner and manager issue a renewal that continues the open membership', async () => {
    await choosePlanAndSend('renew');
    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name: t('ownMembersRenew') }));
    });
    const [, kind, payload] = jest.mocked(gymCommand).mock.calls[0]!;
    expect(kind).toBe('membership.issue');
    expect(payload).toMatchObject({
      memberId: MEMBER_ID,
      expectedRevision: 4,
      planVersion: 1,
      startsOn: '2026-12-06',
      renewalOf: 'ms-1',
    });
  });

  test('front desk prepares a request with a reason, and no membership command is sent', async () => {
    setRole('front_desk');
    await choosePlanAndSend('request');
    expect(screen.getByText(t('ownRequestSend')).props).toBeDefined();
    fireEvent.changeText(screen.getByLabelText(t('ownRequestReason')), 'Asked at the desk');
    await act(async () => {
      fireEvent.press(screen.getByText(t('ownRequestSend')));
    });
    const calls = jest.mocked(gymCommand).mock.calls;
    expect(calls).toHaveLength(1);
    expect(calls[0]![1]).toBe('request.prepare');
    expect(calls[0]![2]).toMatchObject({
      type: 'membership.renew',
      renewalOf: 'ms-1',
      reason: 'Asked at the desk',
    });
    expect(calls.some((c) => c[1] === 'membership.issue' || c[1] === 'request.approve')).toBe(
      false,
    );
    expect(await screen.findByText(t('ownRequestSent'))).toBeOnTheScreen();
    expect(screen.getByText(t('ownRequestPay'))).toBeOnTheScreen();
  });

  test('a renewal refused as changed reads the member again and sends the new revision', async () => {
    jest.mocked(gymCommand).mockRejectedValueOnce(coded('PT409', 'stale'));
    await choosePlanAndSend('renew');
    jest
      .mocked(loadGymAccount)
      .mockResolvedValue({ ...ACCOUNT, member: { ...ACCOUNT.member, revision: 6 } } as never);
    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name: t('ownMembersRenew') }));
    });
    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name: t('ownMembersRenew') }));
    });
    const calls = jest.mocked(gymCommand).mock.calls;
    expect(calls.map((c) => (c[2] as { expectedRevision: number }).expectedRevision)).toEqual([
      4, 6,
    ]);
    expect(calls[0]![3]).toBe(calls[1]![3]);
  });

  test.each([
    ['renew', 'ownMembersRenew'],
    ['request', 'ownRequestSend'],
  ] as const)(
    'when an earlier try of a %s was saved, the form steps aside: another tap would be a second one',
    async (mode, label) => {
      await choosePlanAndSend(mode);
      if (mode === 'request')
        fireEvent.changeText(screen.getByLabelText(t('ownRequestReason')), 'Asked at the desk');
      jest.mocked(gymCommand).mockRejectedValueOnce(coded('22023', 'Command ID reused'));
      await act(async () => {
        fireEvent.press(screen.getByRole('button', { name: t(label) }));
      });
      expect(screen.getByText(t('deskSavedBefore'))).toBeOnTheScreen();
      expect(screen.queryByRole('button', { name: t(label) })).toBeNull();
      fireEvent.press(screen.getByText(t('deskSavedSeeMember')));
      expect(mockReplace).toHaveBeenCalledWith(
        expect.objectContaining({ pathname: '/gym/[gymId]/member' }),
      );
    },
  );

  test('a start inside a membership they hold is named, and cannot be sent', async () => {
    const held = { ...ACCOUNT.memberships[0], starts_on: '2026-12-01', ends_on: '2027-01-01' };
    jest
      .mocked(loadGymAccount)
      .mockResolvedValue({ ...ACCOUNT, memberships: [{ ...held, cancelled_on: null }] } as never);
    await show(<GymMembershipScreen />);
    fireEvent.press(await screen.findByText(/^Monthly · ₹1,500 · /));
    // The day offered is the first free one.
    expect(screen.queryByText(/already have a membership/)).toBeNull();
    fireEvent.press(screen.getByLabelText(new RegExp(t('startsOn'))));
    fireEvent.press(screen.getByLabelText(t('datePreviousMonth')));
    fireEvent.press(screen.getByLabelText('20 December 2026'));
    expect(
      screen.getByText(tf('deskDatesTaken', { start: '1 Dec 2026', end: '31 Dec 2026' })),
    ).toBeOnTheScreen();
    fireEvent.press(screen.getByRole('button', { name: t('issueMembership') }));
    expect(gymCommand).not.toHaveBeenCalled();
  });

  test('a request needs a reason before it can be sent', async () => {
    setRole('front_desk');
    await choosePlanAndSend('request');
    fireEvent.press(screen.getByText(t('ownRequestSend')));
    expect(gymCommand).not.toHaveBeenCalled();
  });
});

describe('request approval', () => {
  const preview = {
    requestId: 'r1',
    type: 'membership.renew',
    status: 'pending',
    requestRevision: 2,
    reason: 'x',
    member: { id: MEMBER_ID, name: 'Asha Rao', number: 12, revision: 4 },
    conflicts: [],
    receivedCreditPaise: 150000,
    previewHash: 'hash-9',
    plan: {
      id: 'p',
      version: 1,
      code: 'MON',
      name: 'Monthly',
      feePaise: 160000,
      durationValue: 1,
      durationUnit: 'months',
    },
    feeChanged: true,
    validThrough: '2027-01-05',
  };

  test('the approver sees the current price and the money already received, and approves that exact preview', async () => {
    jest.mocked(api.previewRequest).mockResolvedValue(preview as never);
    await show(<RequestsScreen />);
    await act(async () => {
      fireEvent.press(await screen.findByText(t('ownRequestReview')));
    });
    expect(screen.getByText(tf('ownRequestPrice', { fee: formatMoney(160000) }))).toBeOnTheScreen();
    expect(
      screen.getByText(tf('ownRequestReceived', { amount: formatMoney(150000) })),
    ).toBeOnTheScreen();
    expect(screen.getByText(t('ownRequestPriceChanged'))).toBeOnTheScreen();
    await act(async () => {
      fireEvent.press(screen.getByText(t('ownRequestApprove')));
    });
    expect(gymCommand).toHaveBeenCalledWith(
      GYM_ID,
      'request.approve',
      { requestId: 'r1', expectedRevision: 2, previewHash: 'hash-9' },
      expect.any(String),
    );
  });

  test('once the request is decided the card shows its new status and no longer offers Approve or Decline', async () => {
    jest.mocked(api.previewRequest).mockResolvedValue(preview as never);
    await show(<RequestsScreen />);
    await act(async () => {
      fireEvent.press(await screen.findByText(t('ownRequestReview')));
    });
    jest.mocked(loadGymAccount).mockResolvedValue({
      ...ACCOUNT,
      requests: [{ ...ACCOUNT.requests[0]!, status: 'approved', revision: 3 }],
    } as never);
    await act(async () => {
      fireEvent.press(screen.getByText(t('ownRequestApprove')));
    });
    expect(gymCommand).toHaveBeenCalledTimes(1);
    expect(
      await screen.findByText(tf('ownRequestStatus', { status: t('ownRequestApproved') })),
    ).toBeOnTheScreen();
    expect(screen.queryByText(t('ownRequestApprove'))).toBeNull();
    expect(screen.queryByText(t('ownRequestDecline'))).toBeNull();
  });

  test('a conflict switches approval off, and declining needs a reason', async () => {
    jest
      .mocked(api.previewRequest)
      .mockResolvedValue({ ...preview, conflicts: ['MEMBERSHIP_OVERLAP'] } as never);
    await show(<RequestsScreen />);
    await act(async () => {
      fireEvent.press(await screen.findByText(t('ownRequestReview')));
    });
    expect(screen.getByText(/dates overlap a membership/)).toBeOnTheScreen();
    fireEvent.press(screen.getByText(t('ownRequestApprove')));
    expect(gymCommand).not.toHaveBeenCalled();
    fireEvent.press(screen.getByText(t('ownRequestDecline')));
    fireEvent.press(screen.getByText(t('ownRequestDecline')));
    expect(gymCommand).not.toHaveBeenCalled();
    fireEvent.changeText(screen.getByLabelText(t('ownRequestDeclineReason')), 'Not eligible');
    await act(async () => {
      fireEvent.press(screen.getByText(t('ownRequestDecline')));
    });
    expect(gymCommand).toHaveBeenCalledWith(
      GYM_ID,
      'request.reject',
      { requestId: 'r1', expectedRevision: 2, reason: 'Not eligible' },
      expect.any(String),
    );
  });
});

describe('corrections with a preview', () => {
  test('each kind says what it does, one at a time', async () => {
    await show(<CorrectionScreen />);
    const hints = {
      ownCorrectionReverse: 'ownCorrectionReverseHint',
      ownCorrectionRefund: 'ownCorrectionRefundHint',
      ownCorrectionWaive: 'ownCorrectionWaiveHint',
    } as const;
    await screen.findByText(t('ownCorrectionReverse'));
    for (const [kind, hint] of Object.entries(hints)) {
      fireEvent.press(screen.getByRole('radio', { name: t(kind as keyof typeof hints) }));
      for (const other of Object.values(hints))
        expect(screen.queryAllByText(t(other))).toHaveLength(other === hint ? 1 : 0);
    }
  });

  test('with no fee owed, only waiving says there is nothing to do, and it asks for no amount', async () => {
    await show(<CorrectionScreen />);
    fireEvent.press(await screen.findByText(t('ownCorrectionWaive')));
    expect(screen.getByText('No fee is owed, so there is nothing to waive.')).toBeOnTheScreen();
    expect(screen.queryByLabelText(t('ownCorrectionAmount'))).toBeNull();
    expect(screen.queryByText(t('ownCorrectionConfirm'))).toBeNull();
    fireEvent.press(screen.getByText(t('ownCorrectionReverse')));
    expect(screen.getByText(tf('ownCorrectionPayment', { amount: '₹1,500' }))).toBeOnTheScreen();
    expect(screen.getByLabelText(t('ownCorrectionAmount'))).toBeOnTheScreen();
  });

  test('a payment already corrected in part says how much is left', async () => {
    jest.mocked(loadGymAccount).mockResolvedValue({
      ...ACCOUNT,
      principal: [{ payment_id: 'p1', start_paise: 100000, amount_paise: 50000 }],
    } as never);
    await show(<CorrectionScreen />);
    expect(
      await screen.findByText(tf('ownCorrectionPaymentLeft', { amount: '₹1,500', left: '₹1,000' })),
    ).toBeOnTheScreen();
  });

  test('reversing part of a payment previews the dues and credit, then sends the portion and the reason', async () => {
    await show(<CorrectionScreen />);
    fireEvent.press(await screen.findByText(tf('ownCorrectionPayment', { amount: '₹1,500' })));
    fireEvent.changeText(screen.getByLabelText(t('ownCorrectionAmount')), '200');
    fireEvent.changeText(screen.getByLabelText(t('ownCorrectionReason')), 'Wrong amount typed');
    expect(
      screen.getByText(
        tf('ownCorrectionPreview', {
          before: '₹0',
          after: '₹0',
          creditBefore: '₹500',
          creditAfter: '₹300',
        }),
      ),
    ).toBeOnTheScreen();
    await act(async () => {
      fireEvent.press(screen.getByText(t('ownCorrectionConfirm')));
    });
    expect(gymCommand).toHaveBeenCalledWith(
      GYM_ID,
      'payment.reverse',
      {
        memberId: MEMBER_ID,
        expectedRevision: 4,
        amountPaise: 20000,
        reason: 'Wrong amount typed',
        paymentId: 'p1',
        principalStartPaise: 130000,
      },
      expect.any(String),
    );
    expect(await screen.findByText(t('ownCorrectionDone'))).toBeOnTheScreen();
  });

  test('more than is left, or no reason, cannot be confirmed', async () => {
    await show(<CorrectionScreen />);
    fireEvent.press(await screen.findByText(tf('ownCorrectionPayment', { amount: '₹1,500' })));
    fireEvent.changeText(screen.getByLabelText(t('ownCorrectionAmount')), '5000');
    fireEvent.changeText(screen.getByLabelText(t('ownCorrectionReason')), 'x');
    expect(screen.getByText(t('ownCorrectionInvalid'))).toBeOnTheScreen();
    fireEvent.press(screen.getByText(t('ownCorrectionConfirm')));
    expect(gymCommand).not.toHaveBeenCalled();
  });

  test('a changed member is read again, so the next try names the current revision', async () => {
    jest.mocked(gymCommand).mockRejectedValueOnce(coded('40001', 'stale'));
    await show(<CorrectionScreen />);
    fireEvent.press(await screen.findByText(tf('ownCorrectionPayment', { amount: '₹1,500' })));
    fireEvent.changeText(screen.getByLabelText(t('ownCorrectionAmount')), '200');
    fireEvent.changeText(screen.getByLabelText(t('ownCorrectionReason')), 'Wrong amount typed');
    jest
      .mocked(loadGymAccount)
      .mockResolvedValue({ ...ACCOUNT, member: { ...ACCOUNT.member, revision: 5 } } as never);
    await act(async () => {
      fireEvent.press(screen.getByText(t('ownCorrectionConfirm')));
    });
    await act(async () => {
      fireEvent.press(screen.getByText(t('ownCorrectionConfirm')));
    });
    expect(
      jest
        .mocked(gymCommand)
        .mock.calls.map((c) => (c[2] as { expectedRevision: number }).expectedRevision),
    ).toEqual([4, 5]);
  });

  test('a server refusal is words only', async () => {
    jest.mocked(gymCommand).mockRejectedValue(
      Object.assign(new Error('This principal portion was already refunded or reversed'), {
        code: '40001',
      }),
    );
    await show(<CorrectionScreen />);
    fireEvent.press(await screen.findByText(tf('ownCorrectionPayment', { amount: '₹1,500' })));
    fireEvent.changeText(screen.getByLabelText(t('ownCorrectionAmount')), '200');
    fireEvent.changeText(screen.getByLabelText(t('ownCorrectionReason')), 'Wrong amount typed');
    await act(async () => {
      fireEvent.press(screen.getByText(t('ownCorrectionConfirm')));
    });
    expect(screen.getByText(t('ownErrChanged'))).toBeOnTheScreen();
    expect(screen.queryByText(/principal portion/)).toBeNull();
  });
});

describe.each([
  ['dues', <DuesScreen key="d" />, 'ownDuesTitle'],
  ['reports', <ReportsScreen key="r" />, 'ownReportsTitle'],
  ['coverage', <CoverageScreen key="c" />, 'ownCoverageTitle'],
  ['corrections', <CorrectionScreen key="k" />, 'ownCorrectionTitle'],
] as const)('%s reads in English and Hindi, in both themes', (_name, element, titleKey) => {
  test.each([
    ['en', 'dark'],
    ['en', 'light'],
    ['hi', 'dark'],
    ['hi', 'light'],
  ] as const)('%s %s', async (locale, scheme) => {
    const view = await show(element, { locale, scheme });
    expect(screen.getAllByText(t(titleKey)).length).toBeGreaterThan(0);
    view.unmount();
  });
});
