import { act, fireEvent, screen } from '@testing-library/react-native';
import {
  GYM_ID,
  memberState,
  mockPush,
  mockReplace,
  mockRouteParams,
  resetScreenState,
  show,
} from '../../screens/__tests__/harness';
import { StyleSheet } from 'react-native';
import { t, tf, formatDate } from '@/lib/i18n';
import { themeFor } from '@/ui/__tests__/kit-harness';
import { OffersScreen } from '../../programmes/OffersScreen';
import { NewOfferScreen } from '../../programmes/NewOfferScreen';
import { TemplateEditScreen } from '../../programmes/TemplateEditScreen';
import { MemberOfferScreen } from '../MemberOfferScreen';
import { createFake, PRIYA, TEMPLATE_ID, GYM_NAME } from '../../programmes/__tests__/fake-offers';

let fake = createFake();
function mockFake() {
  return fake;
}
jest.mock('@/lib/supabase', () => ({
  requireBackend: () => ({
    rpc: (name: string, args?: unknown) => mockFake().rpc(name, args),
    from: () => mockFake().from(),
  }),
}));
jest.mock('@/data/gym-api', () => ({
  listMembers: jest.fn(async () => ({ members: mockFake().state.members, count: 3 })),
}));

const saveProgramme = jest.fn(async (p: any) => {
  // The real store persists before it answers, and tells its readers: the screen's own redraw stands in for that here.
  await new Promise((resolve) => setImmediate(resolve));
  const data = memberState.data as any;
  memberState.data = {
    ...data,
    programmes: data.programmes.map((x: any) => ({ ...x, current: x.id === p.id })),
  };
});
/** The member's own copies arrive with the next sync, as they do from the real store. */
const sync = jest.fn(async () => {
  const data = memberState.data as any;
  const known = new Set(data.programmes.map((p: any) => p.id));
  memberState.data = {
    ...data,
    programmes: [
      ...data.programmes,
      ...fake.state.copies
        .filter((c) => !known.has(c.programmeId))
        .map((c) => ({
          id: c.programmeId,
          name: 'Strength block',
          current: false,
          archived: false,
          days: c.days,
        })),
    ],
  };
});

const onlineWrite = jest.fn(async () => {});

const press = async (name: string, index = 0) => {
  await act(async () => {
    fireEvent.press(screen.getAllByRole('button', { name })[index]!);
  });
};
const shows = (text: string) => screen.queryByText(text, { exact: false }) !== null;
const OFFER = '00000000-0000-4000-8000-000000000801';
const seed = (status: 'pending' | 'accepted' | 'declined' | 'withdrawn' = 'pending') =>
  fake.state.offers.push({
    id: OFFER,
    memberId: PRIYA.id,
    templateId: TEMPLATE_ID,
    version: 1,
    status,
    sentAt: '2026-12-20T06:00:00+00:00',
    decidedAt: status === 'pending' ? null : '2026-12-21T06:00:00+00:00',
  });
const open = async (options?: Parameters<typeof show>[1]) => {
  mockRouteParams.gymId = GYM_ID;
  mockRouteParams.offerId = OFFER;
  return show(<MemberOfferScreen />, options);
};

beforeEach(() => {
  resetScreenState();
  fake = createFake();
  saveProgramme.mockClear();
  sync.mockClear();
  onlineWrite.mockClear();
  memberState.store = {
    getSnapshot: () => ({ drafts: {} }),
    assertSignedIn: async () => {},
    saveProgramme,
    sync,
    onlineWrite,
  };
  memberState.data = {
    exercises: [],
    occurrences: [],
    programmes: [
      { id: 'mine', name: 'Push / Pull / Legs', current: true, archived: false, days: [] },
    ],
  };
});

/** Words on the accent card take the ink made for it: the default ink is unreadable on lime in dark. */
const onAccent = (scheme: 'dark' | 'light', ...words: string[]) => {
  for (const text of words)
    expect(StyleSheet.flatten(screen.getByText(text).props.style).color).toBe(
      themeFor(scheme).colors.onPrimaryContainer,
    );
};

