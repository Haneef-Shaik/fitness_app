import { act, fireEvent, screen, within } from '@testing-library/react-native';
import { GYM_ID, mockPush, resetScreenState, setRole, show } from './harness';
import * as Linking from 'expo-linking';
import { callsSchema, type RetentionAlert, type RetentionCalls } from '@fitlog/domain';
import { AppState, Linking as NativeLinking, StyleSheet, Text as RNText } from 'react-native';
import { t, tf, formatDate } from '@/lib/i18n';
import { renderKit, schemes } from '@/ui/__tests__/kit-harness';
import { iconFontFile } from '@/theme/tokens';
import { CallsScreen } from '../CallsScreen';
import { GymTodayScreen } from '../../GymTodayScreen';

jest.mock('expo-linking', () => ({ openURL: jest.fn(async () => true) }));
jest.mock('@/data/gym-api', () => ({ gymCommand: jest.fn(), loadGymAccount: jest.fn() }));
jest.mock('../../dashboard', () => ({
  useDashboard: () => ({
    data: { date: '2026-12-23', visitsToday: 4, activeMembers: 9, money: null },
    failure: null,
    reload: jest.fn(),
  }),
}));

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const MEERA = id(1);
const SUNIL = id(2);
const ASHA = id(3);
const OPTED = id(4);
const NOPHONE = id(5);
const ALERT_HIGH = id(101);
const ALERT_LOW = id(102);
const ALERT_PRAISE = id(103);

const PEOPLE = [
  { id: MEERA, name: 'Meera Das', number: 1, phone: '+919800000001' },
  { id: SUNIL, name: 'Sunil Rao', number: 2, phone: '+919800000002' },
  { id: ASHA, name: 'Asha Nair', number: 3, phone: '+919800000003' },
  { id: OPTED, name: 'Opted Out', number: 4, phone: '+919800000004' },
  { id: NOPHONE, name: 'No Phone', number: 5, phone: null },
];

const alert = (over: Partial<RetentionAlert> = {}): RetentionAlert => ({
  id: ALERT_HIGH,
  memberId: MEERA,
  rule: 'absence',
  ruleVersion: 1,
  periodStart: '2026-12-10',
  periodEnd: '2026-12-22',
  confidence: 'high',
  confidenceReasons: ['capture_complete', 'prior_visits_ok'],
  coverageGaps: [],
  contactAllowed: true,
  milestone: null,
  status: 'open',
  snoozedUntil: null,
  closedReason: null,
  createdAt: '2026-12-23T04:00:00+00:00',
  latestOutcome: null,
  ...over,
});

function fixture(over: Partial<RetentionCalls> = {}): RetentionCalls {
  return callsSchema.parse({
    asOf: '2026-12-23',
    coverage: {
      mode: 'complete',
      days: [
        { date: '2026-12-21', state: 'complete' },
        { date: '2026-12-22', state: null },
      ],
    },
    overdueRenewals: [
      {
        memberId: SUNIL,
        membershipId: id(201),
        lastIncluded: '2026-12-19',
        daysOverdue: 4,
        contactAllowed: true,
      },
    ],
    absenceHigh: [alert()],
    absenceLow: [
      alert({
        id: ALERT_LOW,
        memberId: ASHA,
        confidence: 'low',
        confidenceReasons: ['capture_unknown', 'prior_visits_few'],
        coverageGaps: ['2026-12-18', '2026-12-22'],
      }),
    ],
    praise: [
      alert({
        id: ALERT_PRAISE,
        memberId: MEERA,
        rule: 'praise_streak',
        confidence: 'not_applicable',
        confidenceReasons: [],
        milestone: 8,
      }),
    ],
    ...over,
  });
}

let mockCalls: RetentionCalls;
let mockCommandError: unknown = null;
let mockLoadError: unknown = null;
const mockArchived = new Set<string>();
const mockCommands: { id: string; kind: string; payload: Record<string, unknown> }[] = [];
const mockRpc = jest.fn(async (name: string, args: Record<string, unknown>) => {
  if (name === 'gym_calls_v1') {
    if (mockLoadError) return { data: null, error: mockLoadError };
    return { data: mockCalls, error: null };
  }
  const command = args.p_command as (typeof mockCommands)[number];
  mockCommands.push(command);
  if (mockCommandError) {
    const error = mockCommandError;
    mockCommandError = null;
    return { data: null, error };
  }
  const p = command.payload;
  const data =
    command.kind === 'alert.outcome'
      ? {
          outcomeId: id(301),
          alertId: p.alertId,
          disposition: p.disposition,
          verification: p.verification,
          basis: p.basis,
          at: '2026-12-23T05:00:00+00:00',
        }
      : command.kind === 'alert.snooze'
        ? { alertId: p.alertId, snoozedUntil: '2026-12-30T05:00:00+00:00' }
        : command.kind === 'alert.resolve'
          ? { alertId: p.alertId, status: 'resolved' }
          : { date: p.date, state: p.state, previous: null };
  return { data, error: null };
});
jest.mock('@/lib/supabase', () => ({
  requireBackend: () => ({
    rpc: (name: string, args: Record<string, unknown>) => mockRpc(name, args),
    from: () => ({
      select: () => ({
        eq: () => ({
          in: async (_c: string, ids: string[]) => ({
            data: mockPeople().filter((p) => ids.includes(p.id)),
            error: null,
          }),
        }),
      }),
    }),
  }),
}));
function mockPeople() {
  return PEOPLE.map((person) => ({ ...person, archived: mockArchived.has(person.id) }));
}

