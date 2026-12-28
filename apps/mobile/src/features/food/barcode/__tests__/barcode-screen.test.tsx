/** AP-7 (H-17): permission, scan, product, portion review and a confirmed item; and the ways on when there is no product. */
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { AppState, Linking } from 'react-native';
import { renderKit, words } from '@/ui/__tests__/kit-harness';
import { food, memberFixture, OWNER } from '../../__tests__/food-fixtures';
import { BarcodeScreen } from '../BarcodeScreen';
import { ScanViewfinder } from '../ScanViewfinder';

const mockBrowser = jest.fn();
jest.mock('expo-web-browser', () => ({
  openBrowserAsync: (...args: unknown[]) => mockBrowser(...args),
}));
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
  return { randomUUID: () => `00000000-0000-4000-8000-${String(++n + 7000).padStart(12, '0')}` };
});
let mockPermission: { granted: boolean; canAskAgain: boolean } | null = {
  granted: true,
  canAskAgain: true,
};
const mockRequest = jest.fn();
const mockGet = jest.fn();
jest.mock('expo-camera', () => ({
  CameraView: (props: object) => {
    const { View } = jest.requireActual('react-native');
    return <View {...props} testID="camera" />;
  },
  useCameraPermissions: () => [mockPermission, mockRequest, mockGet],
}));
const mockBack = jest.fn();
const mockPush = jest.fn();
const mockReplace = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({
    back: mockBack,
    push: mockPush,
    canGoBack: () => true,
    replace: mockReplace,
  }),
  useLocalSearchParams: () => mockParams,
}));
let mockParams: Record<string, string> = {};
const mockSend = jest.fn();
jest.mock('@/data/api', () => ({ sendOperation: (...args: unknown[]) => mockSend(...args) }));
let mockMember = memberFixture();
// Stands in for the provider's context: telling the readers re-renders them, as a reload of the member's data does.
const mockReaders = new Set<(n: number) => void>();
jest.mock('@/data/MemberProvider', () => ({
  useMember: () => {
    const { useState } = jest.requireActual('react');
    const [, set] = useState(0);
    mockReaders.add(set);
    return mockMember;
  },
}));

const BUTTER = '8901262010320';
const reply = (status: number, body: unknown) => ({
  status,
  ok: status >= 200 && status < 300,
  json: async () => body,
});
const butter = reply(200, {
  status: 1,
  product: {
    product_name: 'Amul Butter',
    brands: 'Amul',
    quantity: '200gm',
    product_quantity_unit: 'g',
    serving_size: '10gm',
    serving_quantity: 10,
    serving_quantity_unit: 'g',
    nutriments: {
      'energy-kcal_100g': 724,
      proteins_100g: 1,
      carbohydrates_100g: 0,
      fat_100g: 80,
    },
  },
});
const mockFetch = jest.fn();
const realFetch = globalThis.fetch;

const scan = (data: string, type = 'ean13') =>
  act(async () => {
    screen.getByTestId('camera').props.onBarcodeScanned({ data, type });
  });
const type = async (digits: string) => {
  fireEvent.changeText(screen.getByLabelText('Barcode number'), digits);
  await act(async () => {
    fireEvent.press(screen.getByRole('button', { name: 'Look up number' }));
  });
};
const press = (name: string) =>
  act(async () => {
    fireEvent.press(screen.getByRole('button', { name }));
  });
const sent = () => mockSend.mock.calls.map(([operation]) => operation);

beforeEach(() => {
  mockReaders.clear();
  mockPermission = { granted: true, canAskAgain: true };
  mockGet.mockReset();
  for (const mock of [mockRequest, mockBack, mockPush, mockReplace, mockSend, mockFetch])
    mock.mockReset();
  mockParams = { category: 'dinner', date: '2026-12-05' };
  mockFetch.mockResolvedValue(butter);
  globalThis.fetch = mockFetch as unknown as typeof fetch;
  mockMember = memberFixture();
});
afterAll(() => {
  globalThis.fetch = realFetch;
});

