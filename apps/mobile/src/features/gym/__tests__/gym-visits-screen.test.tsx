import { act, fireEvent, screen } from '@testing-library/react-native';
import { renderKit, schemes } from '@/ui/__tests__/kit-harness';
import { addDays, localDateAt } from '@fitlog/domain';
import { formatDate, setCurrentLocale, t, tf } from '@/lib/i18n';
import { canDo as mockCanDo, type StaffAction } from '@/shell/staff-actions';
import { gymCommand } from '@/data/gym-api';
import { discardOperation, gymOperations, resendVisit, type GymOperation } from '@/data/gym-outbox';
import type { GymRole } from '../roles';
import { GymVisitsScreen } from '../GymVisitsScreen';

// O-12 (G19.app): the visits of a gym with their evidence. Original time and received time are both shown; the reasons a visit does
// not count and the version history can be read; a time under review is accepted or rejected by an owner or manager only; what
// is waiting on this phone and what the server refused are separate, in the app's own words.
jest.mock('react-native-reanimated', () =>
  jest.requireActual('@/motion/__tests__/reanimated-fake'),
);
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: jest.fn(() => ({ width: 411, height: 914, scale: 2.625, fontScale: 1 })),
}));
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => {}),
}));
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual('react-native-safe-area-context/jest/mock').default,
);
jest.mock('react-native-svg', () => {
  const Nothing = () => null;
  return {
    __esModule: true,
    default: Nothing,
    SvgXml: Nothing,
    Circle: Nothing,
    Line: Nothing,
    Path: Nothing,
  };
});
jest.mock('expo-crypto', () => {
  let n = 0;
  return { randomUUID: () => `operation-${(n += 1)}` };
});
const mockPush = jest.fn();
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  return {
    useRouter: () => ({
      push: mockPush,
      replace: jest.fn(),
      back: jest.fn(),
      canGoBack: () => true,
    }),
    useFocusEffect: (effect: () => void | (() => void)) => useEffect(effect, [effect]),
  };
});
jest.mock('@/data/MemberProvider', () => {
  const store = {
    profile: { id: '00000000-0000-4000-8000-0000000000aa' },
    snapshot: { drafts: {} },
    getSnapshot() {
      return store.snapshot;
    },
    subscribe: () => () => undefined,
    saveDraft: async () => undefined,
    mutateDraft: async () => undefined,
  };
  return { useMember: () => ({ store, profile: store.profile }) };
});
jest.mock('@/data/gym-api', () => ({ gymCommand: jest.fn() }));
jest.mock('@/data/gym-outbox', () => ({
  canResendVisit: jest.requireActual('@/data/gym-outbox').canResendVisit,
  resendVisit: jest.fn(async () => undefined),
  gymOperations: jest.fn(() => []),
  discardOperation: jest.fn(async () => undefined),
  syncGymOutbox: jest.fn(async () => undefined),
}));
const GYM = '11111111-1111-4111-8111-111111111111';
const MEMBER = '33333333-3333-4333-8333-333333333333';
let mockRole: GymRole = 'owner';
jest.mock('../GymProvider', () => ({
  useGym: () => ({
    gym: { id: GYM, name: 'Iron Works', timezone: 'Asia/Kolkata' },
    plans: [],
    role: mockRole,
    can: (action: StaffAction) => mockCanDo(mockRole, action),
    refresh: jest.fn(),
  }),
}));
const mockRpc = jest.fn();
jest.mock('@/lib/supabase', () => ({
  requireBackend: () => ({
    rpc: (...args: unknown[]) => mockRpc(...args),
    from: () => ({
      select: () => ({
        eq: () => ({
          in: async () => ({
            data: [{ id: '33333333-3333-4333-8333-333333333333', name: 'Asha', number: 12 }],
            error: null,
          }),
        }),
      }),
    }),
  }),
}));