const opened = () => jest.mocked(Linking.openURL).mock.calls.map((c) => c[0]);
const press = async (label: string, index = 0) => {
  await act(async () => {
    fireEvent.press(screen.getAllByRole('button', { name: label })[index]!);
  });
};
const radio = async (name: string) => {
  await act(async () => {
    fireEvent.press(screen.getByRole('radio', { name }));
  });
};
const checked = (name: string) =>
  screen.getByRole('radio', { name }).props.accessibilityState.checked as boolean;
const callButton = (name: string) => tf('gymCallsCall', { name });
const chatButton = (name: string) => tf('gymCallsChat', { name });
const tab = async (
  key: 'gymCallsTabRenewals' | 'gymCallsTabDrifting' | 'gymCallsTabPraise',
  count: number,
) => radio(tf(key, { count }));
const drifting = () =>
  tab('gymCallsTabDrifting', mockCalls.absenceHigh.length + mockCalls.absenceLow.length);
const praise = () => tab('gymCallsTabPraise', mockCalls.praise.length);
const everyText = () => JSON.stringify(screen.toJSON());

beforeEach(() => {
  resetScreenState();
  mockCalls = fixture();
  mockCommandError = null;
  mockLoadError = null;
  mockCommands.length = 0;
  mockArchived.clear();
  mockRpc.mockClear();
  jest.mocked(Linking.openURL).mockClear();
});

describe("the lists on today's calls", () => {
  it('counts people and starts on overdue renewals', async () => {
    await show(<CallsScreen />);
    expect(screen.getByText(tf('gymCallsToFollowUp', { count: 3 }))).toBeTruthy();
    expect(checked(tf('gymCallsTabRenewals', { count: 1 }))).toBe(true);
    expect(screen.getByText('Sunil Rao')).toBeTruthy();
    expect(
      screen.getByText(
        tf('gymCallsEnded', { days: '4 days', date: formatDate('2026-12-19', 'dayMonth') }),
      ),
    ).toBeTruthy();
  });

  it('starts on the first list that has someone', async () => {
    mockCalls = fixture({ overdueRenewals: [] });
    await show(<CallsScreen />);
    expect(checked(tf('gymCallsTabDrifting', { count: 2 }))).toBe(true);
  });

  it('keeps higher and low confidence apart and explains each', async () => {
    await show(<CallsScreen />);
    await drifting();
    const text = everyText();
    expect(text.indexOf(t('gymCallsHigh'))).toBeGreaterThan(-1);
    expect(text.indexOf(t('gymCallsLowWarning'))).toBeGreaterThan(text.indexOf(t('gymCallsHigh')));
    expect(screen.getByText(t('gymCallsReason_capture_unknown'), { exact: false })).toBeTruthy();
    expect(
      screen.getByText(
        tf('gymCallsGaps', {
          dates: `${formatDate('2026-12-18', 'dayMonth')}, ${formatDate('2026-12-22', 'dayMonth')}`,
        }),
      ),
    ).toBeTruthy();
    const interval = tf('gymCallsNoVisit', {
      from: formatDate('2026-12-10', 'dayMonth'),
      to: formatDate('2026-12-22', 'dayMonth'),
    });
    expect(screen.getAllByText(interval)).toHaveLength(2);
  });

  it('says which praise it is', async () => {
    mockCalls = fixture({
      praise: [
        alert({
          id: ALERT_PRAISE,
          rule: 'praise_streak',
          confidence: 'not_applicable',
          milestone: 8,
        }),
        alert({
          id: id(104),
          memberId: SUNIL,
          rule: 'praise_weekly',
          confidence: 'not_applicable',
        }),
      ],
    });
    await show(<CallsScreen />);
    await praise();
    expect(screen.getByText(tf('gymCallsPraiseStreak', { weeks: 8 }))).toBeTruthy();
    expect(screen.getByText(t('gymCallsPraiseWeek'))).toBeTruthy();
    expect(screen.queryByRole('button', { name: t('gymCallsLog') })).toBeNull();
  });

  it('shows an empty state for an empty list', async () => {
    mockCalls = fixture({ overdueRenewals: [], absenceHigh: [], absenceLow: [], praise: [] });
    await show(<CallsScreen />);
    expect(screen.getByText(t('gymCallsRenewalsEmpty'))).toBeTruthy();
    await praise();
    expect(screen.getByText(t('gymCallsPraiseEmpty'))).toBeTruthy();
  });

  it('keeps a member who is not on the register visible with no contact', async () => {
    mockCalls = fixture({
      overdueRenewals: [
        {
          memberId: id(77),
          membershipId: id(202),
          lastIncluded: '2026-12-19',
          daysOverdue: 4,
          contactAllowed: true,
        },
      ],
    });
    await show(<CallsScreen />);
    expect(screen.getByText(t('gymCallsUnknownMember'))).toBeTruthy();
    expect(screen.queryByRole('button', { name: /WhatsApp|^Call / })).toBeNull();
  });

  it('shows twenty at a time', async () => {
    mockCalls = fixture({
      overdueRenewals: Array.from({ length: 25 }, (_, i) => ({
        memberId: SUNIL,
        membershipId: id(400 + i),
        lastIncluded: '2026-12-19',
        daysOverdue: 4,
        contactAllowed: true,
      })),
    });
    await show(<CallsScreen />);
    expect(screen.getAllByText('Sunil Rao')).toHaveLength(20);
    await press(t('gymCallsShowMore'));
    expect(screen.getAllByText('Sunil Rao')).toHaveLength(25);
  });

  it('shows a load failure as an error with a retry, never an empty list', async () => {
    mockLoadError = { code: '42501', message: 'secret server words' };
    await show(<CallsScreen />);
    expect(screen.queryByText(t('gymCallsRenewalsEmpty'))).toBeNull();
    expect(everyText()).not.toContain('secret server words');
    mockLoadError = null;
    await press(t('tryAgain'));
    expect(screen.getByText('Sunil Rao')).toBeTruthy();
  });

  it('asks for nothing and shows nothing to a role that may not follow up', async () => {
    setRole('front_desk');
    await show(<CallsScreen />);
    expect(mockRpc).not.toHaveBeenCalled();
    expect(screen.queryByText('Sunil Rao')).toBeNull();
  });

  it('opens the member page from a row', async () => {
    await show(<CallsScreen />);
    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name: /^Sunil Rao, / }));
    });
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/gym/[gymId]/member',
      params: { gymId: GYM_ID, memberId: SUNIL },
    });
  });
});