describe('camera permission', () => {
  it('says why before asking, and lets the number be typed without the camera', async () => {
    mockPermission = { granted: false, canAskAgain: true };
    await renderKit(<BarcodeScreen />);
    expect(screen.queryByTestId('camera')).toBeNull();
    const said = words().join(' ');
    expect(said).toContain('takes no photo or video');
    expect(said).toContain('Nothing is logged until you confirm');
    expect(said).toContain('Only the barcode number goes to Open Food Facts');
    expect(said).toContain('internet address');
    expect(mockRequest).not.toHaveBeenCalled();
    await press('Allow camera');
    expect(mockRequest).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText('Barcode number')).toBeOnTheScreen();
  });

  it('sends a member who refused for good to Settings', async () => {
    mockPermission = { granted: false, canAskAgain: false };
    const open = jest.spyOn(Linking, 'openSettings').mockResolvedValue();
    await renderKit(<BarcodeScreen />);
    expect(screen.queryByRole('button', { name: 'Allow camera' })).toBeNull();
    await press('Open Settings');
    expect(open).toHaveBeenCalled();
    expect(words().join(' ')).not.toContain('Settings could not be opened');
    open.mockRejectedValueOnce(new Error('no'));
    await press('Open Settings');
    expect(words().join(' ')).toContain('Settings could not be opened');
  });

  it('waits while the permission is unknown, and always says where the number goes', async () => {
    mockPermission = null;
    mockMember = memberFixture({ offline: true });
    await renderKit(<BarcodeScreen />);
    expect(screen.queryByTestId('camera')).toBeNull();
    const text = words().join(' ');
    expect(text).toContain('Opening the camera');
    expect(text).toContain('Only the barcode number goes to Open Food Facts');
    expect(text).toContain('You’re offline. You can add food when you’re back online.');
  });

  it('reads the permission again when the member comes back from Settings', async () => {
    mockPermission = { granted: false, canAskAgain: false };
    const listeners: ((state: string) => void)[] = [];
    const remove = jest.fn();
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
      listeners.push(listener as (state: string) => void);
      return { remove } as unknown as ReturnType<typeof AppState.addEventListener>;
    });
    const view = await renderKit(<ScanViewfinder onRead={jest.fn()} />);
    listeners.forEach((listener) => listener('background'));
    expect(mockGet).not.toHaveBeenCalled();
    listeners.forEach((listener) => listener('active'));
    expect(mockGet).toHaveBeenCalledTimes(1);
    view.unmount();
    expect(remove).toHaveBeenCalled();
    jest.restoreAllMocks();
  });

  it('reads product barcodes only, never QR codes', async () => {
    await renderKit(<BarcodeScreen />);
    expect(screen.getByTestId('camera').props.barcodeScannerSettings).toEqual({
      barcodeTypes: ['ean13', 'ean8', 'upc_a', 'upc_e'],
    });
    await scan('https://example.invalid/poster', 'qr');
    expect(mockFetch).not.toHaveBeenCalled();
    expect(screen.getByTestId('camera')).toBeOnTheScreen();
  });
});

