import {
  account,
  answer,
  gymState,
  mockShareAsync,
  removed,
  reset,
  settle,
  sharing,
  show,
  svgState,
  written,
} from './harness';
import { Share } from 'react-native';
import { fireEvent, screen } from '@testing-library/react-native';
import { setCurrentLocale, t, tf } from '@/lib/i18n';
import { schemes } from '@/ui/__tests__/kit-harness';
import { MemberChallengeScreen } from '../MemberChallengeScreen';
import { wrapText } from '../share-card';
import { CHALLENGE, enrolled, list, listed, standings, streak } from './fixtures';

// G22.app box 2 (PRD 17): a share card shows the gym's name, and leaves it out when the member opts out of gym branding. The
// member's own name is on it only when they choose it. The assertions read what was actually exported, not the switches.

beforeEach(() => {
  reset();
  answer({
    gym_challenges_v1: list([listed({}, enrolled)]),
    gym_challenge_standings_v1: standings(),
    gym_my_streak_v1: streak(),
    gym_challenge_member_v1: { challengeId: CHALLENGE, enrolled: false },
  });
});

const press = async (label: string) => {
  fireEvent.press(screen.getByRole('button', { name: label }));
  await settle();
  await settle();
};
const flip = async (label: string) => {
  fireEvent.press(screen.getByRole('switch', { name: new RegExp(label) }));
  await settle();
};
const exported = () => Buffer.from(written.at(-1)!.content, 'base64').toString('utf8');
const openCard = async () => {
  await show(<MemberChallengeScreen />);
  await press(t('chlShare'));
};

describe('share card', () => {
  it('exports nothing until the member presses share', async () => {
    await openCard();
    expect(written).toEqual([]);
    expect(mockShareAsync).not.toHaveBeenCalled();
  });

  it.each(schemes)('drops the gym’s colour with its name (%s)', async (scheme) => {
    const { theme } = await show(<MemberChallengeScreen />, { scheme });
    await press(t('chlShare'));
    const fill = () => screen.getByTestId('card-fill').props.style.backgroundColor;
    expect(fill()).toBe(theme.colors.gymBrand);
    await flip(t('chlShareGym'));
    expect(fill()).toBe(theme.colors.primaryContainer);
  });

  it('removes the picture only after the share sheet returns, also when it fails', async () => {
    let finish: (error: Error) => void = () => {};
    mockShareAsync.mockImplementationOnce(
      () =>
        new Promise<void>((_, reject) => {
          finish = reject;
        }),
    );
    await openCard();
    await press(t('chlShareSend'));
    expect(written).toHaveLength(1);
    expect(removed).toEqual([]);
    finish(new Error('closed badly'));
    await settle();
    expect(removed).toEqual([written[0]!.uri]);
  });

  it('offers no name switch when the board has no name for me', async () => {
    answer({
      gym_challenges_v1: list([listed({}, enrolled)]),
      gym_challenge_standings_v1: standings({
        you: { rank: 4, displayName: 'Member', count: 2, reachedAt: null, adjustments: [] },
      }),
      gym_my_streak_v1: streak(),
    });
    await openCard();
    expect(screen.queryByRole('switch', { name: new RegExp(t('chlShareName')) })).toBeNull();
  });

  it('leaves the gym name off a streak card too', async () => {
    await show(<MemberChallengeScreen />);
    await press(t('chlStreakShare'));
    await flip(t('chlShareGym'));
    await press(t('chlShareSend'));
    expect(exported()).not.toMatch(/Iron|Works/);
  });

  it.each(['en', 'hi'] as const)('carries the gym name by default (%s)', async (locale) => {
    await show(<MemberChallengeScreen />, { locale });
    await press(t('chlShare'));
    await press(t('chlShareSend'));
    expect(written.at(-1)).toMatchObject({ encoding: 'base64' });
    expect(exported()).toContain('Iron Works');
    expect(mockShareAsync).toHaveBeenCalledWith(
      written.at(-1)!.uri,
      expect.objectContaining({ mimeType: 'image/png', UTI: 'public.png' }),
    );
    // The picture does not stay on the phone.
    expect(removed).toContain(written.at(-1)!.uri);
  });

  it.each(schemes)('leaves the gym name out when the member opts out (%s)', async (scheme) => {
    await show(<MemberChallengeScreen />, { scheme });
    await press(t('chlShare'));
    expect(screen.getByTestId('share-card')).toHaveTextContent(/Iron Works/);
    await flip(t('chlShareGym'));
    expect(screen.getByTestId('share-card')).not.toHaveTextContent(/Iron/);
    await press(t('chlShareSend'));
    expect(exported()).not.toMatch(/Iron|Works/);
    expect(exported()).toContain('9');
  });

  it('carries no member name unless the member chooses it, and only the masked one', async () => {
    await openCard();
    await press(t('chlShareSend'));
    expect(exported()).not.toContain('Asha');
    await flip(t('chlShareName'));
    await press(t('chlShareSend'));
    expect(exported()).toContain('Asha V.');
    expect(exported()).not.toContain(account.displayName);
  });

  it('a long or Hindi gym name is kept whole across lines, or cut with a mark', async () => {
    gymState.name = 'शक्ति फ़िटनेस क्लब और योग केंद्र इंदिरानगर बेंगलुरु शाखा संख्या दो';
    await openCard();
    await press(t('chlShareSend'));
    expect(exported()).toContain('शक्ति');
    expect(exported()).toContain('…');
  });

  it('shares the standing chosen: visits or rank', async () => {
    await openCard();
    fireEvent.press(screen.getByRole('radio', { name: t('chlShareRank') }));
    await settle();
    await press(t('chlShareSend'));
    expect(exported()).toContain(tf('chlShareRankFigure', { rank: 2 }));
  });

  it('shares the same words as text where a picture cannot be made, under the same choices', async () => {
    const native = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' });
    sharing.available = false;
    await openCard();
    await flip(t('chlShareGym'));
    await press(t('chlShareSend'));
    expect(written).toEqual([]);
    const { message } = native.mock.calls.at(-1)![0] as { message: string };
    expect(message).not.toContain('Iron');
    expect(message).not.toContain('Asha');
    await flip(t('chlShareGym'));
    await press(t('chlShareSend'));
    expect((native.mock.calls.at(-1)![0] as { message: string }).message).toContain('Iron Works');
    // A card that cannot draw itself as a picture (the next render is what the sheet holds).
    svgState.exportable = false;
    sharing.available = true;
    await flip(t('chlShareName'));
    await press(t('chlShareSend'));
    expect(written).toEqual([]);
    expect(native).toHaveBeenCalledTimes(3);
    native.mockRestore();
  });

  it('says so when the share sheet fails, and keeps the card open', async () => {
    mockShareAsync.mockRejectedValueOnce(new Error('no'));
    await openCard();
    await press(t('chlShareSend'));
    expect(screen.getByText(t('chlShareFailed'))).toBeTruthy();
    expect(screen.getByTestId('share-card')).toBeTruthy();
  });

  it('is offered for the private streak too, with the same two choices', async () => {
    await show(<MemberChallengeScreen />);
    await press(t('chlStreakShare'));
    await flip(t('chlShareName'));
    await press(t('chlShareSend'));
    expect(exported()).toContain('Iron Works');
    expect(exported()).toContain('Asha V.');
    expect(exported()).toContain('5');
  });

  it('is gone once the member has left the challenge (opt-out removes future cards)', async () => {
    setCurrentLocale('en');
    let left = false;
    answer({
      gym_challenges_v1: () =>
        list([listed({}, left ? { enrolled: false, joinedAt: null, alias: null } : enrolled)]),
      gym_challenge_standings_v1: standings(),
      gym_my_streak_v1: { hidden: true, streak: null },
      gym_challenge_member_v1: () => {
        left = true;
        return { challengeId: CHALLENGE, enrolled: false };
      },
    });
    await show(<MemberChallengeScreen />);
    await press(t('chlLeave'));
    await press(t('chlLeaveConfirm'));
    expect(screen.queryByRole('button', { name: t('chlShare') })).toBeNull();
    expect(screen.queryByTestId('share-card')).toBeNull();
  });
});

