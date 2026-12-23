import { answer, gymState, mockRpc, reset, sent, settle, show } from './harness';
import { fireEvent, screen } from '@testing-library/react-native';
import { formatDate, t, tf } from '@/lib/i18n';
import { schemes, words } from '@/ui/__tests__/kit-harness';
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

  it('sends the day after the typed last day, because the end date is exclusive', async () => {
    answer({ ...reads(), gym_challenge_command_v1: created });
    await show(<StaffChallengesScreen />);
    await press(t('chlNew'));
    fireEvent.press(screen.getByRole('checkbox', { name: t('chlTitleWinter') }));
    fireEvent.press(screen.getByRole('radio', { name: t('chlDatesCustom') }));
    fireEvent.changeText(screen.getByLabelText(t('chlFirstDay')), '2026-12-28');
    fireEvent.changeText(screen.getByLabelText(t('chlLastDay')), '2027-01-31');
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
    ['2026-02-30', '2026-03-10', '5', 'chlErrDates'],
    ['2026-12-01', '2027-04-01', '12', 'chlErrDates'],
    ['2026-12-28', '2026-12-31', '5', 'chlErrTarget'],
    ['2026-12-28', '2027-01-31', '0', 'chlErrTarget'],
  ] as const)(
    'refuses %s to %s with target %s before sending',
    async (first, last, target, key) => {
      answer(reads());
      await show(<StaffChallengesScreen />);
      await press(t('chlNew'));
      fireEvent.press(screen.getByRole('radio', { name: t('chlDatesCustom') }));
      fireEvent.changeText(screen.getByLabelText(t('chlFirstDay')), first);
      fireEvent.changeText(screen.getByLabelText(t('chlLastDay')), last);
      fireEvent.changeText(screen.getByLabelText(t('chlTargetLabel')), target);
      await press(t('chlCreate'));
      expect(screen.getByText(t(key))).toBeTruthy();
      expect(sent('gym_challenge_command_v1')).toEqual([]);
    },
  );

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
