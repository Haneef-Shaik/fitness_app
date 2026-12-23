import { act, fireEvent, screen } from '@testing-library/react-native';
import {
  loadMyJoinRequests,
  needsStaffConfirmation,
  requestJoin,
  withdrawJoin,
} from '@/data/gym-join-api';
import { claimInvite, lookupInvite } from '@/data/gym-link-api';
import { setCurrentLocale, t, tf } from '@/lib/i18n';
import { renderKit, schemes } from '@/ui/__tests__/kit-harness';
import { JoinGymFlow } from '../JoinGymFlow';

// G18.join: an account with no verified phone asks the gym to confirm it. The member shows a 6-digit code to the gym; nothing is linked
// until an owner or manager types it. The email is shared only if the member turns the switch on.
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
jest.mock('expo-router', () => ({
  useRouter: () => ({
    push: jest.fn(),
    replace: jest.fn(),
    back: jest.fn(),
    canGoBack: () => true,
  }),
}));
jest.mock('@/data/gym-link-api', () => ({
  ...jest.requireActual('@/data/gym-link-api'),
  lookupInvite: jest.fn(),
  claimInvite: jest.fn(),
}));
jest.mock('@/data/gym-join-api', () => ({
  requestJoin: jest.fn(),
  loadMyJoinRequests: jest.fn(),
  withdrawJoin: jest.fn(),
  needsStaffConfirmation: jest.fn(),
}));

const GYM = '11111111-1111-4111-8111-111111111111';
const MEMBER = '33333333-3333-4333-8333-333333333333';
const REQUEST = '44444444-4444-4444-8444-444444444444';
const CODE = 'ABCD-EFGH-JKLM';
const at = '2026-12-27T09:00:00+00:00';
const VALID = { status: 'valid', gymName: 'Iron Works', expiresAt: at };
const PENDING = {
  status: 'requested',
  requestId: REQUEST,
  gymName: 'Iron Works',
  matchCode: '004211',
  expiresAt: at,
};
const mine = (status: string, extra: object = {}) => ({
  requestId: REQUEST,
  gymId: GYM,
  gymName: 'Iron Works',
  status,
  requestedAt: at,
  expiresAt: at,
  matchCode: status === 'pending' ? '004211' : null,
  ...extra,
});

const onLinked = jest.fn();
const onDecline = jest.fn();

async function open(props: { scheme?: 'dark' | 'light'; fontScale?: number } = {}) {
  const view = await renderKit(<JoinGymFlow onLinked={onLinked} onDecline={onDecline} />, {
    scheme: props.scheme ?? 'dark',
    fontScale: props.fontScale ?? 1,
  });
  await act(async () => {});
  return view;
}
const press = async (label: string) => {
  fireEvent.press(screen.getByText(label));
  await act(async () => {});
};
async function toAsk() {
  await open();
  fireEvent.changeText(screen.getByLabelText(t('joinCodeLabel')), 'abcdefghjklm');
  await press(t('joinContinue'));
  await press(tf('joinConfirm', { gym: 'Iron Works' }));
}
const askTitle = () => tf('joinAskTitle', { gym: 'Iron Works' });
const waitTitle = () => tf('joinWaitTitle', { gym: 'Iron Works' });

beforeEach(() => {
  setCurrentLocale('en');
  jest.clearAllMocks();
  jest.mocked(lookupInvite).mockResolvedValue(VALID as never);
  jest.mocked(needsStaffConfirmation).mockResolvedValue(true);
  jest.mocked(loadMyJoinRequests).mockResolvedValue([]);
  jest.mocked(requestJoin).mockResolvedValue(PENDING as never);
  jest.mocked(withdrawJoin).mockResolvedValue(undefined);
});

