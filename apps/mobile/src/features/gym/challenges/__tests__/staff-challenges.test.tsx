import { answer, gymState, mockRpc, reset, sent, settle, show } from './harness';
import { fireEvent, screen } from '@testing-library/react-native';
import { formatDate, t, tf } from '@/lib/i18n';
import { schemes, words } from '@/ui/__tests__/kit-harness';
import { challengePayload } from '../NewChallengeForm';
import { StaffChallengesScreen } from '../StaffChallengesScreen';
import { CHALLENGE, MEMBER, list, listed, staffStandings } from './fixtures';

// O-18 (G22.app): the owner or a manager sets up and closes attendance challenges and reads the masked standings. Nothing
// here enrols a member or gives a point, and a last day typed by a person is sent as the server's end-exclusive date.

beforeEach(() => {
  reset();
  gymState.role = 'owner';
  jest.useFakeTimers({
    now: new Date('2026-12-23T06:00:00Z'),
    doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'],
  });
});
afterEach(() => jest.useRealTimers());

const reads = () => ({
  gym_challenges_v1: list([listed()], 'staff'),
  gym_challenge_standings_v1: staffStandings(),
});
const press = async (label: string) => {
  fireEvent.press(screen.getByRole('button', { name: label }));
  await settle();
  await settle();
};
const created = {
  challengeId: CHALLENGE,
  title: 'monthly',
  startsOn: '2026-12-01',
  endsOn: '2027-01-01',
  target: 12,
};

describe.each(['en', 'hi'] as const)('O-18 in %s', (locale) => {
  describe.each(schemes)('%s theme', (scheme) => {
    it('lists challenges and shows standings with masked names', async () => {
      answer(reads());
      await show(<StaffChallengesScreen />, { scheme, locale });
      expect(screen.getByRole('header', { name: t('chlStaffTitle') })).toBeTruthy();
      expect(screen.getByText(t('chlTitleMonthly'))).toBeTruthy();
      expect(
        screen.getByText(
          tf('chlDates', { first: formatDate('2026-12-01'), last: formatDate('2026-12-31') }),
        ),
      ).toBeTruthy();
      expect(screen.queryByText('Rahul S.')).toBeNull();
      await press(t('chlStandingsShow'));
      expect(screen.getByText('Rahul S.')).toBeTruthy();
      expect(screen.getByText('Asha V.')).toBeTruthy();
      expect(words().join(' ')).not.toContain(MEMBER);
    });
  });
});

/** Chooses a day on the calendar of a date field, `months` pages after the one it opens on. */
function pickDay(field: 'chlFirstDay' | 'chlLastDay', day: string, months = 0) {
  fireEvent.press(screen.getByLabelText(new RegExp(`^${t(field)}, `)));
  for (let i = 0; i < months; i += 1) fireEvent.press(screen.getByLabelText(t('dateNextMonth')));
  fireEvent.press(screen.getByLabelText(day));
}

