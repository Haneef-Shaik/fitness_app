import { account, answer, gymState, mockRpc, reset, sent, settle, show } from './harness';
import { fireEvent, screen } from '@testing-library/react-native';
import { formatDate, t, tf } from '@/lib/i18n';
import { flat, schemes, words } from '@/ui/__tests__/kit-harness';
import { MemberChallengeScreen } from '../MemberChallengeScreen';
import {
  CHALLENGE,
  MEMBER,
  OTHER,
  OTHER_CHALLENGE,
  challenge,
  enrolled,
  list,
  listed,
  staffStandings,
  standings,
  streak,
} from './fixtures';

// N-07 (G22.app; PRD 17, AC25): the member's challenge and standing. Names are the server's masked ones; a member who has not
// opted in sees totals only; leaving removes the standing and the share action at once. The private streak needs no challenge.

beforeEach(() => {
  reset();
  jest.useFakeTimers({
    now: new Date('2026-12-23T06:00:00Z'),
    doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'],
  });
});
afterEach(() => jest.useRealTimers());

const joined = () => ({
  gym_challenges_v1: list([listed({}, enrolled)]),
  gym_challenge_standings_v1: standings(),
  gym_my_streak_v1: streak(),
});
const notJoined = () => ({
  gym_challenges_v1: list([listed({}, { enrolled: false, joinedAt: null, alias: null })]),
  gym_my_streak_v1: streak(),
});
const press = async (label: string) => {
  fireEvent.press(screen.getByRole('button', { name: label }));
  await settle();
  await settle();
};

describe.each(['en', 'hi'] as const)('N-07 in %s', (locale) => {
  describe.each(schemes)('%s theme', (scheme) => {
    it('shows my standing, the podium and the board with masked names only', async () => {
      answer(joined());
      await show(<MemberChallengeScreen />, { scheme, locale });
      expect(screen.getByRole('header', { name: t('chlTitle') })).toBeTruthy();
      expect(screen.getByText(t('chlTitleMonthly'))).toBeTruthy();
      for (const name of ['Rahul S.', 'Asha V.', 'Night Owl', t('chlNameFallback')])
        expect(screen.getAllByText(name).length).toBeGreaterThan(0);
      expect(screen.getByText(tf('chlToFinish', { count: 3 }))).toBeTruthy();
      expect(screen.getByText(t('chlRule'))).toBeTruthy();
      // The server's words only: never the account's full name, on any part of the screen.
      expect(words().join(' ')).not.toContain(account.displayName);
    });
  });
});

describe('N-07 podium', () => {
  it.each(schemes)('draws only You in the accent (%s)', async (scheme) => {
    answer(joined());
    const { theme } = await show(<MemberChallengeScreen />, { scheme });
    const fill = (rank: number) =>
      flat(screen.getByTestId(`podium-${rank}`).props.style).backgroundColor;
    expect(fill(2)).toBe(theme.colors.primaryContainer);
    expect(fill(1)).not.toBe(theme.colors.primaryContainer);
    expect(fill(3)).not.toBe(theme.colors.primaryContainer);
  });

  it('works with a single participant', async () => {
    const only = standings({
      summary: { participants: 1, countedVisits: 0, reachedTarget: 0 },
      rows: [{ rank: 1, displayName: 'Asha V.', count: 0, isYou: true }],
      you: { rank: 1, displayName: 'Asha V.', count: 0, reachedAt: null, adjustments: [] },
    });
    answer({ ...joined(), gym_challenge_standings_v1: only });
    await show(<MemberChallengeScreen />);
    expect(screen.getByTestId('podium-1')).toBeTruthy();
    expect(screen.queryByTestId('podium-2')).toBeNull();
    expect(screen.getByText(tf('chlToFinish', { count: 12 }))).toBeTruthy();
  });

  it('says the target is reached, never a negative number to finish', async () => {
    const done = standings({
      you: { rank: 1, displayName: 'Asha V.', count: 14, reachedAt: null, adjustments: [] },
    });
    answer({ ...joined(), gym_challenge_standings_v1: done });
    await show(<MemberChallengeScreen />);
    expect(screen.getByText(t('chlReached'))).toBeTruthy();
  });
});