describe('a product in the database', () => {
  it('is looked up once, reviewed, then saved as the member’s food and logged', async () => {
    await renderKit(<BarcodeScreen />);
    const camera = screen.getByTestId('camera');
    await act(async () => {
      camera.props.onBarcodeScanned({ data: BUTTER, type: 'ean13' });
      camera.props.onBarcodeScanned({ data: BUTTER, type: 'ean13' });
    });
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('camera')).toBeNull();
    const text = words().join(' | ');
    expect(text).toContain('Amul Butter');
    expect(text).toContain('724 kcal');
    expect(text).toContain('From Open Food Facts · ODbL');
    // Nothing is written by the scan itself: the member reviews and confirms first.
    expect(mockSend).not.toHaveBeenCalled();

    await press('Review portion');
    expect(screen.queryByRole('button', { name: /favourite/i })).toBeNull();
    expect(
      within(screen.getByTestId('portion-sheet')).getByText('From Open Food Facts · ODbL'),
    ).toBeOnTheScreen();
    await act(async () => {
      fireEvent.press(screen.getByRole('checkbox', { name: '10gm' }));
    });
    await press('Add to Dinner');
    await waitFor(() => expect(mockBack).toHaveBeenCalled());
    const [save, log] = sent();
    expect(save).toMatchObject({ kind: 'food.save', baseRevision: 0 });
    expect(save.payload.food).toMatchObject({
      name: 'Amul Butter',
      brand: 'Amul',
      referenceQuantity: 100,
      referenceUnit: 'g',
      source: expect.stringContaining(`barcode ${BUTTER}`),
    });
    expect(log.kind).toBe('meal.log');
    expect(log.payload.meal).toMatchObject({
      source: 'food',
      foodId: save.payload.food.id,
      foodVersion: 1,
      category: 'dinner',
      localDate: '2026-12-05',
      amount: { kind: 'portion', name: '10gm', count: 1 },
    });
  });

  it('retries a failed log with the same food and the same save, so nothing doubles', async () => {
    mockSend.mockResolvedValueOnce({}).mockRejectedValueOnce(new Error('lost'));
    await renderKit(<BarcodeScreen />);
    await scan(BUTTER);
    await press('Review portion');
    await press('Add to Dinner');
    expect(mockBack).not.toHaveBeenCalled();
    await press('Add to Dinner');
    await waitFor(() => expect(mockBack).toHaveBeenCalled());
    const [firstSave, firstLog, secondSave, secondLog] = sent();
    expect(secondSave.id).toBe(firstSave.id);
    expect(secondSave.payload).toEqual(firstSave.payload);
    expect(secondLog.id).toBe(firstLog.id);
  });

  it('logs the food it already saved when the retry comes after the app has read it back', async () => {
    mockSend.mockImplementation(async (operation) => {
      if (operation.kind !== 'meal.log' || mockMember.data.foods.length) return {};
      const saved = sent()[0].payload.food;
      mockMember = memberFixture({
        data: { foods: [food({ ...saved, ownerId: OWNER, version: 1 })] },
      });
      mockReaders.forEach((reader) => reader(Math.random()));
      throw new Error('lost');
    });
    await renderKit(<BarcodeScreen />);
    await scan(BUTTER);
    await press('Review portion');
    await press('Add to Dinner');
    await press('Add to Dinner');
    await waitFor(() => expect(mockBack).toHaveBeenCalled());
    expect(sent().map((o) => o.kind)).toEqual(['food.save', 'meal.log', 'meal.log']);
  });

  it('uses the member’s own saved food for the barcode, with no lookup and no second copy', async () => {
    const mine = food({ name: 'My butter', ownerId: OWNER, source: `x · barcode ${BUTTER}` });
    mockMember = memberFixture({ data: { foods: [mine] } });
    await renderKit(<BarcodeScreen />);
    await scan(BUTTER);
    expect(mockFetch).not.toHaveBeenCalled();
    expect(words().join(' | ')).toContain('From your foods');
    await press('Review portion');
    expect(screen.getByRole('button', { name: /favourite/i })).toBeOnTheScreen();
    await press('Add to Dinner');
    expect(sent().map((o) => o.kind)).toEqual(['meal.log']);
  });

  it('links the attribution to the product’s page, also once the food is the member’s own', async () => {
    const open = mockBrowser.mockReset().mockResolvedValue({ type: 'opened' });
    const page = `https://world.openfoodfacts.org/product/${BUTTER}`;
    await renderKit(<BarcodeScreen />);
    await scan(BUTTER);
    await act(async () => {
      fireEvent.press(screen.getByRole('link', { name: 'From Open Food Facts · ODbL' }));
    });
    expect(open).toHaveBeenLastCalledWith(page);
    open.mockRejectedValueOnce(new Error('no browser'));
    await act(async () => {
      fireEvent.press(screen.getByRole('link', { name: 'From Open Food Facts · ODbL' }));
    });
    expect(screen.getByRole('alert')).toHaveTextContent('The page could not be opened.');
  });

  it('keeps that link for a saved food from the database, and draws none for a typed-in one', async () => {
    const saved = food({
      ownerId: OWNER,
      source: `Open Food Facts (ODbL) · barcode ${BUTTER} · x`,
    });
    mockMember = memberFixture({ data: { foods: [saved] } });
    await renderKit(<BarcodeScreen />);
    await scan(BUTTER);
    expect(screen.getByRole('link', { name: 'From Open Food Facts · ODbL' })).toBeOnTheScreen();
    await press('Scan another');
    mockMember = memberFixture({
      data: { foods: [food({ ownerId: OWNER, source: 'Pack label · barcode 2000000000008' })] },
    });
    mockReaders.forEach((reader) => reader(Math.random()));
    await scan('2000000000008');
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('can be left for another scan', async () => {
    await renderKit(<BarcodeScreen />);
    await scan(BUTTER);
    await press('Scan another');
    expect(screen.getByTestId('camera')).toBeOnTheScreen();
    await scan('3017620422003');
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });
});

describe('guards', () => {
  const deferred = () => {
    let resolve: (value: unknown) => void = () => {};
    const promise = new Promise((done) => (resolve = done));
    return { promise, resolve };
  };
  const named = (name: string) =>
    reply(200, {
      status: 1,
      product: { product_name: name, nutriments: { 'energy-kcal_100g': 100 } },
    });

  it('reports one barcode once, and a misread does not lock the scanner', async () => {
    const onRead = jest.fn();
    await renderKit(<ScanViewfinder onRead={onRead} />);
    await scan('8901262010321');
    await scan(BUTTER);
    await scan(BUTTER);
    expect(onRead.mock.calls).toEqual([[{ code: BUTTER, inStore: false }]]);
  });

  it('logs nothing when saving the food fails, and keeps the sheet open', async () => {
    mockSend.mockRejectedValueOnce(new Error('refused'));
    await renderKit(<BarcodeScreen />);
    await scan(BUTTER);
    await press('Review portion');
    await press('Add to Dinner');
    expect(sent().map((o) => o.kind)).toEqual(['food.save']);
    expect(screen.getByTestId('portion-sheet')).toBeOnTheScreen();
    expect(screen.getByRole('alert')).toBeOnTheScreen();
    expect(mockBack).not.toHaveBeenCalled();
  });

  it('keeps a barcode’s ids when it is scanned again, so a lost reply cannot make two foods', async () => {
    mockSend.mockRejectedValue(new Error('lost'));
    await renderKit(<BarcodeScreen />);
    for (let round = 0; round < 2; round += 1) {
      await scan(BUTTER);
      await press('Review portion');
      await press('Add to Dinner');
      await press('Scan another');
    }
    const [first, second] = sent();
    expect(second.id).toBe(first.id);
    expect(second.payload.food.id).toBe(first.payload.food.id);
  });

  it('shows neither the last product nor a late answer for an earlier barcode', async () => {
    const slow = deferred();
    const next = deferred();
    mockFetch.mockReturnValueOnce(slow.promise).mockReturnValueOnce(next.promise);
    await renderKit(<BarcodeScreen />);
    await scan(BUTTER);
    await press('Scan another');
    await scan('3017620422003');
    expect(words().join(' ')).toContain('Looking up 3017620422003');
    await act(async () => next.resolve(named('Second')));
    await act(async () => slow.resolve(named('First')));
    expect(screen.getByText('Second')).toBeOnTheScreen();
    expect(screen.queryByText('First')).toBeNull();
  });

  it('does not show one product’s answer while the next is being looked up', async () => {
    const next = deferred();
    mockFetch.mockResolvedValueOnce(named('First')).mockReturnValueOnce(next.promise);
    await renderKit(<BarcodeScreen />);
    await scan(BUTTER);
    await press('Scan another');
    await scan('3017620422003');
    expect(screen.queryByText('First')).toBeNull();
  });

  it('says busy and broken apart', async () => {
    mockFetch.mockResolvedValueOnce(reply(429, null)).mockResolvedValueOnce(reply(503, null));
    await renderKit(<BarcodeScreen />);
    await scan(BUTTER);
    expect(words().join(' ')).toContain('Too many scans in a minute');
    await press('Try again');
    expect(words().join(' ')).toContain('did not answer properly');
  });

  it('without parameters it adds to today, and to the meal for the time of day, in the member’s time zone', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-12-05T19:00:00Z'));
    mockParams = {};
    mockFetch.mockResolvedValue(reply(404, { status: 0 }));
    await renderKit(<BarcodeScreen />);
    await type(BUTTER);
    await press('Create this food');
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/food-custom',
      params: { category: 'snack', date: '2026-12-06', barcode: BUTTER },
    });
    jest.useRealTimers();
  });
});