describe('O-18 set up', () => {
  it('creates this month’s challenge with no dates, so the gym’s own month is used', async () => {
    answer({ ...reads(), gym_challenge_command_v1: created });
    await show(<StaffChallengesScreen />);
    await press(t('chlNew'));
    await press(t('chlCreate'));
    expect(sent('gym_challenge_command_v1')).toEqual([
      expect.objectContaining({
        kind: 'challenge.create',
        payload: { challengeId: expect.any(String), title: 'monthly', target: 12 },
      }),
    ]);
  });

  it('sends the day after the chosen last day, because the end date is exclusive', async () => {
    answer({ ...reads(), gym_challenge_command_v1: created });
    await show(<StaffChallengesScreen />);
    await press(t('chlNew'));
    fireEvent.press(screen.getByRole('checkbox', { name: t('chlTitleWinter') }));
    fireEvent.press(screen.getByRole('radio', { name: t('chlDatesCustom') }));
    pickDay('chlFirstDay', '28 December 2026');
    pickDay('chlLastDay', '31 January 2027');
    fireEvent.changeText(screen.getByLabelText(t('chlTargetLabel')), '20');
    await press(t('chlCreate'));
    expect(sent('gym_challenge_command_v1')[0]!.payload).toEqual({
      challengeId: expect.any(String),
      title: 'winter',
      startsOn: '2026-12-28',
      endsOn: '2027-02-01',
      target: 20,
    });
  });

  it.each([
    ['2026-12-28', '2026-12-27', '12', 'chlErrDates'],
    ['2027-02-30', '2027-03-10', '5', 'chlErrDates'],
    ['2026-11-01', '2026-11-30', '5', 'chlErrDates'],
    ['2027-01-01', '2027-04-03', '5', 'chlErrDates'],
    ['2026-12-01', '2027-04-01', '12', 'chlErrDates'],
    ['2026-12-28', '2026-12-31', '5', 'chlErrTarget'],
    ['2026-12-28', '2027-01-31', '0', 'chlErrTarget'],
  ] as const)('refuses %s to %s with target %s before sending', (first, last, target, refusal) => {
    const draft = { title: 'monthly', custom: true, first, last, target } as const;
    expect(challengePayload(draft, CHALLENGE, '2026-12-23')).toEqual({ refusal });
  });

  it('starts from today, and the last day follows the first when that moves past it', async () => {
    answer({ ...reads(), gym_challenge_command_v1: created });
    await show(<StaffChallengesScreen />);
    await press(t('chlNew'));
    fireEvent.press(screen.getByRole('radio', { name: t('chlDatesCustom') }));
    pickDay('chlFirstDay', '28 February 2027', 2);
    fireEvent.changeText(screen.getByLabelText(t('chlTargetLabel')), '1');
    await press(t('chlCreate'));
    expect(sent('gym_challenge_command_v1')[0]!.payload).toMatchObject({
      startsOn: '2027-02-28',
      endsOn: '2027-03-01',
    });
  });

  it('offers no first day from which every last day would be too late', async () => {
    answer(reads());
    await show(<StaffChallengesScreen />);
    await press(t('chlNew'));
    fireEvent.press(screen.getByRole('radio', { name: t('chlDatesCustom') }));
    fireEvent.press(screen.getByLabelText(new RegExp(`^${t('chlFirstDay')}, `)));
    for (let i = 0; i < 3; i += 1) fireEvent.press(screen.getByLabelText(t('datePreviousMonth')));
    // 92 days that end today, 23 December, start on 23 September.
    expect(screen.getByLabelText('22 September 2026')).toBeDisabled();
    expect(screen.getByLabelText('23 September 2026')).toBeEnabled();
  });

  it('says why the gym refused a challenge', async () => {
    answer({
      ...reads(),
      gym_challenge_command_v1: {
        refused: { message: 'x', code: 'PT422', hint: 'too_many_challenges' },
      },
    });
    await show(<StaffChallengesScreen />);
    await press(t('chlNew'));
    await press(t('chlCreate'));
    expect(screen.getByText(t('chlErrTooMany'))).toBeTruthy();
  });

  it('closes a challenge only after confirming', async () => {
    answer({
      ...reads(),
      gym_challenge_command_v1: { challengeId: CHALLENGE, closedAt: '2026-12-23T06:00:00+00:00' },
    });
    await show(<StaffChallengesScreen />);
    await press(t('chlClose'));
    expect(sent('gym_challenge_command_v1')).toEqual([]);
    await press(t('chlCloseConfirm'));
    expect(sent('gym_challenge_command_v1')).toEqual([
      expect.objectContaining({ kind: 'challenge.close', payload: { challengeId: CHALLENGE } }),
    ]);
  });

  it('offers no close on a closed challenge, and says when there is none at all', async () => {
    answer({
      gym_challenges_v1: list(
        [listed({ status: 'closed', closedAt: '2026-12-02T00:00:00+00:00' })],
        'staff',
      ),
    });
    const view = await show(<StaffChallengesScreen />);
    expect(screen.queryByRole('button', { name: t('chlClose') })).toBeNull();
    view.unmount();
    mockRpc.mockReset();
    answer({ gym_challenges_v1: list([], 'staff') });
    await show(<StaffChallengesScreen />);
    expect(screen.getByText(t('chlStaffNone'))).toBeTruthy();
  });
});