describe('N-07 dates', () => {
  it('shows the last day of an end-exclusive challenge', async () => {
    answer(joined());
    await show(<MemberChallengeScreen />);
    const range = tf('chlDates', {
      first: formatDate('2026-12-01'),
      last: formatDate('2026-12-31'),
    });
    expect(screen.getByText(range)).toBeTruthy();
    expect(screen.getByText(tf('chlDaysLeft', { count: 9 }))).toBeTruthy();
  });

  it('says when a challenge has not started', async () => {
    const next = listed(
      { startsOn: '2027-01-01', endsOn: '2027-02-01' },
      {
        enrolled: false,
        joinedAt: null,
        alias: null,
      },
    );
    answer({ ...notJoined(), gym_challenges_v1: list([next]) });
    await show(<MemberChallengeScreen />);
    expect(screen.getByText(tf('chlStarts', { date: formatDate('2027-01-01') }))).toBeTruthy();
    expect(screen.getByRole('button', { name: t('chlJoin') })).toBeTruthy();
  });

  it('a closed challenge offers no join, and still offers leaving', async () => {
    const closed = { status: 'closed', closedAt: '2026-12-20T00:00:00+00:00' };
    answer({
      ...joined(),
      gym_challenges_v1: list([listed(closed, enrolled)]),
      gym_challenge_standings_v1: standings({ challenge: challenge(closed) }),
    });
    await show(<MemberChallengeScreen />);
    expect(screen.getByText(t('chlEnded'))).toBeTruthy();
    expect(screen.queryByRole('button', { name: t('chlJoin') })).toBeNull();
    expect(screen.getByRole('button', { name: t('chlLeave') })).toBeTruthy();
  });

  it('prefers the challenge I am in, and lets me look at another', async () => {
    const other = listed(
      { id: OTHER_CHALLENGE, title: 'winter' },
      { ...enrolled, enrolled: false, joinedAt: null },
    );
    answer({ ...joined(), gym_challenges_v1: list([other, listed({}, enrolled)]) });
    await show(<MemberChallengeScreen />);
    expect(screen.getByText(tf('chlToFinish', { count: 3 }))).toBeTruthy();
    fireEvent.press(screen.getByRole('checkbox', { name: t('chlTitleWinter') }));
    await settle();
    expect(screen.queryByText('Rahul S.')).toBeNull();
    expect(screen.getByRole('button', { name: t('chlJoin') })).toBeTruthy();
  });

  it('says there is no challenge, and still shows the private streak', async () => {
    answer({ ...notJoined(), gym_challenges_v1: list([]) });
    await show(<MemberChallengeScreen />);
    expect(screen.getByText(t('chlNoneTitle'))).toBeTruthy();
    expect(screen.getByTestId('streak-weeks')).toHaveTextContent('5');
  });
});

