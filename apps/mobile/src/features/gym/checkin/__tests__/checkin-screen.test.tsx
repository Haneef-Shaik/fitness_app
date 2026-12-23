import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { setCurrentLocale, t, tf } from '@/lib/i18n';
import { renderKit, schemes } from '@/ui/__tests__/kit-harness';
import { createMemberStore } from '@/data/member-store';
import { emptyMemberData, type LocalCache, type Profile } from '@/data/types';
import { gymCheckin } from '@/data/gym-visits-api';
import { checkinEntries } from '@/data/gym-checkin-outbox';
import { saveCachedCard } from '@/data/gym-card-cache';
import { GymCheckinScreen } from '../GymCheckinScreen';

// N-02 (scan) and N-03 (the result) for a linked member (G19.app, PRD 15.1). The durable local record comes before any answer from
// the network; a poster of another gym or no poster at all is told apart; the app never says "verified" for a self check-in; and
// it asks for the camera only, never for a location.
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
let mockUuid = 0;
jest.mock('expo-crypto', () => ({
  randomUUID: () => `00000000-0000-4000-8000-${String(++mockUuid).padStart(12, '7')}`,
}));
const GYM = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const MAC = '0123456789abcdef0123456789abcdef';
const POSTER = `FLP1.${GYM}.3.${MAC}`;
const mockPush = jest.fn();
const mockReplace = jest.fn();
const mockBack = jest.fn();
let mockParams: Record<string, string> = { gymId: GYM };
jest.mock('expo-router', () => ({
  useRouter: () => ({
    push: mockPush,
    replace: mockReplace,
    back: mockBack,
    canGoBack: () => true,
  }),
  useLocalSearchParams: () => mockParams,
}));
jest.mock('@/data/gym-visits-api', () => ({ gymCheckin: jest.fn() }));

// The camera: a permission the test sets, and the props the screen gave the preview so a test can "scan".
let mockPermission: { granted: boolean; canAskAgain: boolean } | null = null;
const mockRequest = jest.fn(async () => ({ granted: true, canAskAgain: true }));
let mockCameraProps: { onBarcodeScanned?: (e: { data: string }) => void } | null = null;
jest.mock('expo-camera', () => ({
  CameraView: (props: { onBarcodeScanned?: (e: { data: string }) => void }) => {
    mockCameraProps = props;
    return null;
  },
  useCameraPermissions: () => [mockPermission, mockRequest],
}));

let mockStore: ReturnType<typeof newStore>;
jest.mock('@/data/MemberProvider', () => ({
  useMember: () => ({
    store: mockStore,
    profile: { id: USER, locale: 'en', timezone: 'Asia/Kolkata' },
  }),
}));
const USER = '00000000-0000-4000-8000-0000000000aa';
const profile: Profile = {
  id: USER,
  displayName: 'Asha',
  timezone: 'Asia/Kolkata',
  locale: 'en',
  weightUnit: 'kg',
  lengthUnit: 'cm',
  weeklyGoal: 3,
};
function newStore() {
  let saved: Awaited<ReturnType<LocalCache['read']>> = null;
  const cache: LocalCache = {
    read: async () => saved,
    write: async (data, operations, drafts) => {
      saved = structuredClone({ data, operations, drafts });
    },
    park: async () => 0,
    restoreParked: async () => 0,
    clear: async () => {},
    close: async () => {},
  };
  return createMemberStore(
    profile,
    cache,
    { load: async () => emptyMemberData(), send: async () => ({}), assertOwner: async () => {} },
    () => '00000000-0000-4000-8000-000000000999',
  );
}
const answer = (over: Record<string, unknown> = {}) => ({
  eventId: '00000000-0000-4000-8000-000000000a01',
  visitId: '00000000-0000-4000-8000-000000000a01',
  occurredAt: '2026-12-21T05:00:00.000Z',
  localDate: '2026-12-21',
  verification: 'unverified',
  eligible: false,
  reasons: ['unverified'],
  eligibilityVersion: 1,
  counted: true,
  duplicate: false,
  ...over,
});
const refusal = (code: string, hint: string) =>
  Object.assign(new Error('words from the server'), { code, hint });
const scan = (data: string) => act(async () => void mockCameraProps?.onBarcodeScanned?.({ data }));
async function show(scheme: 'dark' | 'light' = 'dark', fontScale = 1) {
  const view = await renderKit(<GymCheckinScreen />, { scheme, fontScale });
  await act(async () => {});
  return view;
}

