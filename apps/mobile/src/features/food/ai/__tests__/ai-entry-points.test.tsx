/**
 * G15.app: every personal AI entry point asks the server for the entitlement and the permission before it offers to start an
 * AI call. One block per entry point: describe (H-06), photograph (H-09), try again (H-07) and allow (K-08).
 */
import type { ReactElement } from 'react';
import { act, fireEvent, screen } from '@testing-library/react-native';
import type { AiAnalysis } from '@fitlog/domain';
import { FoodAiError } from '@/data/food-ai';
import { AiPermissionScreen } from '@/features/settings/AiPermissionScreen';
import { renderKit } from '@/ui/__tests__/kit-harness';
import { memberFixture } from '../../__tests__/food-fixtures';
import { FoodAiAnalysisScreen } from '../FoodAiAnalysisScreen';
import { FoodAiDescribeScreen } from '../FoodAiDescribeScreen';
import { FoodAiPhotoScreen } from '../FoodAiPhotoScreen';
import { pickPhoto, preparePhoto } from '../photo-prepare';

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
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: jest.requireActual('react-native').View,
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('expo-crypto', () => ({ randomUUID: () => '00000000-0000-4000-8000-000000000042' }));
const mockPush = jest.fn();
let mockFocus: () => void = () => {};
jest.mock('expo-router', () => ({
  useRouter: () => ({ replace: jest.fn(), push: mockPush, back: jest.fn(), canGoBack: () => true }),
  useLocalSearchParams: () => ({ id: '30000000-0000-4000-8000-000000000001' }),
  // As the real hook: run when the screen is shown, and again if the callback changes identity.
  useFocusEffect: (effect: () => void) => {
    jest.requireActual<typeof import('react')>('react').useEffect(effect, [effect]);
    mockFocus = effect;
  },
}));
const mockClient = {
  status: jest.fn(),
  consent: jest.fn(),
  submit: jest.fn(),
  retry: jest.fn(),
  get: jest.fn(),
  uploadPhoto: jest.fn(),
  confirm: jest.fn(),
};
jest.mock('@/data/food-ai', () => ({
  ...jest.requireActual('@/data/food-ai'),
  nativeFoodAi: () => mockClient,
}));
jest.mock('@/lib/supabase', () => ({ requireBackend: jest.fn() }));
jest.mock('@/features/settings/account-api', () => ({
  ...jest.requireActual('@/features/settings/account-api'),
  latestConsent: jest.fn(async () => null),
}));
jest.mock('expo-camera', () => ({
  CameraView: () => null,
  useCameraPermissions: () => [{ granted: true, canAskAgain: true }, jest.fn()],
}));
jest.mock('../photo-prepare', () => ({ pickPhoto: jest.fn(), preparePhoto: jest.fn() }));
const mockMember = memberFixture();
jest.mock('@/data/MemberProvider', () => ({ useMember: () => mockMember }));

const status = (entitled: boolean, consented: boolean) => ({
  entitled,
  consented,
  openJobs: 0,
  maxOpenJobs: 2,
});
const failed = {
  id: '30000000-0000-4000-8000-000000000001',
  kind: 'text',
  status: 'failed',
  text: 'two eggs',
  date: '2026-12-05',
  category: 'lunch',
  failureCode: 'TIMEOUT',
  deleted: false,
  candidates: [],
  confirmed: [],
} as unknown as AiAnalysis;

const flush = () => act(async () => {});
const button = (name: string) => screen.queryByRole('button', { name });
async function open(ui: ReactElement, entitled: boolean, consented: boolean) {
  mockClient.status.mockResolvedValue(status(entitled, consented));
  mockClient.get.mockResolvedValue(failed);
  await renderKit(ui);
  await flush();
}

beforeEach(() => {
  mockFocus = () => {};
  [mockPush, ...Object.values(mockClient)].forEach((m) => m.mockReset());
});

/** [entry point, screen, the control that would start an AI call] */
const GATED = [
  ['describe a meal', <FoodAiDescribeScreen key="d" />, 'Get suggestions'],
  ['photograph a meal', <FoodAiPhotoScreen key="p" />, 'Choose a photo'],
  ['try a failed analysis again', <FoodAiAnalysisScreen key="r" />, 'Try again'],
] as const;