describe('N-07 opting in and out', () => {
  it('shows totals only, no names and no share, before opting in', async () => {
    answer(notJoined());
    await show(<MemberChallengeScreen />);
    expect(screen.getByText(tf('chlSummary', { people: 4, visits: 27 }))).toBeTruthy();
    expect(screen.queryByText('Rahul S.')).toBeNull();
    expect(screen.queryByRole('button', { name: t('chlShare') })).toBeNull();
    expect(mockRpc.mock.calls.map(([name]) => name)).not.toContain('gym_challenge_standings_v1');
  });

  it('previews the masked name, then joins with the notice version and the nickname', async () => {
    answer({
      ...notJoined(),
      gym_challenge_member_v1: {
        challengeId: CHALLENGE,
        enrolled: true,
        joinedAt: '2026-12-23T06:00:00+00:00',
        alias: 'Night Owl',
      },
    });
    await show(<MemberChallengeScreen />);
    await press(t('chlJoin'));
    expect(screen.getByText(tf('chlJoinPreview', { name: 'Asha V.' }))).toBeTruthy();
    expect(screen.getByText(t('chlJoinNotice'))).toBeTruthy();
    fireEvent.changeText(screen.getByLabelText(t('chlAliasLabel')), 'Night Owl');
    expect(screen.getByText(tf('chlJoinPreview', { name: 'Night Owl' }))).toBeTruthy();
    await press(t('chlJoinConfirm'));
    expect(sent('gym_challenge_member_v1')).toEqual([
      expect.objectContaining({
        kind: 'challenge.join',
        payload: {
          challengeId: CHALLENGE,
          noticeVersion: 'development-notice:v1',
          alias: 'Night Owl',
        },
      }),
    ]);
  });

  it('refuses a nickname that is a number or an address before sending anything', async () => {
    answer(notJoined());
    await show(<MemberChallengeScreen />);
    await press(t('chlJoin'));
    fireEvent.changeText(screen.getByLabelText(t('chlAliasLabel')), '9876543210');
    expect(screen.getByText(t('chlErrAlias'))).toBeTruthy();
    expect(screen.getByRole('button', { name: t('chlJoinConfirm') })).toBeDisabled();
    expect(sent('gym_challenge_member_v1')).toEqual([]);
  });

  it('leaves only after confirming, and drops the board and the share action at once', async () => {
    let left = false;
    answer({
      gym_challenges_v1: () => (left ? new Promise(() => {}) : list([listed({}, enrolled)])),
      gym_challenge_standings_v1: standings(),
      gym_my_streak_v1: streak(),
      gym_challenge_member_v1: () => {
        left = true;
        return { challengeId: CHALLENGE, enrolled: false };
      },
    });
    await show(<MemberChallengeScreen />);
    expect(screen.getByRole('button', { name: t('chlShare') })).toBeTruthy();
    await press(t('chlLeave'));
    expect(sent('gym_challenge_member_v1')).toEqual([]);
    await press(t('chlLeaveConfirm'));
    expect(sent('gym_challenge_member_v1')).toEqual([
      expect.objectContaining({ kind: 'challenge.leave', payload: { challengeId: CHALLENGE } }),
    ]);
    expect(screen.queryByText('Rahul S.')).toBeNull();
    expect(screen.queryByRole('button', { name: t('chlShare') })).toBeNull();
  });

  it('repeats a command with the same id after no answer, and a new id after a refusal', async () => {
    const answers = [
      { refused: { message: 'TypeError: Network request failed', code: '' } },
      { refused: { message: 'minor', code: 'PT422', hint: 'not_adult' } },
      {
        challengeId: CHALLENGE,
        enrolled: true,
        joinedAt: '2026-12-23T06:00:00+00:00',
        alias: null,
      },
    ];
    answer({ ...notJoined(), gym_challenge_member_v1: () => answers.shift() });
    await show(<MemberChallengeScreen />);
    await press(t('chlJoin'));
    await press(t('chlJoinConfirm'));
    expect(screen.getByText(t('ownErrOffline'))).toBeTruthy();
    await press(t('chlJoinConfirm'));
    expect(screen.getByText(t('chlErrNotAdult'))).toBeTruthy();
    await press(t('chlJoinConfirm'));
    const ids = sent('gym_challenge_member_v1').map((command) => command.id);
    expect(ids[1]).toBe(ids[0]);
    expect(ids[2]).not.toBe(ids[1]);
  });

  it.each([
    ['not_adult', 'chlErrNotAdult'],
    ['archived', 'chlErrArchived'],
    ['alias_invalid', 'chlErrAlias'],
  ] as const)('says why the gym refused: %s', async (hint, key) => {
    answer({
      ...notJoined(),
      gym_challenge_member_v1: { refused: { message: 'secret server words', code: 'PT422', hint } },
    });
    await show(<MemberChallengeScreen />);
    await press(t('chlJoin'));
    await press(t('chlJoinConfirm'));
    expect(screen.getByText(t(key))).toBeTruthy();
    expect(screen.queryByText(/secret server words/)).toBeNull();
  });

  it('says why a visit stopped counting', async () => {
    const adjusted = standings({
      you: {
        rank: 2,
        displayName: 'Asha V.',
        count: 9,
        reachedAt: null,
        adjustments: [{ localDate: '2026-12-11', cause: 'backdated_freeze', reasons: ['frozen'] }],
      },
    });
    answer({ ...joined(), gym_challenge_standings_v1: adjusted });
    await show(<MemberChallengeScreen />);
    expect(
      screen.getByText(
        tf('chlAdjusted', {
          date: formatDate('2026-12-11'),
          cause: t('visitCauseBackdatedFreeze'),
        }),
      ),
    ).toBeTruthy();
  });

  it('an owner who is also a member sees no ids or visit times on their own screen', async () => {
    gymState.role = 'owner';
    answer({
      gym_challenges_v1: list([listed({}, enrolled)], 'staff'),
      gym_challenge_standings_v1: staffStandings({
        you: { rank: 2, displayName: 'Asha V.', count: 9, reachedAt: null, adjustments: [] },
      }),
      gym_my_streak_v1: streak(),
    });
    await show(<MemberChallengeScreen />);
    const drawn = words().join(' ');
    expect(drawn).toContain('Rahul S.');
    expect(drawn).not.toContain(OTHER);
    expect(drawn).not.toContain(MEMBER);
    expect(drawn).not.toContain(formatDate('2026-12-21'));
    const spoken = screen.UNSAFE_root.findAll((n) => typeof n.props.accessibilityLabel === 'string')
      .map((n) => n.props.accessibilityLabel as string)
      .join(' ');
    expect(spoken).not.toContain(OTHER);
    expect(spoken).not.toContain(formatDate('2026-12-21'));
  });

  it('an owner who has not opted in sees no rows on their own screen', async () => {
    gymState.role = 'owner';
    answer({
      gym_challenges_v1: list(
        [listed({}, { enrolled: false, joinedAt: null, alias: null })],
        'staff',
      ),
      gym_my_streak_v1: streak(),
    });
    await show(<MemberChallengeScreen />);
    expect(screen.queryByText('Rahul S.')).toBeNull();
  });

  it('shows a failed read with a way to try again', async () => {
    let fail = true;
    answer({
      gym_challenges_v1: () =>
        fail ? { refused: { message: 'boom', code: 'XX000' } } : list([listed({}, enrolled)]),
      gym_challenge_standings_v1: standings(),
      gym_my_streak_v1: streak(),
    });
    await show(<MemberChallengeScreen />);
    fail = false;
    await press(t('tryAgain'));
    expect(screen.getByText('Rahul S.')).toBeTruthy();
  });
});