describe('the calling or chat app opens only on a deliberate tap', () => {
  it('opens nothing on load, on a tab change, on opening the outcome or on a reload', async () => {
    await show(<CallsScreen />);
    await drifting();
    await praise();
    await drifting();
    await press(t('gymCallsLog'));
    await press(t('gymCallsSheetClose'));
    await press(t('gymCallsSnooze'));
    expect(mockRpc.mock.calls.filter((c) => c[0] === 'gym_calls_v1')).toHaveLength(2);
    expect(Linking.openURL).not.toHaveBeenCalled();
  });

  it('one tap on Call opens the dialler once and records nothing', async () => {
    await show(<CallsScreen />);
    await press(callButton('Sunil Rao'));
    expect(opened()).toEqual(['tel:+919800000002']);
    expect(mockCommands).toEqual([]);
    expect(screen.getByText(t('gymCallsOpenNote'))).toBeTruthy();
  });

  it('one tap on WhatsApp opens that chat once, with no prefilled message', async () => {
    await show(<CallsScreen />);
    await drifting();
    await press(chatButton('Meera Das'));
    expect(opened()).toEqual(['https://wa.me/919800000001']);
    expect(mockCommands).toEqual([]);
  });

  it('says so when no app can open it', async () => {
    jest.mocked(Linking.openURL).mockRejectedValueOnce(new Error('none'));
    await show(<CallsScreen />);
    await press(callButton('Sunil Rao'));
    expect(screen.getByText(t('gymCallsOpenFailed'))).toBeTruthy();
    expect(everyText()).not.toContain('+919800000002');
  });

  it('shows no phone number anywhere on the screen', async () => {
    await show(<CallsScreen />);
    await drifting();
    expect(everyText()).not.toContain('9800000001');
  });
});

describe('a member who turned off gym messages is listed with no contact action', () => {
  const noContact = () => {
    expect(screen.getByText('Opted Out')).toBeTruthy();
    expect(screen.getByText(t('gymCallsOptedOut'))).toBeTruthy();
    expect(screen.queryByRole('button', { name: callButton('Opted Out') })).toBeNull();
    expect(screen.queryByRole('button', { name: chatButton('Opted Out') })).toBeNull();
  };

  it('on an overdue renewal', async () => {
    mockCalls = fixture({
      overdueRenewals: [
        {
          memberId: OPTED,
          membershipId: id(205),
          lastIncluded: '2026-12-19',
          daysOverdue: 4,
          contactAllowed: false,
        },
      ],
      absenceHigh: [],
      absenceLow: [],
      praise: [],
    });
    await show(<CallsScreen />);
    noContact();
  });

  it.each(['absenceHigh', 'absenceLow', 'praise'] as const)('on %s', async (list) => {
    const one = alert({
      memberId: OPTED,
      contactAllowed: false,
      ...(list === 'praise'
        ? { rule: 'praise_weekly' as const, confidence: 'not_applicable' as const }
        : {}),
      ...(list === 'absenceLow' ? { confidence: 'low' as const } : {}),
    });
    mockCalls = fixture({
      overdueRenewals: [],
      absenceHigh: [],
      absenceLow: [],
      praise: [],
      [list]: [one],
    });
    await show(<CallsScreen />);
    noContact();
  });

  it('says when there is no number to dial', async () => {
    mockCalls = fixture({
      overdueRenewals: [
        {
          memberId: NOPHONE,
          membershipId: id(206),
          lastIncluded: '2026-12-19',
          daysOverdue: 4,
          contactAllowed: true,
        },
      ],
    });
    await show(<CallsScreen />);
    expect(screen.getByText(t('gymCallsNoPhone'))).toBeTruthy();
    expect(screen.queryByRole('button', { name: callButton('No Phone') })).toBeNull();
  });
});