describe('no product to log', () => {
  const createParams = (extra: object) => ({
    pathname: '/food-custom',
    params: { category: 'dinner', date: '2026-12-05', ...extra },
  });

  it('offers a custom food or quick add for an unknown barcode', async () => {
    mockFetch.mockResolvedValue(reply(404, { status: 0 }));
    await renderKit(<BarcodeScreen />);
    await type('301 762 042 2003');
    expect(words().join(' ')).toContain('Barcode 3017620422003 has no product yet');
    await press('Create this food');
    expect(mockPush).toHaveBeenLastCalledWith(createParams({ barcode: '3017620422003' }));
    // Replaced, not pushed: after saving, the quick add goes back to the diary rather than to this panel again.
    await press('Quick add instead');
    expect(mockReplace).toHaveBeenLastCalledWith({
      pathname: '/food-quick',
      params: { category: 'dinner', date: '2026-12-05' },
    });
    expect(mockSend).not.toHaveBeenCalled();
  });

  it('asks no one about a shop’s own barcode', async () => {
    await renderKit(<BarcodeScreen />);
    await type('2000000000008');
    expect(mockFetch).not.toHaveBeenCalled();
    expect(words().join(' ')).toContain('was printed by the shop');
    expect(screen.getByRole('button', { name: 'Create this food' })).toBeOnTheScreen();
  });

  it('carries the name into the custom food when the database has no nutrition', async () => {
    mockFetch.mockResolvedValue(reply(200, { status: 1, product: { product_name: 'Masala Mix' } }));
    await renderKit(<BarcodeScreen />);
    await scan(BUTTER);
    expect(screen.getByText('Masala Mix has no nutrition facts yet')).toBeOnTheScreen();
    await press('Create this food');
    expect(mockPush).toHaveBeenCalledWith(createParams({ barcode: BUTTER, name: 'Masala Mix' }));
  });

  it('keeps a failed lookup apart from an unknown product, and can retry it', async () => {
    mockFetch.mockRejectedValueOnce(new TypeError('Network request failed'));
    await renderKit(<BarcodeScreen />);
    await scan(BUTTER);
    expect(screen.getByText('Could not look it up')).toBeOnTheScreen();
    expect(words().join(' ')).not.toContain('not in the database');
    expect(screen.getByRole('button', { name: 'Quick add instead' })).toBeOnTheScreen();
    await press('Try again');
    expect(screen.getByText('Amul Butter')).toBeOnTheScreen();
  });

  it('says so when the number typed is not a barcode, and sends nothing', async () => {
    await renderKit(<BarcodeScreen />);
    await type('3017620422004');
    expect(words().join(' ')).toContain('That is not a barcode number');
    expect(mockFetch).not.toHaveBeenCalled();
  });
});