describe('N-07 private streak (PRD 17, AC39)', () => {
  it.each(['en', 'hi'] as const)('labels the current week as partial (%s)', async (locale) => {
    answer(notJoined());
    await show(<MemberChallengeScreen />, { locale });
    expect(screen.getByText(t('chlStreakPrivate'))).toBeTruthy();
    expect(screen.getByText(tf('chlStreakCurrent', { count: 2, target: 3 }))).toBeTruthy();
    expect(screen.getByText(t('chlStreakCounts'))).toBeTruthy();
    expect(
      screen.getByLabelText(tf('chlStreakFrozenWeek', { date: formatDate('2026-11-30') })),
    ).toBeTruthy();
  });

  it('uses the month’s freeze only after confirming, for the week the server offered', async () => {
    answer({
      ...notJoined(),
      gym_challenge_member_v1: { weekStart: '2026-12-14', status: 'frozen' },
    });
    await show(<MemberChallengeScreen />);
    await press(t('chlStreakFreeze'));
    expect(sent('gym_challenge_member_v1')).toEqual([]);
    await press(t('chlStreakFreezeConfirm'));
    expect(sent('gym_challenge_member_v1')).toEqual([
      expect.objectContaining({ kind: 'streak.freeze', payload: { weekStart: '2026-12-14' } }),
    ]);
  });

  it('offers no freeze when the server names no week', async () => {
    answer({ ...notJoined(), gym_my_streak_v1: streak({ freezeWeek: null }) });
    await show(<MemberChallengeScreen />);
    expect(screen.queryByRole('button', { name: t('chlStreakFreeze') })).toBeNull();
  });

  it('a streak not started says how to start one, with no zero, no row of missed weeks and no freeze', async () => {
    const recent = ['2026-12-14', '2026-12-07'].map((weekStart) => ({
      weekStart,
      eligibleDays: 0,
      status: 'missed',
    }));
    answer({ ...notJoined(), gym_my_streak_v1: streak({ weeks: 0, recent }) });
    await show(<MemberChallengeScreen />);
    expect(screen.getByText(tf('chlStreakStart', { target: 3 }))).toBeTruthy();
    expect(screen.getByText(tf('chlStreakCurrent', { count: 2, target: 3 }))).toBeTruthy();
    expect(screen.getByText(t('chlStreakCounts'))).toBeTruthy();
    expect(screen.queryByTestId('streak-weeks')).toBeNull();
    expect(screen.queryByText(t('chlStreakRecent'))).toBeNull();
    expect(screen.queryByRole('button', { name: t('chlStreakFreeze') })).toBeNull();
  });

  it('a first week already met says the streak starts when the week ends, not that three days are still needed', async () => {
    const base = streak({ weeks: 0, recent: [] });
    answer({
      ...notJoined(),
      gym_my_streak_v1: {
        ...base,
        streak: { ...base.streak, current: { ...base.streak.current, eligibleDays: 3 } },
      },
    });
    await show(<MemberChallengeScreen />);
    expect(
      screen.getByText('You came 3 days this week. Your streak starts when the week ends.'),
    ).toBeTruthy();
    expect(screen.queryByText(tf('chlStreakStart', { target: 3 }))).toBeNull();
  });

  it('can be turned off and on again', async () => {
    let hidden = false;
    answer({
      ...notJoined(),
      gym_my_streak_v1: () => (hidden ? { hidden: true, streak: null } : streak()),
      gym_challenge_member_v1: (args: Record<string, unknown>) => {
        hidden = (args.p_command as { payload: { hidden: boolean } }).payload.hidden;
        return { hidden };
      },
    });
    await show(<MemberChallengeScreen />);
    await press(t('chlStreakHide'));
    expect(screen.queryByTestId('streak-weeks')).toBeNull();
    await press(t('chlStreakShow'));
    expect(screen.getByTestId('streak-weeks')).toBeTruthy();
  });
});