describe('unknown evidence never reads as a confirmed absence', () => {
  it('an alert with no outcome claims neither an absence nor a contact', async () => {
    await show(<CallsScreen />);
    await drifting();
    const text = everyText();
    expect(text).not.toContain(tf('gymCallsLatestEvidence', { value: '' }).trim());
    expect(text).not.toMatch(/absent|Verified/i);
  });

  it('shows the contact result and the absence check as two separate lines', async () => {
    mockCalls = fixture({
      absenceHigh: [
        alert({
          latestOutcome: {
            disposition: 'plans_to_return',
            verification: 'unknown',
            basis: 'none',
            at: '2026-12-23T05:00:00+00:00',
          },
        }),
      ],
      absenceLow: [],
    });
    await show(<CallsScreen />);
    await drifting();
    expect(
      screen.getByText(tf('gymCallsLatestContact', { value: t('gymCallsDisp_plans_to_return') })),
    ).toBeTruthy();
    expect(
      screen.getByText(tf('gymCallsLatestEvidence', { value: t('gymCallsVer_unknown') })),
    ).toBeTruthy();
    expect(
      screen.queryByText(
        tf('gymCallsLatestEvidence', { value: t('gymCallsVer_verified_absence') }),
      ),
    ).toBeNull();
  });

  it('says the year of an absence that ran before this one, on the card, its gaps and the outcome sheet', async () => {
    mockCalls = fixture({
      asOf: '2027-01-05',
      absenceHigh: [],
      absenceLow: [
        alert({
          confidence: 'low',
          confidenceReasons: ['capture_unknown'],
          coverageGaps: ['2026-12-18'],
        }),
      ],
    });
    await show(<CallsScreen />);
    await drifting();
    const card = JSON.stringify(screen.toJSON());
    expect(card).toContain('10 Dec 2026');
    expect(card).toContain('22 Dec 2026');
    expect(card).toContain('18 Dec 2026');
    await press(t('gymCallsLog'));
    expect(
      screen.getByText(tf('gymCallsEvidenceQuestion', { from: '10 Dec 2026', to: '22 Dec 2026' })),
    ).toBeTruthy();
  });

  it('names both groups of absences in the PRD 15.2 words', () => {
    expect(t('gymCallsHigh')).toBe('Higher confidence');
    expect(t('gymCallsLowWarning')).toMatch(/^Low confidence/);
  });

  it('the outcome starts with no contact result and Unknown evidence, and cannot be saved yet', async () => {
    await show(<CallsScreen />);
    await drifting();
    await press(t('gymCallsLog'));
    expect(checked(t('gymCallsEvidence_unknown'))).toBe(true);
    expect(checked(t('gymCallsDisp_contacted'))).toBe(false);
    expect(
      screen.getByRole('button', { name: t('gymCallsSave') }).props.accessibilityState.disabled,
    ).toBe(true);
    await press(t('gymCallsSave'));
    expect(mockCommands).toEqual([]);
    expect(
      screen.getByText(
        tf('gymCallsEvidenceQuestion', {
          from: formatDate('2026-12-10', 'dayMonth'),
          to: formatDate('2026-12-22', 'dayMonth'),
        }),
      ),
    ).toBeTruthy();
  });

  it.each([
    'contacted',
    'no_response',
    'renewed',
    'wrong_number',
    'declined',
    'plans_to_return',
  ] as const)('choosing %s sends the contact result with Unknown evidence', async (disposition) => {
    await show(<CallsScreen />);
    await drifting();
    await press(t('gymCallsLog'));
    await radio(t(`gymCallsDisp_${disposition}`));
    expect(checked(t('gymCallsEvidence_unknown'))).toBe(true);
    await press(t('gymCallsSave'));
    expect(mockCommands.map((c) => [c.kind, c.payload])).toEqual([
      [
        'alert.outcome',
        { alertId: ALERT_HIGH, disposition, verification: 'unknown', basis: 'none' },
      ],
    ]);
  });

  it('sends a verified absence only when the person chose it with its evidence', async () => {
    await show(<CallsScreen />);
    await drifting();
    await press(t('gymCallsLog'));
    await radio(t('gymCallsDisp_contacted'));
    await radio(t('gymCallsEvidence_absence_member'));
    await press(t('gymCallsSave'));
    expect(mockCommands[0]!.payload).toEqual({
      alertId: ALERT_HIGH,
      disposition: 'contacted',
      verification: 'verified_absence',
      basis: 'member_confirmed_absence',
    });
    expect(screen.getByText(t('gymCallsSaved'))).toBeTruthy();
    expect(screen.queryByRole('button', { name: t('gymCallsSave') })).toBeNull();
    expect(mockCommands).toHaveLength(1);
  });

  it('will not take a member confirmation from a call that did not reach them', async () => {
    await show(<CallsScreen />);
    await drifting();
    await press(t('gymCallsLog'));
    await radio(t('gymCallsDisp_no_response'));
    await radio(t('gymCallsEvidence_absence_member'));
    expect(checked(t('gymCallsEvidence_unknown'))).toBe(true);
    expect(screen.getByText(t('gymCallsRefusal_no_member_confirmation'))).toBeTruthy();
  });

  it('offers capture evidence only for a period that was fully captured', async () => {
    await show(<CallsScreen />);
    await drifting();
    await press(t('gymCallsLog'), 1);
    expect(screen.queryByRole('radio', { name: t('gymCallsEvidence_absence_capture') })).toBeNull();
    await press(t('gymCallsSheetClose'));
    await press(t('gymCallsLog'), 0);
    expect(screen.getByRole('radio', { name: t('gymCallsEvidence_absence_capture') })).toBeTruthy();
  });

  it('never offers capture evidence to a gym that records app check-ins only', async () => {
    mockCalls = fixture({ coverage: { mode: 'partial', days: [] } });
    await show(<CallsScreen />);
    await drifting();
    expect(screen.getByText(t('gymCallsPartialGym'))).toBeTruthy();
    await press(t('gymCallsLog'), 0);
    expect(screen.queryByRole('radio', { name: t('gymCallsEvidence_absence_capture') })).toBeNull();
  });

  it('closing an alert records no outcome', async () => {
    await show(<CallsScreen />);
    await drifting();
    await press(t('gymCallsCloseAlert'));
    expect(mockCommands.map((c) => [c.kind, c.payload])).toEqual([
      ['alert.resolve', { alertId: ALERT_HIGH }],
    ]);
  });

  it('snooze sends seven days', async () => {
    await show(<CallsScreen />);
    await drifting();
    await press(t('gymCallsSnooze'));
    expect(mockCommands[0]).toMatchObject({
      kind: 'alert.snooze',
      payload: { alertId: ALERT_HIGH, days: 7 },
    });
  });
});