describe('O-18 edges', () => {
  it('accepts exactly 92 days', async () => {
    answer({ ...reads(), gym_challenge_command_v1: created });
    await show(<StaffChallengesScreen />);
    await press(t('chlNew'));
    fireEvent.press(screen.getByRole('radio', { name: t('chlDatesCustom') }));
    pickDay('chlFirstDay', '1 January 2027', 1);
    pickDay('chlLastDay', '2 April 2027', 3);
    await press(t('chlCreate'));
    expect(sent('gym_challenge_command_v1')[0]!.payload).toMatchObject({ endsOn: '2027-04-03' });
  });

  it('takes this month from the gym’s date, past its midnight', async () => {
    // 19:00Z on 31 Jan is 1 Feb in Kolkata: February has 28 days, so a target of 29 is too many.
    jest.setSystemTime(new Date('2027-01-31T19:00:00Z'));
    answer(reads());
    await show(<StaffChallengesScreen />);
    await press(t('chlNew'));
    fireEvent.changeText(screen.getByLabelText(t('chlTargetLabel')), '29');
    await press(t('chlCreate'));
    expect(screen.getByText(t('chlErrTarget'))).toBeTruthy();
    expect(sent('gym_challenge_command_v1')).toEqual([]);
  });

  it('reads the list again when an earlier send turns out to have landed', async () => {
    let landed = false;
    answer({
      gym_challenges_v1: () => list(landed ? [listed()] : [], 'staff'),
      gym_challenge_command_v1: () => {
        landed = true;
        return { refused: { message: 'x', code: 'PT422', hint: 'challenge_exists' } };
      },
    });
    await show(<StaffChallengesScreen />);
    await press(t('chlNew'));
    await press(t('chlCreate'));
    expect(screen.getByRole('header', { name: t('chlTitleMonthly') })).toBeTruthy();
    expect(screen.queryByRole('button', { name: t('chlCreate') })).toBeNull();
    // Not closed as if this send had worked: a target changed since the first try was not saved.
    expect(screen.getByText(t('deskSavedBefore'))).toBeTruthy();
    await press(t('chlSavedSee'));
    expect(screen.queryByText(t('deskSavedBefore'))).toBeNull();
  });

  it('asks for the same challenge again after a lost answer, even from a form opened anew', async () => {
    answer({
      ...reads(),
      gym_challenge_command_v1: () => {
        throw new TypeError('Network request failed');
      },
    });
    await show(<StaffChallengesScreen />);
    await press(t('chlNew'));
    await press(t('chlCreate'));
    await press(t('chlCancel'));
    await press(t('chlNew'));
    await press(t('chlCreate'));
    const ids = sent('gym_challenge_command_v1').map((command) => command.payload.challengeId);
    expect(ids).toHaveLength(2);
    expect(ids[1]).toBe(ids[0]);
  });

  it('keeps a challenge open when closing is cancelled', async () => {
    answer(reads());
    await show(<StaffChallengesScreen />);
    await press(t('chlClose'));
    await press(t('chlKeepOpen'));
    expect(sent('gym_challenge_command_v1')).toEqual([]);
  });

  it('says when nobody has joined, and shows failed reads with a way to try again', async () => {
    answer({ ...reads(), gym_challenge_standings_v1: staffStandings({ rows: [] }) });
    const view = await show(<StaffChallengesScreen />);
    await press(t('chlStandingsShow'));
    expect(screen.getByText(t('chlStandingsNone'))).toBeTruthy();
    view.unmount();
    answer({
      ...reads(),
      gym_challenge_standings_v1: { refused: { message: 'boom', code: 'XX000' } },
    });
    const second = await show(<StaffChallengesScreen />);
    await press(t('chlStandingsShow'));
    expect(screen.getByRole('button', { name: t('tryAgain') })).toBeTruthy();
    second.unmount();
    answer({ gym_challenges_v1: { refused: { message: 'boom', code: 'XX000' } } });
    await show(<StaffChallengesScreen />);
    expect(screen.getByRole('button', { name: t('tryAgain') })).toBeTruthy();
  });
});