const visit = (over: Record<string, unknown> = {}) => ({
  id: '55555555-5555-4555-8555-555555555555',
  occurredAt: '2026-12-06T08:30:00.000Z',
  localDate: '2026-12-06',
  receivedAt: '2026-12-09T09:00:00.000Z',
  source: 'self',
  verification: 'unverified',
  counted: true,
  eligible: false,
  eligibilityVersion: 2,
  reasons: ['unverified', 'time_review'],
  review: null,
  memberId: MEMBER,
  locationBand: 'unknown',
  posterVersion: 3,
  deviceId: null,
  externalEventId: null,
  actorId: null,
  reconciledFrom: null,
  versions: [
    {
      version: 1,
      eligible: false,
      reasons: ['unverified'],
      cause: 'occurrence',
      at: '2026-12-06T08:30:00.000Z',
    },
    {
      version: 2,
      eligible: false,
      reasons: ['unverified', 'time_review'],
      cause: 'membership_correction',
      at: '2026-12-09T09:00:00.000Z',
    },
  ],
  ...over,
});
function serve(visits: unknown[]) {
  mockRpc.mockImplementation(async (name: string) =>
    name === 'gym_visits_v1'
      ? { data: { visits }, error: null }
      : { data: null, error: new Error('no') },
  );
}
const op = (over: Partial<GymOperation>): GymOperation => ({
  id: '66666666-6666-4666-8666-666666666666',
  gymId: GYM,
  kind: 'visit.record',
  payload: {
    memberId: MEMBER,
    visitId: '77777777-7777-4777-8777-777777777777',
    occurredAt: '2026-12-06T08:00:00.000Z',
  },
  createdAt: '2026-12-06T08:00:00.000Z',
  status: 'pending',
  result: null,
  error: null,
  ...over,
});
async function show(scheme: 'dark' | 'light' = 'dark', fontScale = 1) {
  const view = await renderKit(<GymVisitsScreen />, { scheme, fontScale });
  await act(async () => {});
  return view;
}