describe('asking the gym', () => {
  it('an account without a verified phone is asked, not claimed, and nothing is sent until it says so', async () => {
    await toAsk();
    expect(screen.getByText(askTitle())).toBeOnTheScreen();
    expect(screen.getByText(t('joinAskBody'))).toBeOnTheScreen();
    expect(claimInvite).not.toHaveBeenCalled();
    expect(requestJoin).not.toHaveBeenCalled();
    expect(screen.getByRole('switch')).toHaveProp(
      'accessibilityState',
      expect.objectContaining({ checked: false }),
    );
  });

  it('sends without the email unless the member turns sharing on', async () => {
    await toAsk();
    await press(t('joinAskSend'));
    expect(requestJoin).toHaveBeenLastCalledWith(CODE, false);
  });

  it('sends the email choice when the switch is on', async () => {
    await toAsk();
    fireEvent.press(screen.getByRole('switch'));
    await act(async () => {});
    await press(t('joinAskSend'));
    expect(requestJoin).toHaveBeenLastCalledWith(CODE, true);
  });

  it('then shows the code to hand to the gym, spelled out for a screen reader, and no personal field', async () => {
    await toAsk();
    await press(t('joinAskSend'));
    expect(screen.getByText(waitTitle())).toBeOnTheScreen();
    expect(screen.getByText('004 211')).toBeOnTheScreen();
    expect(screen.getByLabelText(`${t('joinWaitCodeLabel')}: 0 0 4 2 1 1`)).toBeOnTheScreen();
    expect(screen.queryByText(t('joinAskShare'))).toBeNull();
    expect(onLinked).not.toHaveBeenCalled();
  });

  it.each([
    ['contact_gym', 'joinRefusedContactTitle'],
    ['not_adult', 'joinRefusedAdultTitle'],
    ['duplicate_identity', 'joinRefusedDuplicateTitle'],
    ['invalid', 'joinInvalid'],
    ['expired', 'joinExpired'],
    ['use_verified_phone', 'joinRefusedMismatchTitle'],
  ] as const)('a %s refusal has its own words', async (reason, key) => {
    jest.mocked(requestJoin).mockResolvedValue({ status: 'rejected', reason });
    await toAsk();
    await press(t('joinAskSend'));
    expect(screen.getByText(t(key))).toBeOnTheScreen();
  });

  it('an already linked answer goes straight to the card', async () => {
    jest.mocked(requestJoin).mockResolvedValue({
      status: 'already_linked',
      gymId: GYM,
      memberId: MEMBER,
      gymName: 'Iron Works',
    });
    await toAsk();
    await press(t('joinAskSend'));
    await press(t('joinOpenCard'));
    expect(onLinked).toHaveBeenCalledWith({ gymId: GYM, memberId: MEMBER, gymName: 'Iron Works' });
  });

  it('a failed send keeps the choice on screen and says why', async () => {
    jest.mocked(requestJoin).mockRejectedValue(new Error('Network request failed'));
    await toAsk();
    await press(t('joinAskSend'));
    expect(screen.getByText(t('gymLinkErrOffline'))).toBeOnTheScreen();
    expect(screen.getByText(askTitle())).toBeOnTheScreen();
  });

  it('two presses in the same tick send one request', async () => {
    let release: (value: unknown) => void = () => undefined;
    jest.mocked(requestJoin).mockReturnValue(new Promise((r) => (release = r)) as never);
    await toAsk();
    const button = screen.getByText(t('joinAskSend'));
    fireEvent.press(button);
    fireEvent.press(button);
    await act(async () => release(PENDING));
    expect(requestJoin).toHaveBeenCalledTimes(1);
  });
});