const AXES = [
  ['dark', 'en'],
  ['light', 'en'],
  ['dark', 'hi'],
  ['light', 'hi'],
] as const;

describe('the accepted copy when the member has no current programme', () => {
  it('says there is none, offers to choose this one, and offers nothing to keep', async () => {
    seed();
    memberState.data = { exercises: [], occurrences: [], programmes: [] };
    await open();
    await press(t('moAccept'));
    expect(screen.getByText(t('moNoCurrent'))).toBeTruthy();
    expect(screen.queryByText(t('moCurrentBody'))).toBeNull();
    expect(screen.queryByRole('button', { name: t('moKeep') })).toBeNull();
    expect(screen.getByRole('button', { name: t('moMakeCurrent') })).toBeTruthy();
  });
});

describe.each(AXES)('AC26 through the screens, %s %s', (scheme, locale) => {
  const view = { scheme, locale };

  it('accept: exactly one copy, which can be made current, and the screen is in that theme and language', async () => {
    seed();
    await open(view);
    expect(screen.getByText(t('moCopyBody'))).toBeTruthy();
    expect(screen.getByText(t('moNoReplace'))).toBeTruthy();
    const title = screen.getByText('Strength block');
    expect(StyleSheet.flatten(title.props.style).color).toBe(themeFor(scheme).colors.onSurface);
    onAccent(scheme, t('moCopyTitle'), t('moCopyBody'));
    await press(t('moAccept'));
    onAccent(scheme, t('moOwnedTitle'), t('moOwnedBody'));
    expect(fake.state.copies).toHaveLength(1);
    expect(screen.getByText(t('moReadyTitle'))).toBeTruthy();
    expect(screen.getByText(t('moOwnedBody'))).toBeTruthy();
    expect(screen.getByText(tf('moCurrentTitle', { name: 'Push / Pull / Legs' }))).toBeTruthy();
    expect(saveProgramme).not.toHaveBeenCalled();
    await press(t('moMakeCurrent'));
    expect(saveProgramme).toHaveBeenCalledTimes(1);
    expect(saveProgramme.mock.calls[0]![0]).toMatchObject({ current: true });
    // In use means on the calendar too, as everywhere else.
    expect(onlineWrite).toHaveBeenCalledTimes(1);
    expect(screen.getByText(t('moIsCurrent'))).toBeTruthy();
  });

  it('decline: confirmed first, then final, with no copy', async () => {
    seed();
    await open(view);
    await press(t('moDecline'));
    expect(screen.getByText(t('moDeclineBody'))).toBeTruthy();
    expect(fake.state.offers[0]!.status).toBe('pending');
    await press(t('moDecline'), 1);
    expect(fake.state.offers[0]!.status).toBe('declined');
    expect(screen.getByText(t('moDeclinedTitle'))).toBeTruthy();
    expect(fake.state.copies).toHaveLength(0);
    expect(screen.queryByRole('button', { name: t('moAccept') })).toBeNull();
  });

  it('withdrawn: nothing changed, no accept, and back to the programmes', async () => {
    seed('withdrawn');
    await open(view);
    expect(screen.getByText(t('moWithdrawnTitle'))).toBeTruthy();
    expect(screen.getByText(t('moNothingBody'))).toBeTruthy();
    expect(screen.queryByRole('button', { name: t('moAccept') })).toBeNull();
    await press(t('moBackProgrammes'));
    expect(mockReplace).toHaveBeenCalledWith('/programmes');
  });

  it('error: a failed answer keeps the offer, and a failed read shows a retry', async () => {
    seed();
    await open(view);
    fake.state.fail.set('gym_offer_accept_v1', { code: '', message: 'Network request failed' });
    await press(t('moAccept'));
    expect(screen.getByText(t('moFailed'), { exact: false })).toBeTruthy();
    expect(screen.getByRole('button', { name: t('moAccept') })).toBeTruthy();
    expect(fake.state.offers[0]!.status).toBe('pending');
    screen.unmount();
    fake.state.fail.set('my_gym_offer_v1', { code: '', message: 'Network request failed' });
    await open(view);
    expect(screen.queryByRole('button', { name: t('moAccept') })).toBeNull();
    await press(t('tryAgain'));
    expect(screen.getByRole('button', { name: t('moAccept') })).toBeTruthy();
  });
});