/** The one visit's row: its button is named by all its words. */
const openVisit = () => fireEvent.press(screen.getByRole('button', { name: /Asha · #12/ }));

beforeEach(() => {
  setCurrentLocale('en');
  mockRole = 'owner';
  mockPush.mockReset();
  mockRpc.mockReset();
  jest.mocked(gymCommand).mockReset();
  jest.mocked(gymOperations).mockReturnValue([]);
  serve([]);
});

describe('the list', () => {
  it('reads gym_visits_v1 and shows the empty state when there is no visit', async () => {
    await show();
    expect(mockRpc).toHaveBeenCalledWith('gym_visits_v1', expect.objectContaining({ p_gym: GYM }));
    expect(screen.getByText(t('noVisitsYet'))).toBeOnTheScreen();
  });

  it('shows the member and the time in the gym’s own zone, and nothing more for a visit the gym recorded', async () => {
    serve([
      visit({ source: 'staff', verification: 'staff_verified', eligible: true, reasons: [] }),
    ]);
    await show();
    expect(screen.getByText(/Asha · #12/)).toBeOnTheScreen();
    expect(screen.getByText('6 Dec 2026')).toBeOnTheScreen();
    expect(screen.getByText('2:00 pm')).toBeOnTheScreen();
    expect(screen.queryByText(new RegExp(t('visitStandingStaff')))).toBeNull();
    openVisit();
    expect(screen.getByText(t('visitSourceStaff'))).toBeOnTheScreen();
  });

  it.each([
    [{ verification: 'unverified' }, 'visitStandingUnverified'],
    [{ verification: 'needs_review' }, 'visitStandingToCheck'],
    [{ verification: 'needs_review', review: 'accepted' }, 'visitStandingTimeAccepted'],
    [{ verification: 'needs_review', review: 'rejected' }, 'visitStandingRefused'],
  ] as const)('a visit that is out of the ordinary says so: %j', async (over, key) => {
    serve([visit(over)]);
    await show();
    expect(screen.getByText(`2:00 pm · ${t(key)}`)).toBeOnTheScreen();
  });

  it('calls the gym’s own today and yesterday by name', async () => {
    const today = localDateAt(new Date(), 'Asia/Kolkata');
    serve([
      visit({ localDate: today }),
      visit({ id: '55555555-5555-4555-8555-555555555556', localDate: addDays(today, -1) }),
    ]);
    await show();
    expect(screen.getByText(t('today'))).toBeOnTheScreen();
    expect(screen.getByText(t('visitYesterday'))).toBeOnTheScreen();
    expect(screen.queryByText(formatDate(today))).toBeNull();
  });

  it('a recoverable error, never the raw message, and a retry', async () => {
    mockRpc.mockResolvedValueOnce({ data: null, error: new Error('JWT expired') });
    await show();
    expect(screen.getByText(t('errorTitle'))).toBeOnTheScreen();
    expect(screen.queryByText(/JWT/)).toBeNull();
    await act(async () => {
      fireEvent.press(screen.getByText(t('tryAgain')));
    });
    expect(screen.getByText(t('noVisitsYet'))).toBeOnTheScreen();
  });

  it('the To check filter asks the server for those only', async () => {
    await show();
    await act(async () => {
      fireEvent.press(screen.getByText(t('visitsFilterReview')));
    });
    expect(mockRpc).toHaveBeenLastCalledWith(
      'gym_visits_v1',
      expect.objectContaining({ p_status: 'needs_review' }),
    );
  });
});

describe('the evidence of one visit can be inspected', () => {
  it('shows when it happened, when it reached the gym, where it came from, and why it does not count', async () => {
    serve([visit()]);
    await show();
    openVisit();
    expect(screen.getByText(`${t('visitDetailHappened')}: 6 Dec 2026, 2:00 pm`)).toBeOnTheScreen();
    expect(screen.getByText(`${t('visitDetailReceived')}: 9 Dec 2026, 2:30 pm`)).toBeOnTheScreen();
    expect(screen.getByText(t('visitSourceSelf'))).toBeOnTheScreen();
    expect(screen.getByText(t('visitBandUnknown'))).toBeOnTheScreen();
    expect(screen.getByText(tf('visitDetailPoster', { version: 3 }))).toBeOnTheScreen();
    expect(screen.getByText(t('visitEligibleNo'))).toBeOnTheScreen();
    expect(
      screen.getByText(`${t('visitReasonUnverified')}. ${t('visitReasonTimeReview')}`),
    ).toBeOnTheScreen();
  });

  it('lists what changed after the visit, with its cause, and not the visit itself', async () => {
    serve([visit()]);
    await show();
    openVisit();
    expect(screen.getByText(t('visitDetailHistory'))).toBeOnTheScreen();
    expect(
      screen.getByText(new RegExp(`^${t('visitCauseMembershipCorrection')} · `)),
    ).toBeOnTheScreen();
    expect(screen.queryByText(new RegExp(t('visitCauseOccurrence')))).toBeNull();
  });

  it('says a device file and a reconciled mark are what they are', async () => {
    serve([
      visit({
        source: 'device',
        verification: 'staff_verified',
        deviceId: 'door-1',
        externalEventId: 'e-7',
        reconciledFrom: { operationId: MEMBER, actorId: MEMBER },
      }),
    ]);
    await show();
    openVisit();
    expect(screen.getByText(t('visitSourceDevice'))).toBeOnTheScreen();
    expect(screen.getByText(tf('visitDetailDevice', { device: 'door-1' }))).toBeOnTheScreen();
    expect(screen.getByText(t('visitDetailReconciled'))).toBeOnTheScreen();
  });

  it('a counted, eligible visit says it counts', async () => {
    serve([visit({ eligible: true, reasons: [] })]);
    await show();
    openVisit();
    expect(screen.getByText(t('visitEligibleYes'))).toBeOnTheScreen();
  });
});

describe('reviewing a time (owner and manager only)', () => {
  const needsReview = () => visit({ verification: 'needs_review', reasons: ['time_review'] });

  it.each(['owner', 'manager'] as const)(
    '%s can accept or reject, and an accept sends visit.review',
    async (role) => {
      mockRole = role;
      serve([needsReview()]);
      jest.mocked(gymCommand).mockResolvedValue({} as never);
      await show();
      openVisit();
      expect(screen.getByText(t('visitReviewReject'))).toBeOnTheScreen();
      await act(async () => {
        fireEvent.press(screen.getByText(t('visitReviewAccept')));
      });
      expect(gymCommand).toHaveBeenCalledWith(
        GYM,
        'visit.review',
        { visitId: '55555555-5555-4555-8555-555555555555', decision: 'accept' },
        expect.any(String),
      );
    },
  );

  it('the same decision retried keeps its operation id, and the other decision is a new command', async () => {
    serve([needsReview()]);
    jest.mocked(gymCommand).mockReset();
    jest.mocked(gymCommand).mockRejectedValue(Object.assign(new Error('x'), { code: 'PT422' }));
    await show();
    openVisit();
    for (const label of ['visitReviewAccept', 'visitReviewAccept', 'visitReviewReject'] as const) {
      await act(async () => {
        fireEvent.press(screen.getByText(t(label)));
      });
    }
    const ids = jest.mocked(gymCommand).mock.calls.map((call) => call[3]);
    expect(ids).toHaveLength(3);
    expect(ids[1]).toBe(ids[0]);
    expect(ids[2]).not.toBe(ids[0]);
  });

  it('front desk sees the evidence but no review control', async () => {
    mockRole = 'front_desk';
    serve([needsReview()]);
    await show();
    openVisit();
    expect(screen.queryByText(t('visitReviewAccept'))).toBeNull();
    expect(screen.queryByText(t('visitReviewReject'))).toBeNull();
  });

  it('a visit that is not under review has no review control for anyone', async () => {
    serve([visit()]);
    await show();
    openVisit();
    expect(screen.queryByText(t('visitReviewAccept'))).toBeNull();
  });

  it.each(['accepted', 'rejected'] as const)(
    'a time already %s is not offered for review again',
    async (review) => {
      serve([visit({ verification: 'needs_review', review })]);
      await show();
      openVisit();
      expect(screen.queryByText(t('visitReviewAccept'))).toBeNull();
      expect(screen.queryByText(t('visitReviewReject'))).toBeNull();
    },
  );

  it('a review that fails says so in the app’s words', async () => {
    serve([needsReview()]);
    jest
      .mocked(gymCommand)
      .mockRejectedValue(Object.assign(new Error('raw server words'), { code: 'PT422' }));
    await show();
    openVisit();
    await act(async () => {
      fireEvent.press(screen.getByText(t('visitReviewReject')));
    });
    expect(screen.getByText(t('visitReviewFailed'))).toBeOnTheScreen();
    expect(screen.queryByText(/raw server words/)).toBeNull();
  });
});

describe('what is on this phone', () => {
  it('a queued mark is listed as waiting, and a refused one as not accepted with its reason and a way to remove it', async () => {
    jest.mocked(gymOperations).mockReturnValue([
      op({ id: '66666666-6666-4666-8666-666666666601' }),
      op({
        id: '66666666-6666-4666-8666-666666666602',
        status: 'rejected',
        error: 'raw words',
        reason: 'role_revoked',
      }),
    ]);
    await show();
    expect(screen.getByText(t('visitQueuedNote'))).toBeOnTheScreen();
    expect(screen.getByText(t('visitRefusedRoleRevoked'))).toBeOnTheScreen();
    expect(screen.queryByText(/raw words/)).toBeNull();
    await act(async () => {
      fireEvent.press(screen.getByText(t('visitRemoveRefused')));
    });
    expect(discardOperation).toHaveBeenCalledWith(
      expect.anything(),
      '66666666-6666-4666-8666-666666666602',
    );
  });

  it('a mark names the member with no list saved on the phone', async () => {
    jest.mocked(gymOperations).mockReturnValue([op({})]);
    await show();
    expect(screen.getByText(/^Asha · /)).toBeOnTheScreen();
    expect(screen.queryByText(new RegExp(`^${t('visitMemberFallback')} · `))).toBeNull();
  });

  it('an operation of another kind or another gym is not listed', async () => {
    jest
      .mocked(gymOperations)
      .mockReturnValue([
        op({ kind: 'payment.record' }),
        op({ gymId: '99999999-9999-4999-8999-999999999999' }),
      ]);
    await show();
    expect(screen.queryByText(t('visitQueuedNote'))).toBeNull();
  });
});

describe('who may do what', () => {
  it('front desk may mark a visit; a retired role may not', async () => {
    mockRole = 'front_desk';
    const view = await show();
    expect(screen.getByText(t('markVisit'))).toBeOnTheScreen();
    view.unmount();
    mockRole = 'trainer' as GymRole;
    await show();
    expect(screen.queryByText(t('markVisit'))).toBeNull();
  });

  it('marking opens the mark screen; import is owner and manager only', async () => {
    await show();
    fireEvent.press(screen.getByText(t('markVisit')));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/gym/[gymId]/mark-visit',
      params: { gymId: GYM },
    });
    expect(screen.getByText(t('visitImportOpen'))).toBeOnTheScreen();
  });

  it('front desk is not offered the import', async () => {
    mockRole = 'front_desk';
    await show();
    expect(screen.queryByText(t('visitImportOpen'))).toBeNull();
  });
});

describe('both themes, 200% text, Hindi', () => {
  it.each(schemes.flatMap((scheme) => [1, 2].map((scale) => [scheme, scale] as const)))(
    'draws in the %s theme at %sx text',
    async (scheme, scale) => {
      serve([visit({ verification: 'needs_review' })]);
      await show(scheme, scale);
      openVisit();
      expect(screen.getByText(t('visitDetailHistory'))).toBeOnTheScreen();
    },
  );

  it('speaks Hindi', async () => {
    setCurrentLocale('hi');
    serve([visit()]);
    await show();
    openVisit();
    expect(screen.getByText(t('visitDetailHistory'))).toBeOnTheScreen();
    expect(t('visitDetailHistory')).toMatch(/[\u0900-\u097F]/);
  });
});

describe('a refused mark this account can send again', () => {
  it('offers Send again beside Remove when the refusal named no reason', async () => {
    jest.mocked(gymOperations).mockReturnValue([op({ status: 'rejected', error: 'x' })]);
    await show();
    expect(screen.getByText(t('visitRemoveRefused'))).toBeOnTheScreen();
    await act(async () => {
      fireEvent.press(screen.getByText(t('visitSendAgain')));
    });
    expect(resendVisit).toHaveBeenCalledWith(expect.anything(), op({}).id);
  });

  it.each([
    ['a named reason', { status: 'rejected', reason: 'role_revoked' }],
    ['a conflict', { status: 'conflict' }],
    ['another account’s mark', { status: 'rejected', ownerId: MEMBER }],
  ] as const)('offers only Remove for %s', async (_name, over) => {
    jest.mocked(gymOperations).mockReturnValue([op(over)]);
    await show();
    expect(screen.getByText(t('visitRemoveRefused'))).toBeOnTheScreen();
    expect(screen.queryByText(t('visitSendAgain'))).toBeNull();
  });
});