describe('N-07 edges', () => {
  it('lists every place as a row at large text, with no stepped podium', async () => {
    answer(joined());
    await show(<MemberChallengeScreen />, { fontScale: 2 });
    expect(screen.queryByTestId('podium-1')).toBeNull();
    for (const rank of [1, 2, 3, 4]) expect(screen.getByTestId(`row-${rank}`)).toBeTruthy();
  });

  it('counts the days left from the gym’s date, past its midnight', async () => {
    jest.setSystemTime(new Date('2026-12-23T19:00:00Z'));
    answer(joined());
    await show(<MemberChallengeScreen />);
    expect(screen.getByText(tf('chlDaysLeft', { count: 8 }))).toBeTruthy();
  });

  it('opens the challenge running now, not the next one', async () => {
    const next = listed(
      { id: OTHER_CHALLENGE, startsOn: '2027-01-01', endsOn: '2027-02-01' },
      enrolled,
    );
    answer({ ...joined(), gym_challenges_v1: list([next, listed({}, enrolled)]) });
    await show(<MemberChallengeScreen />);
    expect(screen.getByText(tf('chlDaysLeft', { count: 9 }))).toBeTruthy();
    // Two monthly challenges: each chip says which one it is.
    expect(
      screen.getByRole('checkbox', {
        name: `${t('chlTitleMonthly')} · ${formatDate('2027-01-01')}`,
      }),
    ).toBeTruthy();
  });

  it('reads again when joining says I am already in (an answer lost earlier)', async () => {
    let inside = false;
    answer({
      gym_challenges_v1: () =>
        list([listed({}, inside ? enrolled : { enrolled: false, joinedAt: null, alias: null })]),
      gym_challenge_standings_v1: standings(),
      gym_my_streak_v1: streak(),
      gym_challenge_member_v1: () => {
        inside = true;
        return { refused: { message: 'x', code: 'PT422', hint: 'already_enrolled' } };
      },
    });
    await show(<MemberChallengeScreen />);
    await press(t('chlJoin'));
    await press(t('chlJoinConfirm'));
    expect(screen.getByText('Rahul S.')).toBeTruthy();
    expect(screen.getByRole('button', { name: t('chlLeave') })).toBeTruthy();
  });

  it('sends one command for two quick presses', async () => {
    answer({ ...notJoined(), gym_challenge_member_v1: () => new Promise(() => {}) });
    await show(<MemberChallengeScreen />);
    await press(t('chlJoin'));
    const join = screen.getByRole('button', { name: t('chlJoinConfirm') });
    fireEvent.press(join);
    fireEvent.press(join);
    await settle();
    expect(sent('gym_challenge_member_v1')).toHaveLength(1);
  });

  it('stays in when leaving is cancelled', async () => {
    answer(joined());
    await show(<MemberChallengeScreen />);
    await press(t('chlLeave'));
    await press(t('chlStay'));
    expect(sent('gym_challenge_member_v1')).toEqual([]);
  });

  it('explains an opt-in that is not on the board', async () => {
    answer({ ...joined(), gym_challenge_standings_v1: standings({ you: null, rows: [] }) });
    await show(<MemberChallengeScreen />);
    expect(screen.getByText(t('chlNotListed'))).toBeTruthy();
    expect(screen.queryByRole('button', { name: t('chlShare') })).toBeNull();
  });

  it('offers no streak share before the first week', async () => {
    answer({ ...notJoined(), gym_my_streak_v1: streak({ weeks: 0 }) });
    await show(<MemberChallengeScreen />);
    expect(screen.queryByRole('button', { name: t('chlStreakShare') })).toBeNull();
  });

  it.each(['gym_challenge_standings_v1', 'gym_my_streak_v1'])(
    'shows a failed %s read with a way to try again',
    async (rpc) => {
      answer({ ...joined(), [rpc]: { refused: { message: 'boom', code: 'XX000' } } });
      await show(<MemberChallengeScreen />);
      expect(screen.getByRole('button', { name: t('tryAgain') })).toBeTruthy();
    },
  );
});