describe('a state that changed while the member was looking', () => {
  it('dates the copy in the member\u2019s own time zone too', async () => {
    seed('accepted');
    fake.state.offers[0]!.decidedAt = '2026-12-21T20:00:00+00:00';
    await open();
    const meta = tf('moReadyMeta', {
      template: 'Strength block',
      gym: GYM_NAME,
      version: 1,
      date: formatDate('2026-12-22'),
    });
    expect(screen.getByText(meta)).toBeTruthy();
  });

  it('keeps the offer when a decline gets no answer', async () => {
    seed();
    await open();
    fake.state.fail.set('gym_offer_decline_v1', { code: '', message: 'Network request failed' });
    await press(t('moDecline'));
    await press(t('moDecline'), 1);
    expect(shows(t('moFailed'))).toBe(true);
    expect(fake.state.offers[0]!.status).toBe('pending');
    expect(screen.getByRole('button', { name: t('moAccept') })).toBeTruthy();
  });

  it('says so when the copy cannot be made current', async () => {
    seed();
    await open();
    await press(t('moAccept'));
    saveProgramme.mockImplementationOnce(async () => {
      await new Promise((resolve) => setImmediate(resolve));
      throw new Error('disk');
    });
    await press(t('moMakeCurrent'));
    expect(screen.getByText(t('ownErrGeneral'))).toBeTruthy();
    expect(screen.getByRole('button', { name: t('moMakeCurrent') })).toBeTruthy();
  });

  it.each([
    ['pending', 'moAccept', 'अपनी कॉपी स्वीकार करें'],
    ['accepted', 'moReadyTitle', 'आपकी कॉपी तैयार है'],
    ['declined', 'moDeclinedTitle', 'आपने यह ऑफ़र मना कर दिया'],
    ['withdrawn', 'moWithdrawnTitle', 'यह ऑफ़र वापस ले लिया गया'],
  ] as const)('the %s state is really written in Hindi', async (status, _key, words) => {
    seed(status);
    await open({ locale: 'hi' });
    expect(screen.getAllByText(words).length).toBeGreaterThan(0);
  });

  it('dates the offer and the copy in the member\u2019s own time zone, not UTC', async () => {
    seed();
    fake.state.offers[0]!.sentAt = '2026-12-20T20:00:00+00:00';
    await open();
    expect(shows(tf('moMeta', { date: formatDate('2026-12-21'), version: 1, days: 1 }))).toBe(true);
  });

  it('a withdrawal that won the race shows the withdrawn screen, not an error', async () => {
    seed();
    await open();
    fake.state.offers[0]!.status = 'withdrawn';
    await press(t('moAccept'));
    expect(screen.getByText(t('moWithdrawnTitle'))).toBeTruthy();
    expect(shows(t('moFailed'))).toBe(false);
  });

  it('accepting twice lands on the one copy', async () => {
    seed();
    await open();
    await press(t('moAccept'));
    screen.unmount();
    await open();
    expect(screen.getByText(t('moReadyTitle'))).toBeTruthy();
    expect(screen.queryByRole('button', { name: t('moAccept') })).toBeNull();
    expect(fake.state.copies).toHaveLength(1);
    await press(t('moOpenCopy'));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/programme/[id]',
      params: { id: fake.state.copies[0]!.programmeId },
    });
  });

  it('a copy that has not arrived on this phone yet says so and can be checked again', async () => {
    seed();
    sync.mockImplementationOnce(async () => {});
    await open();
    await press(t('moAccept'));
    expect(screen.getByText(t('moArriving'))).toBeTruthy();
    await press(t('moCheckAgain'));
    expect(shows(t('moArriving'))).toBe(false);
  });

  it('an offer that can no longer be accepted offers no accept', async () => {
    seed();
    const rpc = fake.rpc;
    fake.rpc = async (name: string, args?: any) => {
      const answer = await rpc(name, args);
      if (name === 'my_gym_offer_v1')
        return {
          data: { ...(answer.data as object), available: false, days: null, description: null },
          error: null,
        };
      return answer;
    };
    await open();
    expect(screen.getByText(t('moUnavailableTitle'))).toBeTruthy();
    expect(screen.queryByRole('button', { name: t('moAccept') })).toBeNull();
  });

  it('an offer of another gym in the path is not found', async () => {
    seed();
    mockRouteParams.gymId = '22222222-2222-4222-8222-222222222222';
    mockRouteParams.offerId = OFFER;
    await show(<MemberOfferScreen />);
    expect(screen.queryByRole('button', { name: t('moAccept') })).toBeNull();
    expect(shows(t('moCopyBody'))).toBe(false);
  });
});