beforeEach(async () => {
  setCurrentLocale('en');
  mockPush.mockReset();
  mockReplace.mockReset();
  mockBack.mockReset();
  mockRequest.mockClear();
  mockParams = { gymId: GYM };
  mockPermission = { granted: true, canAskAgain: true };
  mockCameraProps = null;
  mockStore = newStore();
  jest.mocked(gymCheckin).mockReset();
  jest.mocked(gymCheckin).mockReturnValue(new Promise(() => {}));
  delete process.env.EXPO_PUBLIC_G19_PROBE;
  await saveCachedCard(mockStore, {
    gym: { id: GYM, name: 'Iron Works', timezone: 'Asia/Kolkata' },
    memberNumber: 30,
    memberName: 'Asha Rao',
    permissions: { linkedSince: null, utilityMessages: true },
    memberships: [],
    receipts: [],
    visits: [],
    freezes: [],
    balance: { duePaise: 0, creditPaise: 0 },
  });
});

describe('N-02: the camera', () => {
  it('explains why the camera is wanted before asking, and asks for nothing else', async () => {
    mockPermission = { granted: false, canAskAgain: true };
    await show();
    expect(screen.getByText(t('checkinPrimerTitle'))).toBeOnTheScreen();
    expect(screen.getByText(t('checkinPrimerBody'))).toBeOnTheScreen();
    expect(mockCameraProps).toBeNull();
    fireEvent.press(screen.getByText(t('checkinAllowCamera')));
    expect(mockRequest).toHaveBeenCalledTimes(1);
  });

  it('with the camera off, says so and still allows a check-in without a scan', async () => {
    mockPermission = { granted: false, canAskAgain: false };
    await show();
    expect(screen.getByText(t('checkinCameraOff'))).toBeOnTheScreen();
    fireEvent.press(screen.getByText(t('checkinWithoutScan')));
    await act(async () => {});
    const [entry] = checkinEntries(mockStore, GYM);
    expect(entry).toMatchObject({ status: 'pending' });
    expect(entry?.poster).toBeUndefined();
    expect(screen.getByText(t('checkinSavedTitle'))).toBeOnTheScreen();
  });

  it('while the permission is being read, shows a loading state, not the primer', async () => {
    mockPermission = null;
    await show();
    expect(screen.getByText(t('checkinCameraLoading'))).toBeOnTheScreen();
    expect(screen.queryByText(t('checkinAllowCamera'))).toBeNull();
  });
});

describe('N-03: a scan is saved on the phone before anything is asked of the network', () => {
  it('shows "saved on this phone" at once, with the answer of the network still pending', async () => {
    await show();
    await scan(POSTER);
    expect(checkinEntries(mockStore, GYM)).toHaveLength(1);
    expect(screen.getByText(t('checkinSavedTitle'))).toBeOnTheScreen();
    expect(screen.getByText(tf('checkinSavedBody', { gym: 'Iron Works' }))).toBeOnTheScreen();
    expect(screen.getByText(t('visitStandingPending'))).toBeOnTheScreen();
    expect(screen.getByText(t('checkinOwnWorkout'))).toBeOnTheScreen();
  });

  it('two detections of the same poster in one go are one check-in', async () => {
    await show();
    await act(async () => {
      mockCameraProps?.onBarcodeScanned?.({ data: POSTER });
      mockCameraProps?.onBarcodeScanned?.({ data: POSTER });
    });
    expect(checkinEntries(mockStore, GYM)).toHaveLength(1);
  });

  it('a further detection after the check-in was saved is not a second check-in', async () => {
    await show();
    await scan(POSTER);
    await act(async () => {
      mockCameraProps?.onBarcodeScanned?.({ data: POSTER });
    });
    await act(async () => {
      mockCameraProps?.onBarcodeScanned?.({ data: `FLP1.${GYM}.3.${MAC}` });
    });
    expect(checkinEntries(mockStore, GYM)).toHaveLength(1);
  });

  it('a poster of another gym is told apart from a QR that is not a poster, and neither is stored', async () => {
    await show();
    await scan(`FLP1.${OTHER}.3.${MAC}`);
    expect(screen.getByText(t('checkinWrongGym'))).toBeOnTheScreen();
    await scan('https://example.com/?x=1');
    expect(screen.getByText(t('checkinBadPoster'))).toBeOnTheScreen();
    expect(checkinEntries(mockStore, GYM)).toHaveLength(0);
  });

  it('a scan that fails can be followed by another', async () => {
    await show();
    await scan('nonsense');
    await scan(POSTER);
    expect(checkinEntries(mockStore, GYM)).toHaveLength(1);
  });
});