describe.each(GATED)('%s', (_name, ui, start) => {
  test('without Pro it is locked: no control to start, the paywall and the manual way offered', async () => {
    await open(ui, false, true);
    expect(screen.getByTestId('food-ai-locked')).toBeOnTheScreen();
    expect(button(start)).toBeNull();
    expect(button('Add it yourself')).not.toBeNull();
    fireEvent.press(screen.getByRole('button', { name: 'See FitLog Pro' }));
    expect(mockPush).toHaveBeenCalledWith('/pro');
    for (const call of [mockClient.submit, mockClient.retry, mockClient.uploadPhoto])
      expect(call).not.toHaveBeenCalled();
  });

  test('without AI permission it asks for it first', async () => {
    await open(ui, true, false);
    expect(screen.getByText('Send meals to an AI service?')).toBeOnTheScreen();
    expect(button(start)).toBeNull();
  });

  test('with both, the control is there, and the server was asked once', async () => {
    await open(ui, true, true);
    expect(button(start)).not.toBeNull();
    expect(mockClient.status).toHaveBeenCalledTimes(1);
  });

  test('nothing starts while the server has not answered', async () => {
    mockClient.status.mockReturnValue(new Promise(() => {}));
    mockClient.get.mockResolvedValue(failed);
    await renderKit(ui);
    await flush();
    expect(screen.queryByRole('button', { name: start })).toBeNull();
    expect(screen.getByText('Checking AI access')).toBeOnTheScreen();
  });

  test('after buying on the paywall, coming back reads the plan again', async () => {
    await open(ui, false, true);
    await act(async () => mockFocus());
    mockClient.status.mockResolvedValue(status(true, true));
    await act(async () => mockFocus());
    await flush();
    expect(button(start)).not.toBeNull();
  });
});

describe('Pro ending while the screen is open', () => {
  const lose = () => {
    mockClient.status.mockResolvedValue(status(false, true));
    return Promise.reject(new FoodAiError('pro_required'));
  };

  test('describe: the refusal locks the screen', async () => {
    await open(<FoodAiDescribeScreen />, true, true);
    mockClient.submit.mockImplementation(lose);
    fireEvent.changeText(screen.getByLabelText('What did you eat?'), 'two eggs');
    fireEvent.press(screen.getByRole('button', { name: 'Get suggestions' }));
    await flush();
    await flush();
    expect(screen.getByTestId('food-ai-locked')).toBeOnTheScreen();
  });

  test('photograph: the refusal locks the screen', async () => {
    await open(<FoodAiPhotoScreen />, true, true);
    jest.mocked(pickPhoto).mockResolvedValue('file://picked.jpg');
    jest.mocked(preparePhoto).mockResolvedValue({
      bytes: new Uint8Array([1]),
      previewUri: 'file://prepared.jpg',
      dispose: jest.fn(),
    });
    fireEvent.press(screen.getByRole('button', { name: 'Choose a photo' }));
    await flush();
    mockClient.uploadPhoto.mockImplementation(lose);
    fireEvent.press(screen.getByRole('button', { name: 'Send photo' }));
    await flush();
    await flush();
    expect(screen.getByTestId('food-ai-locked')).toBeOnTheScreen();
  });

  test('try again: the refusal locks the screen', async () => {
    await open(<FoodAiAnalysisScreen />, true, true);
    mockClient.retry.mockImplementation(lose);
    fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    await flush();
    await flush();
    expect(screen.getByTestId('food-ai-locked')).toBeOnTheScreen();
  });
});

describe('allow AI suggestions (K-08)', () => {
  test('without Pro it cannot be allowed; the paywall is offered', async () => {
    await open(<AiPermissionScreen />, false, false);
    expect(button('Allow AI suggestions')).toBeNull();
    fireEvent.press(screen.getByRole('button', { name: 'See FitLog Pro' }));
    expect(mockPush).toHaveBeenCalledWith('/pro');
    expect(mockClient.consent).not.toHaveBeenCalled();
  });

  test('with Pro it can be, and no paywall is shown', async () => {
    await open(<AiPermissionScreen />, true, false);
    expect(button('Allow AI suggestions')).not.toBeNull();
    expect(button('See FitLog Pro')).toBeNull();
  });

  test('after buying on the paywall, coming back reads the plan again', async () => {
    await open(<AiPermissionScreen />, false, false);
    await act(async () => mockFocus());
    mockClient.status.mockResolvedValue(status(true, false));
    await act(async () => mockFocus());
    await flush();
    expect(button('Allow AI suggestions')).not.toBeNull();
  });
});

test('AC44: after Pro ends a ready proposal is still confirmed, with no new AI call', async () => {
  const ready = {
    ...failed,
    status: 'ready',
    failureCode: null,
    dismissed: false,
    candidates: [
      {
        id: '10000000-0000-4000-8000-000000000001',
        name: 'Egg, boiled',
        quantity: 2,
        unit: 'piece',
        foodId: null,
        foodVersion: null,
        nutrients: { kcal: 156, protein: 12, carbs: 1, fat: 11, fibre: null },
        detectionConfidence: 0.93,
        resolution: 'model',
        assumptions: [],
        userCorrected: false,
      },
    ],
  } as unknown as AiAnalysis;
  mockClient.status.mockResolvedValue(status(false, true));
  mockClient.get.mockResolvedValue(ready);
  await renderKit(<FoodAiAnalysisScreen />);
  await flush();
  expect(screen.queryByTestId('food-ai-locked')).toBeNull();
  mockClient.confirm.mockResolvedValue({ ...ready, confirmed: [] });
  fireEvent.press(screen.getByRole('button', { name: 'Add ticked items' }));
  await flush();
  expect(mockClient.confirm).toHaveBeenCalledTimes(1);
  expect(mockClient.retry).not.toHaveBeenCalled();
  expect(mockClient.submit).not.toHaveBeenCalled();
});