describe('the member\u2019s list of offers from their gym card', () => {
  it.each([
    ['pending', 'moCardWaiting'],
    ['accepted', 'moCardAccepted'],
    ['declined', 'moCardDeclined'],
    ['withdrawn', 'moCardWithdrawn'],
  ] as const)('shows a %s offer with its state and opens it', async (status, key) => {
    seed(status);
    mockRouteParams.gymId = GYM_ID;
    await show(<MemberOfferScreen />);
    expect(screen.getByText(t(key))).toBeTruthy();
    await press(tf('moCardRow', { name: 'Strength block', version: 1 }));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/gym/[gymId]/offer',
      params: { gymId: GYM_ID, offerId: OFFER },
    });
  });

  it('says so when there is none, and keeps a failed read apart from that', async () => {
    mockRouteParams.gymId = GYM_ID;
    fake.state.fail.set('my_gym_offers_v1', { code: '', message: 'Network request failed' });
    await show(<MemberOfferScreen />);
    expect(screen.queryByText(t('moCardEmpty'))).toBeNull();
    await press(t('tryAgain'));
    expect(screen.getByText(t('moCardEmpty'))).toBeTruthy();
  });
});

it('AC26 end to end: v1 offered, the template moves to v2, accepted twice, one v1 copy, the gym sees Accepted only', async () => {
  // The owner offers version 1.
  mockRouteParams.templateId = TEMPLATE_ID;
  await show(<NewOfferScreen />);
  await press(PRIYA.name);
  await press(t('gpSend'));
  expect(fake.state.offers).toHaveLength(1);
  screen.unmount();
  // The owner edits the template into version 2.
  await show(<TemplateEditScreen />);
  await act(async () => {
    fireEvent.changeText(screen.getByLabelText(t('programmeName')), 'Strength block v2');
  });
  await press(tf('gpSaveVersion', { version: 2 }));
  expect(fake.state.templates[0]!.versions).toHaveLength(2);
  screen.unmount();
  // The member sees version 1 and accepts it twice.
  delete mockRouteParams.templateId;
  const sent = fake.state.offers[0]!.id;
  mockRouteParams.gymId = GYM_ID;
  mockRouteParams.offerId = sent;
  await show(<MemberOfferScreen />);
  expect(shows(tf('moMeta', { date: formatDate('2026-12-20'), version: 1, days: 1 }))).toBe(true);
  // The second accept is the same button on a screen that is out of date: the offer was accepted from another phone meanwhile.
  await act(async () => {
    await fake.rpc('gym_offer_accept_v1', { p_offer: sent });
  });
  await press(t('moAccept'));
  expect(screen.getByText(t('moReadyTitle'))).toBeTruthy();
  expect(fake.state.copies.map((c) => c.version)).toEqual([1]);
  expect(shows(GYM_NAME)).toBe(true);
  screen.unmount();
  // The gym sees the status only.
  fake.state.reads.length = 0;
  await show(<OffersScreen />);
  expect(
    screen.getByText(tf('gpOfferTitle', { member: PRIYA.name, status: t('gpStatus_accepted') })),
  ).toBeTruthy();
  expect(JSON.stringify(screen.toJSON())).not.toContain(fake.state.copies[0]!.programmeId);
  expect(new Set(fake.state.reads)).toEqual(new Set(['gym_offers_v1']));
});