describe('a command that fails', () => {
  const lost = { code: '', message: 'TypeError: Network request failed' };

  it('keeps the same command id for a retry of the same answer, and a new one for a changed answer', async () => {
    await show(<CallsScreen />);
    await drifting();
    await press(t('gymCallsLog'));
    await radio(t('gymCallsDisp_contacted'));
    mockCommandError = lost;
    await press(t('gymCallsSave'));
    expect(screen.getByText(t('ownErrOffline'))).toBeTruthy();
    mockCommandError = lost;
    await press(t('gymCallsSave'));
    await radio(t('gymCallsDisp_declined'));
    await press(t('gymCallsSave'));
    const ids = mockCommands.map((c) => c.id);
    expect(ids[0]).toBe(ids[1]);
    expect(ids[2]).not.toBe(ids[1]);
  });

  it('a success is never replayed as a later press', async () => {
    await show(<CallsScreen />);
    await drifting();
    await press(t('gymCallsSnooze'));
    await press(t('gymCallsSnooze'));
    expect(mockCommands[0]!.id).not.toBe(mockCommands[1]!.id);
  });

  it.each([
    ['capture_not_complete', 'gymCallsRefusal_capture_not_complete'],
    ['no_verified_visit', 'gymCallsRefusal_no_verified_visit'],
    ['visit_in_period', 'gymCallsRefusal_visit_in_period'],
  ] as const)('explains the server refusal %s', async (hint, key) => {
    await show(<CallsScreen />);
    await drifting();
    await press(t('gymCallsLog'));
    await radio(t('gymCallsDisp_contacted'));
    mockCommandError = { code: 'PT422', hint, message: 'server text' };
    await press(t('gymCallsSave'));
    expect(screen.getByText(t(key))).toBeTruthy();
    expect(everyText()).not.toContain('server text');
    expect(screen.queryByText(t('gymCallsSaved'))).toBeNull();
  });
});

describe('capture days', () => {
  it('marks one day only when it is tapped', async () => {
    await show(<CallsScreen />);
    await drifting();
    expect(mockCommands).toEqual([]);
    await press(tf('gymCallsMarkComplete', { date: formatDate('2026-12-22', 'dayMonth') }));
    expect(mockCommands.map((c) => [c.kind, c.payload])).toEqual([
      ['coverage.mark', { date: '2026-12-22', state: 'complete' }],
    ]);
    expect(
      screen.queryByRole('button', {
        name: tf('gymCallsMarkComplete', { date: formatDate('2026-12-21', 'dayMonth') }),
      }),
    ).toBeNull();
  });

  it('a day nobody marked reads as not checked, never as captured', async () => {
    await show(<CallsScreen />);
    await drifting();
    const day = (date: string) => formatDate(date, 'dayMonth');
    expect(screen.getByText(tf('gymCallsDayUnchecked', { date: day('2026-12-22') }))).toBeTruthy();
    expect(screen.getByText(tf('gymCallsDayComplete', { date: day('2026-12-21') }))).toBeTruthy();
    expect(screen.queryByText(tf('gymCallsDayComplete', { date: day('2026-12-22') }))).toBeNull();
  });

  it('can mark a day as having missed visits', async () => {
    await show(<CallsScreen />);
    await drifting();
    await press(tf('gymCallsMarkPartial', { date: formatDate('2026-12-22', 'dayMonth') }));
    expect(mockCommands[0]!.payload).toEqual({ date: '2026-12-22', state: 'partial' });
  });

  it('is absent for a gym that records app check-ins only', async () => {
    mockCalls = fixture({
      coverage: { mode: 'partial', days: [{ date: '2026-12-22', state: null }] },
    });
    await show(<CallsScreen />);
    await drifting();
    expect(screen.queryByText(t('gymCallsCoverageTitle'))).toBeNull();
  });
});

describe('the Today entry', () => {
  it.each(['owner', 'manager'] as const)('%s gets it', async (role) => {
    setRole(role);
    await show(<GymTodayScreen />);
    await press(t('gymCallsEntry'));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/gym/[gymId]/calls',
      params: { gymId: GYM_ID },
    });
  });

  it('front desk does not', async () => {
    setRole('front_desk');
    await show(<GymTodayScreen />);
    expect(screen.queryByRole('button', { name: t('gymCallsEntry') })).toBeNull();
  });
});