describe('the phone route stays where a phone exists', () => {
  it('an account with a verified phone claims as before', async () => {
    jest.mocked(needsStaffConfirmation).mockResolvedValue(false);
    jest.mocked(claimInvite).mockResolvedValue({
      status: 'linked',
      gymId: GYM,
      memberId: MEMBER,
      gymName: 'Iron Works',
    });
    await toAsk();
    expect(claimInvite).toHaveBeenCalledWith(CODE);
    expect(screen.getByText(tf('joinDoneTitle', { gym: 'Iron Works' }))).toBeOnTheScreen();
    expect(requestJoin).not.toHaveBeenCalled();
  });

  it('a claim refused as phone_unverified falls back to asking the gym', async () => {
    jest.mocked(needsStaffConfirmation).mockResolvedValue(false);
    jest.mocked(claimInvite).mockResolvedValue({ status: 'rejected', reason: 'phone_unverified' });
    await toAsk();
    expect(screen.getByText(askTitle())).toBeOnTheScreen();
  });

  it('a phone mismatch is refused and never offers to ask the gym', async () => {
    jest.mocked(needsStaffConfirmation).mockResolvedValue(false);
    jest.mocked(claimInvite).mockResolvedValue({ status: 'rejected', reason: 'phone_mismatch' });
    await toAsk();
    expect(screen.getByText(t('joinRefusedMismatchTitle'))).toBeOnTheScreen();
    expect(screen.queryByText(askTitle())).toBeNull();
  });
});

describe('coming back to it', () => {
  it('a pending request opens on its waiting screen with the same code', async () => {
    jest.mocked(loadMyJoinRequests).mockResolvedValue([mine('pending') as never]);
    await open();
    expect(screen.getByText(waitTitle())).toBeOnTheScreen();
    expect(screen.getByText('004 211')).toBeOnTheScreen();
  });

  it.each([
    ['declined', 'joinRequestDeclined'],
    ['expired', 'joinRequestExpired'],
    ['cancelled', 'joinRequestClosed'],
  ] as const)('a %s last request is explained above the code field', async (status, key) => {
    jest.mocked(loadMyJoinRequests).mockResolvedValue([mine(status) as never]);
    await open();
    expect(screen.getByText(t(key))).toBeOnTheScreen();
    expect(screen.getByLabelText(t('joinCodeLabel'))).toBeOnTheScreen();
  });

  it.each(['confirmed', 'withdrawn'])('a %s last request says nothing', async (status) => {
    jest.mocked(loadMyJoinRequests).mockResolvedValue([mine(status) as never]);
    await open();
    for (const key of ['joinRequestDeclined', 'joinRequestExpired', 'joinRequestClosed'] as const)
      expect(screen.queryByText(t(key))).toBeNull();
  });

  it('a status read that fails leaves the code field usable', async () => {
    jest.mocked(loadMyJoinRequests).mockRejectedValue(new Error('x'));
    await open();
    expect(screen.getByLabelText(t('joinCodeLabel'))).toBeOnTheScreen();
  });

  it('Check again shows still waiting, then the card once the gym has confirmed', async () => {
    jest.mocked(loadMyJoinRequests).mockResolvedValue([mine('pending') as never]);
    await open();
    await press(t('joinWaitCheck'));
    expect(screen.getByText(t('joinWaitStill'))).toBeOnTheScreen();
    jest.mocked(loadMyJoinRequests).mockResolvedValue([mine('confirmed') as never]);
    await press(t('joinWaitCheck'));
    expect(screen.getByText(tf('joinDoneTitle', { gym: 'Iron Works' }))).toBeOnTheScreen();
    await press(t('joinOpenCard'));
    expect(onLinked).toHaveBeenCalledWith(expect.objectContaining({ gymId: GYM }));
  });

  it('withdrawing returns to the code field', async () => {
    jest.mocked(loadMyJoinRequests).mockResolvedValue([mine('pending') as never]);
    await open();
    await press(t('joinWaitWithdraw'));
    expect(withdrawJoin).toHaveBeenCalledWith(REQUEST);
    expect(screen.getByLabelText(t('joinCodeLabel'))).toBeOnTheScreen();
  });

  it('continuing without the gym claims and withdraws nothing', async () => {
    jest.mocked(loadMyJoinRequests).mockResolvedValue([mine('pending') as never]);
    await open();
    await press(t('joinWaitBack'));
    expect(onDecline).toHaveBeenCalledTimes(1);
    expect(withdrawJoin).not.toHaveBeenCalled();
  });
});