describe('the gym name on the card', () => {
  it.each([
    ['Iron Works', ['Iron Works']],
    ['Iron Works Fitness Club Indiranagar', ['Iron Works Fitness', 'Club Indiranagar']],
    ['Supercalifragilisticexpialidocious', ['Supercalifragilisti…']],
    [
      'one two three four five six seven eight nine ten',
      ['one two three four', 'five six seven eigh…'],
    ],
  ])('wraps or cuts %s', (name, lines) => {
    const out = wrapText(name, 20, 2);
    expect(out).toEqual(lines);
    for (const line of out) expect([...line].length).toBeLessThanOrEqual(20);
  });
});

describe('cutting a Hindi name', () => {
  it('never separates a letter from its vowel sign or splits a conjunct', () => {
    expect(wrapText('कककककि', 5, 1)).toEqual(['कककक…']);
    expect(wrapText('ककक्षत', 5, 1)).toEqual(['कक…']);
  });
});

describe.each(['en', 'hi'] as const)('the exported card at a count of one (%s)', (locale) => {
  const words = () => exported().split('|');

  it('says one visit day, not days', async () => {
    answer({
      gym_challenges_v1: list([listed({}, enrolled)]),
      gym_challenge_standings_v1: standings({
        you: { rank: 2, displayName: 'Asha V.', count: 1, reachedAt: null, adjustments: [] },
      }),
      gym_my_streak_v1: streak(),
    });
    await show(<MemberChallengeScreen />, { locale });
    await press(t('chlShare'));
    await press(t('chlShareSend'));
    expect(words()).toContain('1');
    expect(words()).toContain(t('chlShareVisitsCaptionOne'));
    expect(words()).not.toContain(t('chlShareVisitsCaption'));
  });

  it('says a streak of one week in the singular', async () => {
    answer({
      gym_challenges_v1: list([]),
      gym_my_streak_v1: streak({ weeks: 1 }),
    });
    await show(<MemberChallengeScreen />, { locale });
    await press(t('chlStreakShare'));
    await press(t('chlShareSend'));
    expect(words()).toContain(t('chlShareStreakCaptionOne'));
  });
});
