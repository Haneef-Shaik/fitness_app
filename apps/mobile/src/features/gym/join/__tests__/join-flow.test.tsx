import { act, fireEvent, screen } from '@testing-library/react-native';
import { claimInvite, lookupInvite } from '@/data/gym-link-api';
import { setCurrentLocale, t, tf } from '@/lib/i18n';
import { renderKit, schemes } from '@/ui/__tests__/kit-harness';
import { JoinGymFlow } from '../JoinGymFlow';

// A-13a (code), A-13b (gym preview, claim) and A-14 (age and notices) of the join flow, G18.app. Every refusal the server gives
// has its own words; a decline sends nothing; the preview shows the gym and nothing about the member (PRD 14.1).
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

const GYM = '11111111-1111-4111-8111-111111111111';
const MEMBER = '33333333-3333-4333-8333-333333333333';
const CODE = 'ABCD-EFGH-JKLM';
const VALID = { status: 'valid', gymName: 'Iron Works', expiresAt: '2026-12-27T00:00:00+00:00' };
const LINKED = { status: 'linked', gymId: GYM, memberId: MEMBER, gymName: 'Iron Works' };

const onLinked = jest.fn();
const onDecline = jest.fn();
const onOpenPermissions = jest.fn();

async function open(
  props: { initialCode?: string; scheme?: 'dark' | 'light'; fontScale?: number } = {},
) {
  const { scheme, fontScale, ...rest } = props;
  const view = await renderKit(
    <JoinGymFlow
      onLinked={onLinked}
      onDecline={onDecline}
      onOpenPermissions={onOpenPermissions}
      {...rest}
    />,
    { scheme: scheme ?? 'dark', fontScale: fontScale ?? 1 },
  );
  await act(async () => {});
  return view;
}
const typeCode = (text: string) =>
  fireEvent.changeText(screen.getByLabelText(t('joinCodeLabel')), text);
const press = async (label: string) => {
  fireEvent.press(screen.getByText(label));
  await act(async () => {});
};
async function toPreview() {
  jest.mocked(lookupInvite).mockResolvedValue(VALID as never);
  await open();
  typeCode('abcdefghjklm');
  await press(t('joinContinue'));
}

beforeEach(() => {
  setCurrentLocale('en');
  jest.mocked(lookupInvite).mockReset();
  jest.mocked(claimInvite).mockReset();
  onLinked.mockReset();
  onDecline.mockReset();
  onOpenPermissions.mockReset();
});

describe('A-13a: the code', () => {
  it('asks for the code, formats it as it is typed, and makes no call until Continue', async () => {
    await open();
    expect(screen.getByText(t('joinTitle'))).toBeOnTheScreen();
    typeCode('abcdefghjklm');
    expect(screen.getByLabelText(t('joinCodeLabel')).props.value).toBe(CODE);
    expect(lookupInvite).not.toHaveBeenCalled();
  });

  it('a code from a link fills the field but is never sent on its own', async () => {
    await open({ initialCode: 'abcdefghjklm' });
    expect(screen.getByLabelText(t('joinCodeLabel')).props.value).toBe(CODE);
    expect(lookupInvite).not.toHaveBeenCalled();
  });

  it('refuses a code that cannot be real before any round trip', async () => {
    await open();
    typeCode('ABCD');
    await press(t('joinContinue'));
    expect(screen.getByText(t('joinCodeShape'))).toBeOnTheScreen();
    expect(lookupInvite).not.toHaveBeenCalled();
  });

  it.each([
    ['invalid', 'joinInvalid'],
    ['expired', 'joinExpired'],
  ] as const)('a %s code says so and stays on the code', async (status, key) => {
    jest.mocked(lookupInvite).mockResolvedValue({ status } as never);
    await open();
    typeCode(CODE);
    await press(t('joinContinue'));
    expect(screen.getByText(t(key))).toBeOnTheScreen();
    expect(screen.getByLabelText(t('joinCodeLabel'))).toBeOnTheScreen();
  });

  it('a rate limit, a dropped line and a failure each get their own words', async () => {
    await open();
    typeCode(CODE);
    jest.mocked(lookupInvite).mockRejectedValueOnce(Object.assign(new Error('x'), { status: 429 }));
    await press(t('joinContinue'));
    expect(screen.getByText(t('joinRateLimited'))).toBeOnTheScreen();
    jest.mocked(lookupInvite).mockRejectedValueOnce(new Error('Network request failed'));
    await press(t('joinContinue'));
    expect(screen.getByText(t('gymLinkErrOffline'))).toBeOnTheScreen();
    jest.mocked(lookupInvite).mockRejectedValueOnce(Object.assign(new Error('x'), { status: 500 }));
    await press(t('joinContinue'));
    expect(screen.getByText(t('gymLinkErrGeneral'))).toBeOnTheScreen();
    jest
      .mocked(lookupInvite)
      .mockRejectedValueOnce(Object.assign(new Error('x'), { code: '42501' }));
    await press(t('joinContinue'));
    expect(screen.getByText(t('joinNotActive'))).toBeOnTheScreen();
  });

  it('Not now leaves without a single call', async () => {
    await open();
    await press(t('joinNotNow'));
    expect(onDecline).toHaveBeenCalledTimes(1);
    expect(lookupInvite).not.toHaveBeenCalled();
    expect(claimInvite).not.toHaveBeenCalled();
  });
});