describe('themes, Hindi, large text and Reduce Motion', () => {
  it.each(schemes)('draws the lists in the %s theme', async (scheme) => {
    await show(<CallsScreen />, { scheme });
    expect(screen.getByText('Sunil Rao')).toBeTruthy();
  });

  it('speaks Hindi, keeping names and the two outcome lines', async () => {
    await show(<CallsScreen />, { locale: 'hi' });
    expect(screen.getByRole('header', { name: t('gymCallsTitle', 'hi') })).toBeTruthy();
    expect(screen.getByRole('button', { name: callButton('Sunil Rao') })).toBeTruthy();
    expect(t('gymCallsTitle', 'hi')).not.toBe(t('gymCallsTitle', 'en'));
  });

  it.each(schemes)(
    'at 200 percent text with Reduce Motion no text is clipped to one line (%s)',
    async (scheme) => {
      await renderKit(<CallsScreen />, { scheme, fontScale: 2, reduced: true });
      await act(async () => {});
      // Icons are glyphs of a fixed size that do not grow with text (ui/Icon.tsx); every line of words must be free to grow.
      const words = screen
        .UNSAFE_getAllByType(RNText)
        .filter((node) => StyleSheet.flatten(node.props.style)?.fontFamily !== iconFontFile);
      expect(words.length).toBeGreaterThan(5);
      for (const node of words) {
        expect(node.props.numberOfLines).toBeUndefined();
        expect(StyleSheet.flatten(node.props.style)?.height).toBeUndefined();
      }
      expect(screen.getByRole('button', { name: callButton('Sunil Rao') })).toBeTruthy();
    },
  );
});

describe('the contact actions and lists stay current', () => {
  it('drops everything about a member who is archived on the register', async () => {
    mockArchived.add(MEERA);
    mockCalls = fixture({ overdueRenewals: [] });
    await show(<CallsScreen />);
    expect(screen.queryByText('Meera Das')).toBeNull();
    expect(screen.getByText(tf('gymCallsToFollowUp', { count: 1 }))).toBeTruthy();
  });

  it('reads the lists again on coming back to the screen and drops contact for a member who opted out', async () => {
    const router = jest.requireMock('expo-router') as { useFocusEffect: (e: () => void) => void };
    const original = router.useFocusEffect;
    let refocus: () => void = () => {};
    const { useEffect } = jest.requireActual<typeof import('react')>('react');
    function useCapturedFocus(effect: () => void) {
      refocus = effect;
      useEffect(effect, [effect]);
    }
    router.useFocusEffect = useCapturedFocus;
    try {
      await show(<CallsScreen />);
      expect(screen.getByRole('button', { name: callButton('Sunil Rao') })).toBeTruthy();
      mockCalls = fixture({
        overdueRenewals: [{ ...fixture().overdueRenewals[0]!, contactAllowed: false }],
      });
      await act(async () => refocus());
      expect(screen.queryByRole('button', { name: callButton('Sunil Rao') })).toBeNull();
      expect(screen.getByText(t('gymCallsOptedOut'))).toBeTruthy();
    } finally {
      router.useFocusEffect = original;
    }
  });

  it('reads the lists again when the app comes back to the front', async () => {
    const listeners: ((state: string) => void)[] = [];
    // The preset's own AppState mock is put back by hand: restoring a spy over it would leave it returning nothing.
    const original = AppState.addEventListener;
    AppState.addEventListener = ((_type: string, listener: (state: string) => void) => {
      listeners.push(listener);
      return { remove: jest.fn() };
    }) as never;
    try {
      await show(<CallsScreen />);
      const reads = () => mockRpc.mock.calls.filter((c) => c[0] === 'gym_calls_v1').length;
      await act(async () => listeners.forEach((l) => l('background')));
      expect(reads()).toBe(1);
      await act(async () => listeners.forEach((l) => l('active')));
      expect(reads()).toBe(2);
      expect(Linking.openURL).not.toHaveBeenCalled();
    } finally {
      AppState.addEventListener = original;
    }
  });

  it('keeps the lists on screen, and says so, when reading again fails', async () => {
    await show(<CallsScreen />);
    await drifting();
    mockLoadError = { code: '', message: 'TypeError: Network request failed' };
    await press(t('gymCallsSnooze'));
    expect(screen.getByText('Meera Das')).toBeTruthy();
    expect(screen.getByText(t('gymCallsStale'))).toBeTruthy();
    mockLoadError = null;
    await press(t('tryAgain'));
    expect(screen.queryByText(t('gymCallsStale'))).toBeNull();
    expect(checked(tf('gymCallsTabDrifting', { count: 2 }))).toBe(true);
  });

  it('stays on the list it opened on when that list empties', async () => {
    mockCalls = fixture({ overdueRenewals: [], absenceLow: [] });
    await show(<CallsScreen />);
    mockCalls = fixture({ overdueRenewals: [], absenceHigh: [], absenceLow: [] });
    await press(t('gymCallsCloseAlert'));
    expect(checked(tf('gymCallsTabDrifting', { count: 0 }))).toBe(true);
    expect(screen.getByText(t('gymCallsDriftingEmpty'))).toBeTruthy();
  });

  it('opens on praise when that is the only list with someone', async () => {
    mockCalls = fixture({ overdueRenewals: [], absenceHigh: [], absenceLow: [] });
    await show(<CallsScreen />);
    expect(checked(tf('gymCallsTabPraise', { count: 1 }))).toBe(true);
  });

  it('never opens a link through React Native either', async () => {
    const original = NativeLinking.openURL;
    const native = jest.fn(async () => undefined);
    NativeLinking.openURL = native as never;
    await show(<CallsScreen />);
    await drifting();
    await press(t('gymCallsLog'));
    expect(native).not.toHaveBeenCalled();
    NativeLinking.openURL = original;
  });

  it('opens the member page from an absence card', async () => {
    await show(<CallsScreen />);
    await drifting();
    await act(async () => {
      fireEvent.press(screen.getAllByRole('button', { name: /^Meera \S+, / })[0]!);
    });
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/gym/[gymId]/member',
      params: { gymId: GYM_ID, memberId: MEERA },
    });
  });
});

