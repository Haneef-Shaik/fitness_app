/** AI-3: the food AI screens. Locked and consent states, the draft that survives, processing, review, failure. */
import { act, fireEvent, screen } from '@testing-library/react-native';
import type { AiAnalysis, AiCandidate } from '@fitlog/domain';
import { FoodAiError } from '@/data/food-ai';
import { noticeRoute } from '@/features/today/notification-text';
import { renderKit, words } from '@/ui/__tests__/kit-harness';
import { food, memberFixture } from '../../__tests__/food-fixtures';
import { FoodAiAnalysisScreen } from '../FoodAiAnalysisScreen';
import { FoodAiDescribeScreen } from '../FoodAiDescribeScreen';
import { FoodAiHistoryScreen } from '../FoodAiHistoryScreen';
import { FoodAiPhotoScreen } from '../FoodAiPhotoScreen';
import { preparePhoto } from '../photo-prepare';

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
jest.mock('expo-crypto', () => {
  let n = 0;
  return { randomUUID: () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}` };
});
const mockReplace = jest.fn();
const mockPush = jest.fn();
let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  useRouter: () => ({
    replace: mockReplace,
    push: mockPush,
    back: jest.fn(),
    canGoBack: () => true,
  }),
  useLocalSearchParams: () => mockParams,
  useFocusEffect: jest.fn(),
}));
const mockClient = {
  status: jest.fn(),
  consent: jest.fn(),
  submit: jest.fn(),
  retry: jest.fn(),
  get: jest.fn(),
  list: jest.fn(),
  cancel: jest.fn(),
  dismiss: jest.fn(),
  remove: jest.fn(),
  confirm: jest.fn(),
  uploadPhoto: jest.fn(),
};
jest.mock('@/data/food-ai', () => ({
  ...jest.requireActual('@/data/food-ai'),
  nativeFoodAi: () => mockClient,
}));
let mockSold = false;
jest.mock('@/features/pro/store-adapter', () => ({
  ...jest.requireActual('@/features/pro/store-adapter'),
  billingStore: () => (mockSold ? {} : null),
}));
jest.mock('@/lib/supabase', () => ({ requireBackend: jest.fn() }));
let mockPermission: { granted: boolean; canAskAgain: boolean } | null = null;
jest.mock('expo-camera', () => ({
  CameraView: () => null,
  useCameraPermissions: () => [mockPermission, jest.fn()],
}));
const mockDispose = jest.fn();
jest.mock('../photo-prepare', () => ({
  pickPhoto: jest.fn(async () => 'file://picked.jpg'),
  preparePhoto: jest.fn(async () => ({
    bytes: new Uint8Array([1]),
    previewUri: 'file://prepared.jpg',
    dispose: mockDispose,
  })),
}));
let mockMember = memberFixture();
jest.mock('@/data/MemberProvider', () => ({ useMember: () => mockMember }));

const ID = '30000000-0000-4000-8000-000000000001';
const STATUS = { entitled: true, consented: true, openJobs: 0, maxOpenJobs: 2 };
const egg: AiCandidate = {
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
};
const sabzi: AiCandidate = {
  ...egg,
  id: '10000000-0000-4000-8000-000000000002',
  name: 'Sabzi',
  quantity: null,
  unit: null,
  nutrients: { kcal: null, protein: null, carbs: null, fat: null, fibre: null },
  detectionConfidence: 0.3,
};
const analysis = (over: Partial<AiAnalysis> = {}): AiAnalysis => ({
  id: ID,
  kind: 'text',
  status: 'ready',
  text: 'two eggs and sabzi',
  assetId: null,
  date: '2026-12-05',
  category: 'lunch',
  timezone: 'Asia/Kolkata',
  acceptedAt: '2026-12-05T06:00:00Z',
  finishedAt: null,
  deadline: '2026-12-05T06:05:00Z',
  model: 'test',
  promptVersion: 'food-v1',
  failureCode: null,
  cancelRequested: false,
  retryOf: null,
  dismissed: false,
  deleted: false,
  proposalVersion: 1,
  candidates: [egg, sabzi],
  confirmed: [],
  ...over,
});

beforeEach(() => {
  jest.useFakeTimers().setSystemTime(new Date('2026-12-05T06:00:00Z'));
  Object.values(mockClient).forEach((fn) => fn.mockReset());
  mockReplace.mockReset();
  mockPush.mockReset();
  mockDispose.mockReset();
  mockPermission = null;
  mockSold = false;
  mockMember = memberFixture();
  mockParams = { category: 'lunch', date: '2026-12-05' };
  mockClient.status.mockResolvedValue(STATUS);
});
afterEach(() => jest.useRealTimers());

const flush = () => act(async () => {});
const show = async (ui: Parameters<typeof renderKit>[0]) => {
  await renderKit(ui);
  await flush();
};
const press = async (name: string | RegExp) => {
  await act(async () => {
    fireEvent.press(screen.getByRole('button', { name }));
  });
};
const type = (label: string, value: string) =>
  fireEvent.changeText(screen.getByLabelText(label), value);

describe('Describe (H-06)', () => {
  it('while no store sells Pro, says so plainly and puts the free way first', async () => {
    mockClient.status.mockResolvedValue({ ...STATUS, entitled: false });
    await show(<FoodAiDescribeScreen />);
    expect(screen.getByText('FitLog Pro isn’t on sale yet')).toBeOnTheScreen();
    expect(
      screen
        .getAllByRole('button', { name: /Add it yourself|See FitLog Pro/ })
        .map((button) => button.props.accessibilityLabel),
    ).toEqual(['Add it yourself', 'See FitLog Pro']);
  });

  it('without a plan shows the locked state and the manual way, and sends nothing', async () => {
    mockSold = true;
    mockClient.status.mockResolvedValue({ ...STATUS, entitled: false });
    await show(<FoodAiDescribeScreen />);
    expect(screen.getByTestId('food-ai-locked')).toBeOnTheScreen();
    expect(screen.queryByText('FitLog Pro isn’t on sale yet')).toBeNull();
    expect(screen.queryByLabelText('What did you eat?')).toBeNull();
    await press('Add it yourself');
    expect(mockReplace).toHaveBeenCalledWith({
      pathname: '/food-quick',
      params: { category: 'lunch', date: '2026-12-05' },
    });
  });

  it('asks permission first, and shows the form only once it is given', async () => {
    mockClient.status.mockResolvedValue({ ...STATUS, consented: false });
    mockClient.consent.mockResolvedValue(STATUS);
    await show(<FoodAiDescribeScreen />);
    expect(screen.queryByLabelText('What did you eat?')).toBeNull();
    expect(mockClient.consent).not.toHaveBeenCalled();
    await press('Allow AI suggestions');
    expect(mockClient.consent).toHaveBeenCalledWith('accepted');
    expect(screen.getByLabelText('What did you eat?')).toBeOnTheScreen();
  });

  it('keeps the words after a refusal, sends the same ids again, then follows the analysis', async () => {
    mockClient.submit
      .mockRejectedValueOnce(new FoodAiError('cap'))
      .mockResolvedValueOnce(analysis({ status: 'queued' }));
    await show(<FoodAiDescribeScreen />);
    type('What did you eat?', 'two eggs');
    await press('Get suggestions');
    expect(screen.getByText(/paused for today/)).toBeOnTheScreen();
    expect(screen.getByDisplayValue('two eggs')).toBeOnTheScreen();
    await press('Get suggestions');
    const [first, second] = mockClient.submit.mock.calls.map((c) => c[0]);
    expect(second).toEqual(first);
    expect(mockReplace).toHaveBeenCalledWith({
      pathname: '/food-ai-analysis',
      params: { id: ID },
    });
  });

  it('new words are a new request, and a lost permission brings the question back', async () => {
    mockClient.submit.mockRejectedValue(new FoodAiError('consent_required'));
    await show(<FoodAiDescribeScreen />);
    type('What did you eat?', 'two eggs');
    mockClient.status.mockResolvedValue({ ...STATUS, consented: false });
    await press('Get suggestions');
    expect(screen.getByRole('button', { name: 'Allow AI suggestions' })).toBeOnTheScreen();
    mockClient.status.mockResolvedValue(STATUS);
    mockClient.consent.mockResolvedValue(STATUS);
    await press('Allow AI suggestions');
    expect(screen.getByDisplayValue('two eggs')).toBeOnTheScreen();
    type('What did you eat?', 'three eggs');
    await press('Get suggestions');
    const [first, second] = mockClient.submit.mock.calls.map((c) => c[0]);
    expect(second.id).not.toBe(first.id);
    expect(second.operationId).not.toBe(first.operationId);
  });

  it('without a connection keeps the form and what was typed', async () => {
    mockClient.status.mockRejectedValue(new FoodAiError('offline'));
    await show(<FoodAiDescribeScreen />);
    type('What did you eat?', 'two eggs');
    expect(screen.getByDisplayValue('two eggs')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Add it yourself' })).toBeOnTheScreen();
  });

  it('offers the manual way while the access check fails', async () => {
    mockClient.status.mockRejectedValue(new FoodAiError('failed'));
    await show(<FoodAiDescribeScreen />);
    expect(screen.getByRole('button', { name: 'Add it yourself' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeOnTheScreen();
  });
});

describe('Photo (H-09)', () => {
  it('uploads nothing until "Send photo", then submits the uploaded asset', async () => {
    mockClient.uploadPhoto.mockResolvedValue('40000000-0000-4000-8000-000000000001');
    mockClient.submit.mockResolvedValue(analysis({ status: 'queued', kind: 'photo' }));
    await show(<FoodAiPhotoScreen />);
    await press('Choose a photo');
    expect(mockClient.uploadPhoto).not.toHaveBeenCalled();
    await press('Send photo');
    expect(mockClient.submit.mock.calls[0]![0]).toMatchObject({
      kind: 'photo',
      assetId: '40000000-0000-4000-8000-000000000001',
    });
    expect(mockReplace).toHaveBeenCalled();
  });

  it('a send that lost its answer goes again with the same ids, so there is one result', async () => {
    mockClient.uploadPhoto.mockResolvedValue('40000000-0000-4000-8000-000000000001');
    mockClient.submit.mockRejectedValue(new FoodAiError('offline'));
    await show(<FoodAiPhotoScreen />);
    await press('Choose a photo');
    await press('Send photo');
    await press('Send photo');
    const [first, second] = mockClient.submit.mock.calls.map((c) => c[0]);
    expect(second).toEqual(first);
    const [one, two] = mockClient.uploadPhoto.mock.calls.map((c) => c[0].intentId);
    expect(two).toBe(one);
    expect(mockDispose).not.toHaveBeenCalled();
  });

  it('keeps the picture after a failed send, and starts a new reservation after a refused one', async () => {
    mockClient.uploadPhoto.mockRejectedValue(new FoodAiError('rejected'));
    await show(<FoodAiPhotoScreen />);
    await press('Choose a photo');
    await press('Send photo');
    expect(screen.getByRole('button', { name: 'Send photo' })).toBeOnTheScreen();
    await press('Send photo');
    const [first, second] = mockClient.uploadPhoto.mock.calls.map((c) => c[0].intentId);
    expect(second).not.toBe(first);
    // New ids, same picture: its file is still on screen and must not have been deleted.
    expect(mockDispose).not.toHaveBeenCalled();
    await press('Use another photo');
    expect(mockDispose).toHaveBeenCalledTimes(1);
  });
});

describe('Photo (H-09), when the screen goes while a picture is being prepared', () => {
  // Signing out unmounts the screen: nothing would ever show or delete the prepared copy of the meal photo.
  it('deletes the prepared copy as soon as it arrives', async () => {
    let arrive!: (photo: Awaited<ReturnType<typeof preparePhoto>>) => void;
    jest
      .mocked(preparePhoto)
      .mockImplementationOnce(() => new Promise((resolve) => (arrive = resolve)));
    const view = await renderKit(<FoodAiPhotoScreen />);
    await flush();
    await press('Choose a photo');
    view.unmount();
    expect(mockDispose).not.toHaveBeenCalled();
    await act(async () => {
      arrive({ bytes: new Uint8Array([1]), previewUri: 'file://late.jpg', dispose: mockDispose });
    });
    expect(mockDispose).toHaveBeenCalledTimes(1);
  });
});

describe('Analysis (H-07, H-08)', () => {
  beforeEach(() => {
    mockParams = { id: ID };
  });

  it('shows processing with what was sent, reads again, and can cancel', async () => {
    mockClient.get.mockResolvedValue(analysis({ status: 'processing', candidates: [] }));
    mockClient.cancel.mockResolvedValue(
      analysis({ status: 'processing', candidates: [], cancelRequested: true }),
    );
    await show(<FoodAiAnalysisScreen />);
    expect(screen.getByText('two eggs and sabzi')).toBeOnTheScreen();
    await act(async () => jest.advanceTimersByTime(2_100));
    expect(mockClient.get.mock.calls.length).toBeGreaterThan(1);
    await press('Cancel analysis');
    expect(mockClient.cancel).toHaveBeenCalledWith(ID);
    expect(screen.queryByRole('button', { name: 'Cancel analysis' })).toBeNull();
  });

  it('starts unsure rows unticked and confirms only what is ticked', async () => {
    mockClient.get.mockResolvedValue(analysis());
    mockClient.confirm.mockImplementation(async (command) =>
      analysis({
        confirmed: command.items.map((i: { candidateId: string; mealItemId: string }) => ({
          candidateId: i.candidateId,
          mealItemId: i.mealItemId,
          corrected: false,
        })),
      }),
    );
    await show(<FoodAiAnalysisScreen />);
    expect(screen.getByText('Likely')).toBeOnTheScreen();
    expect(screen.getByText('Unsure')).toBeOnTheScreen();
    expect(mockClient.confirm).not.toHaveBeenCalled();
    await press('Add ticked items');
    expect(mockClient.confirm.mock.calls[0]![0].items.map((i: { name: string }) => i.name)).toEqual(
      ['Egg, boiled'],
    );
    expect(screen.getByText('Added to your diary')).toBeOnTheScreen();
    expect(mockMember.store.sync).toHaveBeenCalled();
  });

  it('a lost confirmation keeps the review, and sending again reuses the same ids', async () => {
    mockClient.get.mockResolvedValue(analysis({ candidates: [egg] }));
    mockClient.confirm.mockRejectedValue(new FoodAiError('offline'));
    await show(<FoodAiAnalysisScreen />);
    await press('Add ticked items');
    await press('Add ticked items');
    const [first, second] = mockClient.confirm.mock.calls.map((c) => c[0]);
    expect(second).toEqual(first);
    expect(screen.getByText(/need a connection/)).toBeOnTheScreen();
  });

  it('corrects a row from the member’s own food list', async () => {
    mockMember = memberFixture();
    mockMember.data.foods = [food({ name: 'Paneer, raw' })];
    mockClient.get.mockResolvedValue(analysis({ candidates: [egg] }));
    mockClient.confirm.mockResolvedValue(analysis({ candidates: [egg] }));
    await show(<FoodAiAnalysisScreen />);
    await press('Edit Egg, boiled');
    type('Search your foods', 'paneer');
    await press(/Paneer, raw/);
    await press('Done');
    await press('Add ticked items');
    expect(mockClient.confirm.mock.calls[0]![0].items[0]).toMatchObject({
      name: 'Paneer, raw',
      foodId: mockMember.data.foods[0]!.id,
      quantity: 100,
      unit: 'g',
    });
  });

  it('names the ticked row that cannot be logged yet and sends nothing', async () => {
    mockClient.get.mockResolvedValue(analysis({ candidates: [egg] }));
    await show(<FoodAiAnalysisScreen />);
    await press('Edit Egg, boiled');
    type('Quantity', '');
    await press('Done');
    await press('Add ticked items');
    expect(screen.getByText(/Give Egg, boiled a name/)).toBeOnTheScreen();
    expect(mockClient.confirm).not.toHaveBeenCalled();
  });

  it('a failure keeps the input and the manual way, and Retry follows the new analysis', async () => {
    mockClient.get.mockResolvedValue(
      analysis({ status: 'failed', failureCode: 'TIMEOUT', candidates: [] }),
    );
    mockClient.retry.mockResolvedValue(analysis({ id: '30000000-0000-4000-8000-000000000002' }));
    await show(<FoodAiAnalysisScreen />);
    expect(screen.getByText(/It took too long/)).toBeOnTheScreen();
    expect(screen.getByText('two eggs and sabzi')).toBeOnTheScreen();
    await press('Add it yourself');
    expect(mockReplace).toHaveBeenCalledWith({
      pathname: '/food-quick',
      params: { category: 'lunch', date: '2026-12-05' },
    });
    await press('Try again');
    expect(mockReplace).toHaveBeenCalledWith({
      pathname: '/food-ai-analysis',
      params: { id: '30000000-0000-4000-8000-000000000002' },
    });
  });

  it('discards on request, and offers nothing to add when nothing is ticked', async () => {
    mockClient.get.mockResolvedValue(analysis({ candidates: [sabzi] }));
    mockClient.dismiss.mockResolvedValue(analysis({ dismissed: true }));
    await show(<FoodAiAnalysisScreen />);
    expect(screen.getByRole('button', { name: 'Add ticked items' })).toBeDisabled();
    expect(screen.getByText('Tick at least one item to add.')).toBeOnTheScreen();
    await press('Discard suggestions');
    expect(mockClient.dismiss).toHaveBeenCalledWith(ID);
    expect(mockReplace).toHaveBeenCalledWith('/food');
  });

  it('keeps asking after a passing failure', async () => {
    mockClient.get
      .mockRejectedValueOnce(new FoodAiError('failed'))
      .mockResolvedValue(analysis({ candidates: [egg] }));
    await show(<FoodAiAnalysisScreen />);
    await act(async () => jest.advanceTimersByTime(6_100));
    expect(screen.getByRole('button', { name: 'Add ticked items' })).toBeOnTheScreen();
  });

  it('a deleted analysis shows no kept input', async () => {
    mockClient.get.mockResolvedValue(analysis({ deleted: true, text: null, candidates: [] }));
    await show(<FoodAiAnalysisScreen />);
    expect(screen.getByText('This analysis is no longer here.')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  it('says why it cannot read an analysis, without server words', async () => {
    mockClient.get.mockRejectedValue(new FoodAiError('not_found'));
    await show(<FoodAiAnalysisScreen />);
    expect(screen.getByText('This analysis is no longer here.')).toBeOnTheScreen();
    expect(words().join(' ')).not.toContain('food-ai:');
  });
});

describe('History (H-18)', () => {
  it('lists, deletes after asking, and turns the permission off', async () => {
    mockClient.list.mockResolvedValue([analysis()]);
    mockClient.remove.mockResolvedValue(undefined);
    mockClient.consent.mockResolvedValue({ ...STATUS, consented: false });
    await show(<FoodAiHistoryScreen />);
    expect(screen.getByText('two eggs and sabzi')).toBeOnTheScreen();
    expect(screen.getByText(/Ready to check · Sent .* · Model test food-v1/)).toBeOnTheScreen();
    await press('Delete');
    expect(mockClient.remove).not.toHaveBeenCalled();
    const confirm = screen.getAllByRole('button', { name: 'Delete' }).at(-1)!;
    await act(async () => {
      fireEvent.press(confirm);
    });
    expect(mockClient.remove).toHaveBeenCalledWith(ID);
    await press('Turn off AI suggestions');
    expect(mockClient.consent).toHaveBeenCalledWith('withdrawn');
  });

  it('says when there is nothing yet', async () => {
    mockClient.list.mockResolvedValue([]);
    await show(<FoodAiHistoryScreen />);
    expect(screen.getByText('No AI suggestions yet')).toBeOnTheScreen();
  });

  it('says in one message that there is nothing yet and that suggestions are off', async () => {
    mockClient.list.mockResolvedValue([]);
    mockClient.status.mockResolvedValue({ ...STATUS, consented: false });
    await show(<FoodAiHistoryScreen />);
    expect(
      screen.getAllByText('AI suggestions are off. Meals already added stay in your diary.'),
    ).toHaveLength(1);
    expect(screen.queryByText('Meals you describe or photograph show up here.')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Turn off AI suggestions' })).toBeNull();
  });
});

describe('the inbox notice', () => {
  it('opens the analysis it is about', () => {
    expect(noticeRoute(`food/analysis/${ID}`)).toEqual({
      pathname: '/food-ai-analysis',
      params: { id: ID },
    });
    expect(noticeRoute('elsewhere')).toBeNull();
  });
});