describe('A-13b and A-14: the gym, the notices, the claim', () => {
  it('shows the gym, what it keeps and what stays private, and nothing about the member', async () => {
    await toPreview();
    expect(lookupInvite).toHaveBeenCalledWith('ABCD-EFGH-JKLM');
    expect(screen.getByText(tf('joinPreviewTitle', { gym: 'Iron Works' }))).toBeOnTheScreen();
    expect(screen.getByText(t('joinKeepsBody'))).toBeOnTheScreen();
    expect(screen.getByText(t('joinPrivateBody'))).toBeOnTheScreen();
    expect(screen.getByText(t('joinAdultNote'))).toBeOnTheScreen();
    expect(claimInvite).not.toHaveBeenCalled();
  });

  it('joining claims once and offers the gym card', async () => {
    await toPreview();
    jest.mocked(claimInvite).mockResolvedValue(LINKED as never);
    await press(tf('joinConfirm', { gym: 'Iron Works' }));
    expect(claimInvite).toHaveBeenCalledTimes(1);
    expect(claimInvite).toHaveBeenCalledWith('ABCD-EFGH-JKLM');
    expect(screen.getByText(tf('joinDoneTitle', { gym: 'Iron Works' }))).toBeOnTheScreen();
    expect(onLinked).not.toHaveBeenCalled();
    await press(t('joinOpenCard'));
    expect(onLinked).toHaveBeenCalledWith({ gymId: GYM, memberId: MEMBER, gymName: 'Iron Works' });
  });

  it('an already linked answer opens the card the same way (idempotent)', async () => {
    await toPreview();
    jest.mocked(claimInvite).mockResolvedValue({ ...LINKED, status: 'already_linked' } as never);
    await press(tf('joinConfirm', { gym: 'Iron Works' }));
    await press(t('joinOpenCard'));
    expect(onLinked).toHaveBeenCalledTimes(1);
  });

  it('a second press while joining sends no second claim', async () => {
    await toPreview();
    let release: (value: unknown) => void = () => undefined;
    jest
      .mocked(claimInvite)
      .mockReturnValue(new Promise((resolve) => (release = resolve)) as never);
    const button = screen.getByText(tf('joinConfirm', { gym: 'Iron Works' }));
    fireEvent.press(button);
    fireEvent.press(button);
    await act(async () => {});
    expect(claimInvite).toHaveBeenCalledTimes(1);
    await act(async () => release(LINKED));
  });

  it('two presses in the same tick, before the screen redraws, send one claim', async () => {
    await toPreview();
    let release: (value: unknown) => void = () => undefined;
    jest
      .mocked(claimInvite)
      .mockReturnValue(new Promise((resolve) => (release = resolve)) as never);
    // The handler as it was before the first press redrew the screen: a second tap that lands in the same tick calls it again.
    let node: { props: { onPress?: unknown }; parent: unknown } | null = screen.getByText(
      tf('joinConfirm', { gym: 'Iron Works' }),
    );
    while (node && typeof node.props.onPress !== 'function') node = node.parent as typeof node;
    const onPress = node!.props.onPress as () => void;
    await act(async () => {
      onPress();
      onPress();
    });
    expect(claimInvite).toHaveBeenCalledTimes(1);
    await act(async () => release(LINKED));
  });

  it('declining the preview sends no claim and leaves', async () => {
    await toPreview();
    await press(t('joinNotNow'));
    expect(onDecline).toHaveBeenCalledTimes(1);
    expect(claimInvite).not.toHaveBeenCalled();
    expect(onLinked).not.toHaveBeenCalled();
  });

  it.each([
    ['invalid', 'joinInvalid', null],
    ['expired', 'joinExpired', null],
    ['phone_unverified', 'joinRefusedUnverifiedTitle', 'joinRefusedUnverifiedBody'],
    ['phone_mismatch', 'joinRefusedMismatchTitle', 'joinRefusedMismatchBody'],
    ['not_adult', 'joinRefusedAdultTitle', 'joinRefusedAdultBody'],
    ['contact_gym', 'joinRefusedContactTitle', 'joinRefusedContactBody'],
    ['duplicate_identity', 'joinRefusedDuplicateTitle', 'joinRefusedDuplicateBody'],
  ] as const)('a %s refusal says what happened and links nothing', async (reason, title, body) => {
    await toPreview();
    jest.mocked(claimInvite).mockResolvedValue({ status: 'rejected', reason } as never);
    await press(tf('joinConfirm', { gym: 'Iron Works' }));
    expect(screen.getByText(t(title))).toBeOnTheScreen();
    if (body) expect(screen.getByText(t(body))).toBeOnTheScreen();
    expect(onLinked).not.toHaveBeenCalled();
    expect(screen.queryByText(t('joinOpenCard'))).toBeNull();
    // a way out: another code, or not now
    expect(screen.getByText(t('joinTryAnother'))).toBeOnTheScreen();
    expect(screen.getByText(t('joinNotNow'))).toBeOnTheScreen();
  });

  it('after a refusal another code can be tried', async () => {
    await toPreview();
    jest
      .mocked(claimInvite)
      .mockResolvedValue({ status: 'rejected', reason: 'phone_mismatch' } as never);
    await press(tf('joinConfirm', { gym: 'Iron Works' }));
    await press(t('joinTryAnother'));
    expect(screen.getByLabelText(t('joinCodeLabel'))).toBeOnTheScreen();
  });

  it('a failure to reach the server on the claim leaves the preview so it can be tried again', async () => {
    await toPreview();
    jest.mocked(claimInvite).mockRejectedValueOnce(new Error('Network request failed'));
    await press(tf('joinConfirm', { gym: 'Iron Works' }));
    expect(screen.getByText(t('gymLinkErrOffline'))).toBeOnTheScreen();
    jest.mocked(claimInvite).mockResolvedValue(LINKED as never);
    await press(tf('joinConfirm', { gym: 'Iron Works' }));
    expect(screen.getByText(tf('joinDoneTitle', { gym: 'Iron Works' }))).toBeOnTheScreen();
  });

  it('offers Gym permissions once linked, when the host can open it', async () => {
    await toPreview();
    jest.mocked(claimInvite).mockResolvedValue(LINKED as never);
    await press(tf('joinConfirm', { gym: 'Iron Works' }));
    await press(t('permTitle'));
    expect(onOpenPermissions).toHaveBeenCalledWith({
      gymId: GYM,
      memberId: MEMBER,
      gymName: 'Iron Works',
    });
  });
});

describe('no trainer, body-sharing or diet control, in either theme and at 200% text', () => {
  it.each(schemes)(
    'the code, preview and done screens (%s) carry no switch and no health words',
    async (scheme) => {
      jest.mocked(lookupInvite).mockResolvedValue(VALID as never);
      jest.mocked(claimInvite).mockResolvedValue(LINKED as never);
      await open({ scheme, fontScale: 2 });
      const seen: string[] = [];
      const sweep = () => {
        expect(screen.queryAllByRole('switch')).toHaveLength(0);
        seen.push(JSON.stringify(screen.toJSON()));
      };
      sweep();
      typeCode(CODE);
      await press(t('joinContinue'));
      sweep();
      await press(tf('joinConfirm', { gym: 'Iron Works' }));
      sweep();
      for (const text of seen)
        expect(text).not.toMatch(/trainer|coach|diet|nutrition plan|share (my|your)/i);
    },
  );
});