describe('N-03: what the answer says, and no more', () => {
  async function scanAndAnswer(result: Record<string, unknown> | Error) {
    jest.mocked(gymCheckin).mockReset();
    if (result instanceof Error) jest.mocked(gymCheckin).mockRejectedValue(result);
    else jest.mocked(gymCheckin).mockResolvedValue(result as never);
    await show();
    await scan(POSTER);
    await waitFor(() => expect(screen.queryByText(t('checkinSavedTitle'))).toBeNull());
  }

  it('an unverified answer says Unverified and never "verified"', async () => {
    await scanAndAnswer(answer());
    expect(screen.getByText(tf('checkinSentTitle', { gym: 'Iron Works' }))).toBeOnTheScreen();
    expect(screen.getByText(t('visitStandingUnverified'))).toBeOnTheScreen();
    expect(screen.getByText(t('checkinSentUnverified'))).toBeOnTheScreen();
    expect(screen.queryByText(/^verified$/i)).toBeNull();
  });

  it('a self-verified answer says Self check-in, not plain verified', async () => {
    await scanAndAnswer(answer({ verification: 'self_verified', eligible: true, reasons: [] }));
    expect(screen.getByText(t('visitStandingSelf'))).toBeOnTheScreen();
    expect(screen.getByText(t('checkinSentCounted'))).toBeOnTheScreen();
  });

  it('a second visit on the day says it is kept as a record', async () => {
    await scanAndAnswer(answer({ duplicate: true, counted: false }));
    expect(screen.getByText(t('checkinSentDuplicate'))).toBeOnTheScreen();
  });

  it('a time under review says the gym will look at it', async () => {
    await scanAndAnswer(
      answer({ verification: 'needs_review', reasons: ['time_review'], counted: false }),
    );
    expect(screen.getByText(t('visitStandingAttention'))).toBeOnTheScreen();
    expect(screen.getByText(t('checkinSentReview'))).toBeOnTheScreen();
  });

  it.each([
    ['poster_revoked', 'checkinHintPosterRevoked'],
    ['poster_invalid', 'checkinHintPosterInvalid'],
    ['link_revoked', 'checkinHintLinkRevoked'],
    ['too_many_checkins', 'checkinHintTooMany'],
    ['future_time', 'checkinHintFutureTime'],
  ] as const)('%s is Needs attention with its own words, never the server’s', async (hint, key) => {
    await scanAndAnswer(refusal('PT422', hint));
    expect(screen.getByText(t('checkinAttentionTitle'))).toBeOnTheScreen();
    expect(screen.getByText(t(key))).toBeOnTheScreen();
    expect(screen.queryByText(/words from the server/)).toBeNull();
  });

  it('a refusal with no named reason can be sent again, and the screen follows it', async () => {
    await scanAndAnswer(refusal('42501', ''));
    jest.mocked(gymCheckin).mockResolvedValue(answer() as never);
    await act(async () => {
      fireEvent.press(screen.getByText(t('visitSendAgain')));
    });
    await waitFor(() =>
      expect(screen.getByText(tf('checkinSentTitle', { gym: 'Iron Works' }))).toBeOnTheScreen(),
    );
    expect(checkinEntries(mockStore, GYM)).toHaveLength(1);
    expect(mockBack).not.toHaveBeenCalled();
  });

  it('a refusal with a named reason offers no Send again', async () => {
    await scanAndAnswer(refusal('PT422', 'poster_revoked'));
    expect(screen.queryByText(t('visitSendAgain'))).toBeNull();
  });

  it('removing a refused check-in takes it off the phone and goes back', async () => {
    await scanAndAnswer(refusal('PT422', 'poster_revoked'));
    fireEvent.press(screen.getByText(t('checkinRemove')));
    await act(async () => {});
    expect(checkinEntries(mockStore, GYM)).toHaveLength(0);
    expect(mockBack).toHaveBeenCalled();
  });
});

describe('the build with no probe has no way to type a poster in', () => {
  it('shows no poster text field by default', async () => {
    await show();
    expect(screen.queryByLabelText('G19 test poster text')).toBeNull();
  });

  it('a probe build has the field, and its text takes the same path as a scan', async () => {
    process.env.EXPO_PUBLIC_G19_PROBE = '1';
    await show();
    fireEvent.changeText(screen.getByLabelText('G19 test poster text'), POSTER);
    fireEvent.press(screen.getByText('G19 test scan'));
    await act(async () => {});
    expect(checkinEntries(mockStore, GYM)[0]).toMatchObject({ poster: POSTER, status: 'pending' });
  });
});

describe('nothing here knows where a person is', () => {
  it('the screen text never offers or asks for a location', async () => {
    mockPermission = { granted: false, canAskAgain: true };
    await show();
    const text = JSON.stringify(screen.toJSON());
    expect(text).not.toMatch(/gps|latitude|longitude|nearby|current location/i);
  });
});

describe('both themes, 200% text, Hindi', () => {
  it.each(schemes.flatMap((scheme) => [1, 2].map((scale) => [scheme, scale] as const)))(
    'draws the scan and the result in the %s theme at %sx text',
    async (scheme, scale) => {
      await show(scheme, scale);
      await scan(POSTER);
      expect(screen.getByText(t('checkinSavedTitle'))).toBeOnTheScreen();
    },
  );

  it('speaks Hindi', async () => {
    setCurrentLocale('hi');
    mockPermission = { granted: false, canAskAgain: true };
    await show();
    expect(screen.getByText(t('checkinPrimerTitle'))).toBeOnTheScreen();
    expect(t('checkinPrimerTitle')).toMatch(/[\u0900-\u097F]/);
  });
});