describe('a request that changed elsewhere', () => {
  const pending = mine('pending');

  it('an invite opened by a link stays on its own code, not another gym’s waiting screen', async () => {
    jest.mocked(loadMyJoinRequests).mockResolvedValue([pending] as never);
    await renderKit(<JoinGymFlow initialCode={CODE} onLinked={onLinked} onDecline={onDecline} />, {
      scheme: 'dark',
      fontScale: 1,
    });
    await act(async () => {});
    expect(screen.getByLabelText(t('joinCodeLabel'))).toBeOnTheScreen();
    expect(screen.queryByText(waitTitle())).toBeNull();
  });

  it('an open request is restored even when a newer one was closed', async () => {
    jest
      .mocked(loadMyJoinRequests)
      .mockResolvedValue([mine('declined', { requestId: MEMBER }), pending] as never);
    await open();
    expect(screen.getByText(waitTitle())).toBeOnTheScreen();
  });

  it('a withdraw the server no longer accepts shows what the gym decided', async () => {
    jest
      .mocked(loadMyJoinRequests)
      .mockResolvedValueOnce([pending] as never)
      .mockResolvedValue([mine('confirmed')] as never);
    jest.mocked(withdrawJoin).mockRejectedValue({ code: 'PT404' });
    await open();
    await press(t('joinWaitWithdraw'));
    expect(screen.getByText(tf('joinDoneTitle', { gym: 'Iron Works' }))).toBeOnTheScreen();
  });

  it('a check that finds the request declined returns to the code with the reason', async () => {
    jest
      .mocked(loadMyJoinRequests)
      .mockResolvedValueOnce([pending] as never)
      .mockResolvedValue([mine('declined')] as never);
    await open();
    await press(t('joinWaitCheck'));
    expect(screen.getByLabelText(t('joinCodeLabel'))).toBeOnTheScreen();
    expect(screen.getByText(t('joinRequestDeclined'))).toBeOnTheScreen();
  });

  it('a note from an earlier check does not follow onto a new request', async () => {
    jest.mocked(loadMyJoinRequests).mockResolvedValue([pending] as never);
    await open();
    await press(t('joinWaitCheck'));
    expect(screen.getByText(t('joinWaitStill'))).toBeOnTheScreen();
    await press(t('joinWaitWithdraw'));
    jest.mocked(loadMyJoinRequests).mockResolvedValue([]);
    fireEvent.changeText(screen.getByLabelText(t('joinCodeLabel')), 'abcdefghjklm');
    await press(t('joinContinue'));
    await press(tf('joinConfirm', { gym: 'Iron Works' }));
    await press(t('joinAskSend'));
    expect(screen.getByText(waitTitle())).toBeOnTheScreen();
    expect(screen.queryByText(t('joinWaitStill'))).toBeNull();
  });
});

describe('the waiting screen in every theme and size', () => {
  it.each(schemes)('keeps the code and both actions at 200% text (%s)', async (scheme) => {
    jest.mocked(loadMyJoinRequests).mockResolvedValue([mine('pending') as never]);
    await open({ scheme, fontScale: 2 });
    expect(screen.getByText('004 211')).toBeOnTheScreen();
    expect(screen.getByText(t('joinWaitCheck'))).toBeOnTheScreen();
    expect(screen.getByText(t('joinWaitWithdraw'))).toBeOnTheScreen();
  });

  it('speaks Hindi', async () => {
    setCurrentLocale('hi');
    jest.mocked(loadMyJoinRequests).mockResolvedValue([mine('pending') as never]);
    await open();
    expect(screen.getByText(t('joinWaitBody'))).toBeOnTheScreen();
    expect(t('joinWaitBody')).toMatch(/[ऀ-ॿ]/);
  });
});