describe('commands in flight and commands that fail', () => {
  const lost = { code: '', message: 'TypeError: Network request failed' };

  it('sends one command while one is pending, and no other outcome can be opened', async () => {
    await show(<CallsScreen />);
    await drifting();
    let finish: (value: { data: unknown; error: null }) => void = () => {};
    mockRpc.mockImplementationOnce(
      () => new Promise((resolve) => (finish = resolve as never)) as never,
    );
    await press(t('gymCallsSnooze'));
    await press(t('gymCallsSnooze'), 1);
    await press(t('gymCallsCloseAlert'), 1);
    await press(t('gymCallsLog'));
    expect(screen.queryByRole('button', { name: t('gymCallsSave') })).toBeNull();
    expect(mockRpc.mock.calls.filter((c) => c[0] === 'gym_alert_command_v1')).toHaveLength(1);
    await act(async () =>
      finish({
        data: { alertId: ALERT_HIGH, snoozedUntil: '2026-12-30T05:00:00+00:00' },
        error: null,
      }),
    );
  });

  it('two presses before the screen has redrawn still send one command', async () => {
    await show(<CallsScreen />);
    await drifting();
    const snooze = screen.getAllByRole('button', { name: t('gymCallsSnooze') })[0]!;
    await act(async () => {
      fireEvent.press(snooze);
      fireEvent.press(snooze);
    });
    expect(mockCommands).toHaveLength(1);
  });

  it('keeps the id of a lost outcome after another command goes through', async () => {
    await show(<CallsScreen />);
    await drifting();
    await press(t('gymCallsLog'));
    await radio(t('gymCallsDisp_contacted'));
    mockCommandError = lost;
    await press(t('gymCallsSave'));
    await press(t('gymCallsSheetClose'));
    await press(t('gymCallsSnooze'), 1);
    await press(t('gymCallsLog'));
    await radio(t('gymCallsDisp_contacted'));
    await press(t('gymCallsSave'));
    const outcomes = mockCommands.filter((c) => c.kind === 'alert.outcome');
    expect(outcomes).toHaveLength(2);
    expect(outcomes[1]!.id).toBe(outcomes[0]!.id);
  });

  it('gives a capture mark a new id once a different mark of that day went through', async () => {
    await show(<CallsScreen />);
    await drifting();
    const date = formatDate('2026-12-22', 'dayMonth');
    mockCommandError = lost;
    await press(tf('gymCallsMarkComplete', { date }));
    await press(tf('gymCallsMarkPartial', { date }));
    await press(tf('gymCallsMarkComplete', { date }));
    expect(mockCommands[2]!.id).not.toBe(mockCommands[0]!.id);
  });

  it('shows a failed snooze on its own card', async () => {
    await show(<CallsScreen />);
    await drifting();
    mockCommandError = lost;
    await press(t('gymCallsSnooze'));
    const card = screen.getByTestId(`call-alert-${ALERT_HIGH}`);
    expect(within(card).getByText(t('ownErrOffline'))).toBeTruthy();
    expect(screen.getAllByText(t('ownErrOffline'))).toHaveLength(1);
    expect(mockRpc.mock.calls.filter((c) => c[0] === 'gym_calls_v1')).toHaveLength(1);
  });

  it('shows a failed capture mark beside the days', async () => {
    await show(<CallsScreen />);
    await drifting();
    mockCommandError = { code: 'PT422', hint: 'coverage_date_invalid', message: 'x' };
    await press(tf('gymCallsMarkComplete', { date: formatDate('2026-12-22', 'dayMonth') }));
    expect(
      within(screen.getByTestId('call-coverage')).getByText(
        t('gymCallsRefusal_coverage_date_invalid'),
      ),
    ).toBeTruthy();
  });

  it('reads the lists again after the server refuses a command', async () => {
    await show(<CallsScreen />);
    await drifting();
    mockCommandError = { code: 'PT422', hint: 'alert_resolved', message: 'x' };
    await press(t('gymCallsSnooze'));
    expect(mockRpc.mock.calls.filter((c) => c[0] === 'gym_calls_v1')).toHaveLength(2);
  });
});