describe('N-07 after the challenge closed under me', () => {
  it('reads again and takes Join away', async () => {
    let closed = false;
    const out = { enrolled: false, joinedAt: null, alias: null };
    const ended = { status: 'closed', closedAt: '2026-12-23T05:00:00+00:00' };
    answer({
      ...notJoined(),
      gym_challenges_v1: () => list([listed(closed ? ended : {}, out)]),
      gym_challenge_member_v1: () => {
        closed = true;
        return { refused: { message: 'x', code: 'PT422', hint: 'challenge_closed' } };
      },
    });
    await show(<MemberChallengeScreen />);
    await press(t('chlJoin'));
    await press(t('chlJoinConfirm'));
    expect(screen.getByText(t('chlEnded'))).toBeTruthy();
    expect(screen.queryByRole('button', { name: t('chlJoin') })).toBeNull();
    expect(screen.queryByRole('button', { name: t('chlJoinConfirm') })).toBeNull();
  });
});

describe.each(['en', 'hi'] as const)('N-07 at a count of one (%s)', (locale) => {
  it('speaks of one week in the singular', async () => {
    answer({ ...notJoined(), gym_my_streak_v1: streak({ weeks: 1 }) });
    await show(<MemberChallengeScreen />, { locale });
    expect(screen.getByText(t('chlStreakWeeksOne'))).toBeTruthy();
    expect(screen.queryByText(t('chlStreakWeeks'))).toBeNull();
  });
});