describe('what a refusal or a new capture gap takes away (G20.app follow-ups)', () => {
  const appStateListeners = () => {
    const listeners: ((state: string) => void)[] = [];
    const original = AppState.addEventListener;
    AppState.addEventListener = ((_type: string, listener: (state: string) => void) => {
      listeners.push(listener);
      return { remove: jest.fn() };
    }) as never;
    return {
      wake: () => act(async () => listeners.forEach((l) => l('active'))),
      restore: () => {
        AppState.addEventListener = original;
      },
    };
  };

  it.each(['42501', 'PT403', 'PT404'])(
    'drops the loaded lists after a refusal %s, so a retry never redraws old names or contact buttons',
    async (code) => {
      const app = appStateListeners();
      try {
        await show(<CallsScreen />);
        expect(screen.getByText('Sunil Rao')).toBeTruthy();
        mockLoadError = { code, message: 'permission denied' };
        await app.wake();
        expect(screen.queryByText('Sunil Rao')).toBeNull();
        // The retry is held open: what is on screen while it runs is what matters.
        mockRpc.mockImplementationOnce(() => new Promise(() => {}));
        await press(t('tryAgain'));
        expect(screen.queryByText('Sunil Rao')).toBeNull();
        expect(screen.queryByRole('button', { name: callButton('Sunil Rao') })).toBeNull();
        expect(screen.queryByRole('button', { name: chatButton('Sunil Rao') })).toBeNull();
      } finally {
        app.restore();
      }
    },
  );

  it('clears a capture-evidence choice that a new capture gap hides, and does not bring it back', async () => {
    const app = appStateListeners();
    try {
      await show(<CallsScreen />);
      await drifting();
      await press(t('gymCallsLog'), 0);
      await radio(t('gymCallsDisp_no_response'));
      await radio(t('gymCallsEvidence_absence_capture'));
      expect(checked(t('gymCallsEvidence_absence_capture'))).toBe(true);
      mockCalls = fixture({ absenceHigh: [alert({ coverageGaps: ['2026-12-22'] })] });
      await app.wake();
      expect(
        screen.queryByRole('radio', { name: t('gymCallsEvidence_absence_capture') }),
      ).toBeNull();
      expect(checked(t('gymCallsEvidence_unknown'))).toBe(true);
      mockCalls = fixture();
      await app.wake();
      expect(checked(t('gymCallsEvidence_unknown'))).toBe(true);
      await press(t('gymCallsSave'));
      expect(mockCommands[0]!.payload).toMatchObject({ verification: 'unknown', basis: 'none' });
    } finally {
      app.restore();
    }
  });
});

describe('what the outcome sheet and the cards say', () => {
  it.each([
    ['verified_absence', 'member_confirmed_absence'],
    ['verified_false_alarm', 'verified_visit'],
    ['unknown', 'none'],
  ] as const)('shows %s under its own label', async (verification, basis) => {
    mockCalls = fixture({
      absenceHigh: [
        alert({
          latestOutcome: {
            disposition: 'contacted',
            verification,
            basis,
            at: '2026-12-23T05:00:00+00:00',
          },
        }),
      ],
      absenceLow: [],
    });
    await show(<CallsScreen />, { locale: 'hi' });
    await drifting();
    expect(
      screen.getByText(tf('gymCallsLatestEvidence', { value: t(`gymCallsVer_${verification}`) })),
    ).toBeTruthy();
    expect(
      screen.getByText(tf('gymCallsLatestContact', { value: t('gymCallsDisp_contacted') })),
    ).toBeTruthy();
  });

  it('asks for the contact result before any evidence', async () => {
    await show(<CallsScreen />);
    await drifting();
    await press(t('gymCallsLog'));
    await radio(t('gymCallsEvidence_alarm_member'));
    expect(screen.getByText(t('gymCallsContactFirst'))).toBeTruthy();
    expect(checked(t('gymCallsEvidence_unknown'))).toBe(true);
  });

  it('puts contradicted evidence back to Unknown and carries nothing to the next member', async () => {
    await show(<CallsScreen />);
    await drifting();
    await press(t('gymCallsLog'));
    await radio(t('gymCallsDisp_contacted'));
    await radio(t('gymCallsEvidence_alarm_member'));
    await radio(t('gymCallsDisp_plans_to_return'));
    expect(checked(t('gymCallsEvidence_unknown'))).toBe(true);
    expect(screen.getByText(t('gymCallsRefusal_contradiction'))).toBeTruthy();
    await radio(t('gymCallsEvidence_absence_member'));
    await press(t('gymCallsSheetClose'));
    await press(t('gymCallsLog'), 1);
    expect(checked(t('gymCallsEvidence_unknown'))).toBe(true);
    expect(checked(t('gymCallsDisp_plans_to_return'))).toBe(false);
  });

  it('does not claim full capture once a day of the period is no longer marked complete', async () => {
    mockCalls = fixture({ absenceHigh: [alert({ coverageGaps: ['2026-12-18'] })], absenceLow: [] });
    await show(<CallsScreen />);
    await drifting();
    expect(screen.queryByText(t('gymCallsReason_capture_complete'), { exact: false })).toBeNull();
    expect(screen.getByText(t('gymCallsReason_prior_visits_ok'), { exact: false })).toBeTruthy();
  });

  it.each(schemes)(
    'draws the drifting list and the sheet at 200 percent text (%s)',
    async (scheme) => {
      await renderKit(<CallsScreen />, { scheme, fontScale: 2, reduced: true });
      await act(async () => {});
      await drifting();
      await press(t('gymCallsLog'));
      const words = screen
        .UNSAFE_getAllByType(RNText)
        .filter((node) => StyleSheet.flatten(node.props.style)?.fontFamily !== iconFontFile);
      for (const node of words) {
        expect(node.props.numberOfLines).toBeUndefined();
        expect(StyleSheet.flatten(node.props.style)?.height).toBeUndefined();
      }
      expect(screen.getByRole('button', { name: t('gymCallsSave') })).toBeTruthy();
    },
  );
});
