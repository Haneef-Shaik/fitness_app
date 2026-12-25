/** G15.app: P-01 to P-03. The paywall and every Pro state, with the server and the store as test doubles. */
import { act, fireEvent, screen } from '@testing-library/react-native';
import { AppState, Linking } from 'react-native';
import { ProError } from '@/data/pro';
import { setCurrentLocale } from '@/lib/i18n';
import { renderKit, words } from '@/ui/__tests__/kit-harness';
import { memberFixture } from '../../food/__tests__/food-fixtures';
import { ProScreen } from '../ProScreen';
import { PURCHASE_DRAFT } from '../use-pro';
import { product, proStatus, standInStore } from './pro-fixtures';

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
const mockBack = jest.fn();
let mockFocus: () => void = () => {};
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, back: mockBack, replace: jest.fn(), canGoBack: () => true }),
  useFocusEffect: (effect: () => void) => {
    mockFocus = effect;
  },
}));
const mockRpc = jest.fn(async (_name: string, _args: unknown) => ({ data: null, error: null }));
jest.mock('@/lib/supabase', () => ({
  supabase: { rpc: (name: string, args: unknown) => mockRpc(name, args) },
  requireBackend: jest.fn(),
}));
const mockClient = { status: jest.fn(), verify: jest.fn() };
jest.mock('@/data/pro', () => ({
  ...jest.requireActual('@/data/pro'),
  nativePro: () => mockClient,
}));
let mockBilling: ReturnType<typeof standInStore> | null = null;
jest.mock('../store-adapter', () => ({ billingStore: () => mockBilling }));
let mockMember = memberFixture();
jest.mock('@/data/MemberProvider', () => ({ useMember: () => mockMember }));

const ID = mockMember.profile.id;
const flush = () => act(async () => {});
const press = async (name: string) => {
  fireEvent.press(screen.getByRole('button', { name }));
  await flush();
};
const button = (name: string) => screen.queryByRole('button', { name });
const opened = () =>
  mockRpc.mock.calls.filter(
    ([name, args]) =>
      name === 'analytics_record_v1' && (args as { p_event: string }).p_event === 'paywall_opened',
  );
const drafts = () => mockMember.store.saveDraft.mock.calls as unknown as [string, unknown][];
const lastMark = () =>
  drafts()
    .filter(([key]) => key === PURCHASE_DRAFT)
    .at(-1)?.[1];

async function open() {
  await renderKit(<ProScreen />);
  await flush();
}

beforeEach(() => {
  setCurrentLocale('en');
  mockMember = memberFixture();
  mockBilling = null;
  mockFocus = () => {};
  [mockPush, mockBack, mockRpc, mockClient.status, mockClient.verify].forEach((m) => m.mockClear());
  mockClient.status.mockReset().mockResolvedValue(proStatus());
  mockClient.verify.mockReset();
});

describe('the paywall (P-01)', () => {
  test('with no store it says purchase is not available and shows no price, buy or restore', async () => {
    await open();
    expect(screen.getByText('FitLog Pro isn’t on sale yet')).toBeOnTheScreen();
    expect(words().join(' ')).not.toMatch(/₹|\$|Rs|INR|per month|a month/);
    expect(button('Subscribe')).toBeNull();
    expect(button('Restore purchase')).toBeNull();
    expect(screen.getByText('Describe a meal in words, up to 20 a day')).toBeOnTheScreen();
    expect(screen.getByText('Photograph a meal, up to 10 a day')).toBeOnTheScreen();
  });

  test('words, price, period and renewal are the store’s; terms, restore and a way out are offered', async () => {
    mockBilling = standInStore([product({ price: 'STAND-IN 99.99' })]);
    await open();
    expect(screen.getByText('Stand-in Pro monthly')).toBeOnTheScreen();
    expect(screen.getByText('Stand-in product from the test store')).toBeOnTheScreen();
    expect(screen.getByText('STAND-IN 99.99 a month')).toBeOnTheScreen();
    expect(screen.getByText(/Renews automatically/)).toBeOnTheScreen();
    expect(button('Start free trial')).toBeNull();
    expect(button('Restore purchase')).not.toBeNull();
    await press('Terms and privacy');
    expect(mockPush).toHaveBeenCalledWith('/about');
    await press('Not now');
    expect(mockBack).toHaveBeenCalled();
  });

  test('a trial is shown only when the store offers it, and is read on P-02 before it starts', async () => {
    mockBilling = standInStore([product({ trial: { unit: 'day', count: 7 } })]);
    await open();
    expect(screen.getByText('7 days free trial')).toBeOnTheScreen();
    await press('Start free trial');
    expect(mockBilling.purchase).not.toHaveBeenCalled();
    expect(
      screen.getByText(/When the trial ends, you pay STAND-IN 12\.34 a month/),
    ).toBeOnTheScreen();
    mockClient.verify.mockResolvedValue({ outcome: 'applied', status: proStatus('trial_active') });
    fireEvent.press(screen.getAllByRole('button', { name: 'Start free trial' }).at(-1)!);
    await flush();
    expect(mockBilling.purchase).toHaveBeenCalledWith('stand-in-monthly', ID);
    expect(screen.getByText('Free trial is on')).toBeOnTheScreen();
  });

  test('prices that cannot be loaded offer a retry, never a made-up one', async () => {
    mockBilling = standInStore();
    mockBilling.products.mockRejectedValueOnce(new Error('store down'));
    await open();
    expect(screen.getByText('The store’s prices could not be loaded.')).toBeOnTheScreen();
    expect(button('Subscribe')).toBeNull();
    await press('Try again');
    expect(screen.getByText('STAND-IN 12.34 a month')).toBeOnTheScreen();
  });

  test('a status that cannot be read offers nothing to buy', async () => {
    mockBilling = standInStore();
    mockClient.status.mockRejectedValueOnce(new ProError('offline'));
    await open();
    expect(screen.getByText('Connect to the internet to see your plan.')).toBeOnTheScreen();
    expect(button('Subscribe')).toBeNull();
    await press('Try again');
    expect(button('Subscribe')).not.toBeNull();
  });

  test.each([
    ['expired', 'Your Pro has ended'],
    ['revoked', 'Pro was removed from this account'],
  ] as const)('after Pro is %s it says what is kept and offers it again', async (state, title) => {
    mockBilling = standInStore();
    mockClient.status.mockResolvedValue(proStatus(state));
    await open();
    expect(screen.getByText(title)).toBeOnTheScreen();
    expect(screen.getByText(/meals, photos and earlier suggestions are kept/)).toBeOnTheScreen();
    expect(button('Subscribe')).not.toBeNull();
  });

  test('it reads in Hindi', async () => {
    setCurrentLocale('hi');
    await open();
    expect(screen.getByText('FitLog Pro अभी बिक्री पर नहीं है')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'अभी नहीं' })).toBeOnTheScreen();
  });
});

describe('paywall_opened (PL-10)', () => {
  test('opening the paywall records it once, for this account, whatever is pressed after', async () => {
    mockBilling = standInStore();
    await open();
    expect(opened()).toHaveLength(1);
    expect(opened()[0]![1]).toMatchObject({ p_event: 'paywall_opened', p_user: ID });
    mockBilling.owned.mockResolvedValue([]);
    await press('Restore purchase');
    await act(async () => mockFocus());
    expect(opened()).toHaveLength(1);
  });

  test('a member who has Pro sees their plan, and no paywall is recorded', async () => {
    mockClient.status.mockResolvedValue(proStatus('pro_active'));
    await open();
    expect(screen.getByText('Pro is on')).toBeOnTheScreen();
    expect(opened()).toHaveLength(0);
  });
});

describe('buying (the server decides)', () => {
  beforeEach(() => {
    mockBilling = standInStore();
  });

  test('a confirmed purchase shows Pro and finishes with the store', async () => {
    mockClient.verify.mockResolvedValue({ outcome: 'applied', status: proStatus('pro_active') });
    await open();
    await press('Subscribe');
    expect(mockClient.verify).toHaveBeenCalledWith('standin', 'bought');
    expect(mockBilling!.finish).toHaveBeenCalledWith('bought');
    expect(screen.getByText('Pro is on')).toBeOnTheScreen();
    expect(lastMark()).toBeNull();
  });

  test('the store succeeding but the server not: Verifying, no way to pay twice, checked again', async () => {
    mockClient.verify.mockRejectedValue(new ProError('failed'));
    await open();
    await press('Subscribe');
    expect(screen.getByText('Checking your purchase')).toBeOnTheScreen();
    expect(screen.getByText(/You will not be asked to pay again/)).toBeOnTheScreen();
    expect(button('Subscribe')).toBeNull();
    expect(lastMark()).toEqual({ mark: 'verifying' });
    mockBilling!.owned.mockResolvedValue(['bought']);
    mockClient.verify.mockResolvedValue({ outcome: 'applied', status: proStatus('pro_active') });
    mockClient.status.mockResolvedValue(proStatus('pro_active'));
    await press('Check again');
    expect(screen.getByText('Pro is on')).toBeOnTheScreen();
    expect(mockBilling!.purchase).toHaveBeenCalledTimes(1);
    expect(lastMark()).toBeNull();
  });

  test('the mark is saved before the store’s sheet opens, so a killed app asks the store next time', async () => {
    let saved: unknown;
    mockBilling!.purchase.mockImplementation(async () => {
      saved = lastMark();
      return { kind: 'cancelled' } as never;
    });
    await open();
    await press('Subscribe');
    expect(saved).toEqual({ mark: 'verifying' });
    expect(lastMark()).toBeNull();
    expect(button('Subscribe')).not.toBeNull();
    expect(mockClient.verify).not.toHaveBeenCalled();
  });

  test('a purchase left unconfirmed is confirmed on the next opening', async () => {
    mockMember = memberFixture({ drafts: { [PURCHASE_DRAFT]: { mark: 'verifying' } } });
    mockBilling!.owned.mockResolvedValue(['held']);
    mockClient.verify.mockResolvedValue({ outcome: 'applied', status: proStatus('pro_active') });
    mockClient.status.mockResolvedValue(proStatus('pro_active'));
    await open();
    expect(mockClient.verify).toHaveBeenCalledWith('standin', 'held');
    expect(mockBilling!.finish).toHaveBeenCalledWith('held');
    expect(screen.getByText('Pro is on')).toBeOnTheScreen();
  });

  test('the store holding nothing clears an old mark and offers Pro again', async () => {
    mockMember = memberFixture({ drafts: { [PURCHASE_DRAFT]: { mark: 'verifying' } } });
    await open();
    expect(button('Subscribe')).not.toBeNull();
    expect(lastMark()).toBeNull();
  });

  test('a pending payment is not Pro and nothing else can be bought', async () => {
    mockBilling!.purchase.mockResolvedValue({ kind: 'pending' } as never);
    await open();
    await press('Subscribe');
    expect(screen.getByText('Payment pending')).toBeOnTheScreen();
    expect(button('Subscribe')).toBeNull();
    expect(lastMark()).toEqual({ mark: 'pending' });
  });

  test('a payment the server holds as pending is shown pending on any phone', async () => {
    mockClient.status.mockResolvedValue(proStatus('free', { pending: true }));
    await open();
    expect(screen.getByText('Payment pending')).toBeOnTheScreen();
    expect(button('Subscribe')).toBeNull();
  });

  test('a purchase of another account: told to sign in or contact support, no second purchase', async () => {
    mockClient.verify.mockRejectedValue(new ProError('in_use'));
    await open();
    await press('Subscribe');
    expect(screen.getByText('This purchase is on another account')).toBeOnTheScreen();
    expect(button('Subscribe')).toBeNull();
    expect(mockBilling!.finish).not.toHaveBeenCalled();
    await press('Open settings');
    expect(mockPush).toHaveBeenCalledWith('/settings');
  });

  test('an account that cannot take a purchase says so', async () => {
    mockClient.verify.mockRejectedValue(new ProError('account'));
    await open();
    await press('Subscribe');
    expect(screen.getByText('This account cannot take a purchase')).toBeOnTheScreen();
  });

  test('a purchase that fails with nothing held says it did not finish', async () => {
    mockBilling!.purchase.mockRejectedValue(new Error('card declined'));
    await open();
    await press('Subscribe');
    expect(screen.getByText('The purchase did not finish.')).toBeOnTheScreen();
    expect(button('Subscribe')).not.toBeNull();
  });

  test('a purchase that throws after charging is found in the store and confirmed', async () => {
    mockBilling!.purchase.mockRejectedValue(new Error('timeout'));
    mockBilling!.owned.mockResolvedValue(['charged']);
    mockClient.verify.mockResolvedValue({ outcome: 'applied', status: proStatus('pro_active') });
    await open();
    await press('Subscribe');
    expect(screen.getByText('Pro is on')).toBeOnTheScreen();
    expect(screen.queryByText('The purchase did not finish.')).toBeNull();
  });

  test('two presses start one purchase', async () => {
    let release = () => {};
    mockBilling!.purchase.mockImplementation(
      () => new Promise((resolve) => (release = () => resolve({ kind: 'cancelled' } as never))),
    );
    await open();
    const subscribe = screen.getByRole('button', { name: 'Subscribe' });
    fireEvent.press(subscribe);
    fireEvent.press(subscribe);
    await flush();
    expect(mockBilling!.purchase).toHaveBeenCalledTimes(1);
    await act(async () => release());
  });
});

describe('nothing unconfirmed is ever offered again', () => {
  beforeEach(() => {
    mockBilling = standInStore();
  });

  test('a store that trails a fresh purchase keeps it verifying, after Check again and Restore too', async () => {
    mockClient.verify.mockRejectedValue(new ProError('not_found'));
    mockBilling!.owned.mockResolvedValue(['bought']);
    await open();
    await press('Subscribe');
    expect(screen.getByText('Checking your purchase')).toBeOnTheScreen();
    await press('Check again');
    expect(screen.getByText('Checking your purchase')).toBeOnTheScreen();
    await press('Restore purchase');
    expect(screen.getByText('Checking your purchase')).toBeOnTheScreen();
    expect(button('Subscribe')).toBeNull();
  });

  test('while a restore runs, buying does nothing', async () => {
    let release = () => {};
    mockBilling!.owned.mockImplementation(
      () => new Promise((resolve) => (release = () => resolve([]))),
    );
    await open();
    await press('Restore purchase');
    await press('Subscribe');
    expect(mockBilling!.purchase).not.toHaveBeenCalled();
    await act(async () => release());
  });

  test('a purchase that fails while an old one is held says it did not finish', async () => {
    mockBilling!.purchase.mockRejectedValue(new Error('declined'));
    mockBilling!.owned.mockResolvedValue(['old']);
    mockClient.verify.mockResolvedValue({ outcome: 'unchanged', status: proStatus('expired') });
    await open();
    await press('Subscribe');
    expect(screen.getByText('The purchase did not finish.')).toBeOnTheScreen();
  });

  test('a status read that started before the purchase cannot undo it', async () => {
    let answer = () => {};
    mockClient.verify.mockResolvedValue({ outcome: 'applied', status: proStatus('pro_active') });
    await open();
    mockClient.status.mockImplementationOnce(
      () => new Promise((resolve) => (answer = () => resolve(proStatus()))),
    );
    await act(async () => mockFocus());
    await act(async () => mockFocus());
    await press('Subscribe');
    await act(async () => answer());
    expect(screen.getByText('Pro is on')).toBeOnTheScreen();
  });

  test('a phone that cannot save the mark still buys', async () => {
    mockMember.store.saveDraft.mockRejectedValue(new Error('disk full'));
    mockClient.verify.mockResolvedValue({ outcome: 'applied', status: proStatus('pro_active') });
    await open();
    await press('Subscribe');
    expect(screen.getByText('Pro is on')).toBeOnTheScreen();
  });

  test('the paywall is recorded once though the screen leaves it and comes back', async () => {
    mockClient.verify.mockRejectedValue(new ProError('failed'));
    await open();
    await press('Subscribe');
    expect(screen.getByText('Checking your purchase')).toBeOnTheScreen();
    await press('Check again');
    expect(button('Subscribe')).not.toBeNull();
    expect(opened()).toHaveLength(1);
  });

  test('a store with nothing to sell offers a retry', async () => {
    mockBilling!.products.mockResolvedValue([]);
    await open();
    expect(screen.getByText('The store’s prices could not be loaded.')).toBeOnTheScreen();
  });

  test('closing the trial sheet buys nothing', async () => {
    mockBilling = standInStore([product({ trial: { unit: 'week', count: 1 } })]);
    await open();
    await press('Start free trial');
    await press('Close');
    expect(mockBilling.purchase).not.toHaveBeenCalled();
  });

  test('offline says so above what is shown', async () => {
    mockMember = memberFixture({ offline: true });
    await open();
    expect(screen.getByText('Connect to the internet to see your plan.')).toBeOnTheScreen();
  });
});

describe('restore', () => {
  beforeEach(() => {
    mockBilling = standInStore();
  });

  test('a held subscription is restored', async () => {
    mockBilling!.owned.mockResolvedValue(['held']);
    mockClient.verify.mockResolvedValue({ outcome: 'applied', status: proStatus('pro_active') });
    await open();
    await press('Restore purchase');
    expect(screen.getByText('Your purchase is restored.')).toBeOnTheScreen();
    expect(screen.getByText('Pro is on')).toBeOnTheScreen();
  });

  test('nothing held says so', async () => {
    await open();
    await press('Restore purchase');
    expect(
      screen.getByText('No active subscription was found for this store account.'),
    ).toBeOnTheScreen();
    expect(mockClient.verify).not.toHaveBeenCalled();
  });

  test('a subscription the store no longer knows is nothing to restore, not stuck verifying', async () => {
    mockBilling!.owned.mockResolvedValue(['old']);
    mockClient.verify.mockRejectedValue(new ProError('not_found'));
    await open();
    await press('Restore purchase');
    expect(screen.queryByText('Checking your purchase')).toBeNull();
    expect(button('Subscribe')).not.toBeNull();
  });

  test('a store that cannot be asked says so and changes nothing', async () => {
    mockBilling!.owned.mockRejectedValue(new Error('down'));
    await open();
    await press('Restore purchase');
    expect(screen.getByText('The store could not be asked. Try again.')).toBeOnTheScreen();
    expect(button('Subscribe')).not.toBeNull();
  });
});

describe('manage (P-03)', () => {
  beforeEach(() => {
    mockBilling = standInStore();
  });
  const manageAs = async (status: ReturnType<typeof proStatus>) => {
    mockClient.status.mockResolvedValue(status);
    await open();
  };

  test('shows the renewal date, today’s use and the store’s manage page', async () => {
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    await manageAs(proStatus('pro_active'));
    expect(screen.getByText('Renews on 20 Jan 2027')).toBeOnTheScreen();
    expect(screen.getByText('Described meals: 3 of 20')).toBeOnTheScreen();
    expect(screen.getByText('Meal photos: 1 of 10')).toBeOnTheScreen();
    // Midnight UTC, in the member’s own time (India).
    expect(screen.getByText('Your count starts again at 5:30 am.')).toBeOnTheScreen();
    await press('Manage subscription');
    expect(openURL).toHaveBeenCalledWith('https://play.google.com/store/account/subscriptions');
    openURL.mockRejectedValueOnce(new Error('no browser'));
    await press('Manage subscription');
    expect(screen.getByText('The store page could not be opened.')).toBeOnTheScreen();
    openURL.mockRestore();
  });

  test('dates are the member’s own day', async () => {
    await manageAs(proStatus('pro_active', { expiresAt: '2027-01-20T20:00:00.000Z' }));
    expect(screen.getByText('Renews on 21 Jan 2027')).toBeOnTheScreen();
  });

  test.each([
    ['in_use', 'This purchase is on another account'],
    ['offline', 'The store could not be asked. Try again.'],
  ] as const)(
    'a restore that comes back %s says so to a member who has Pro',
    async (code, said) => {
      mockBilling!.owned.mockResolvedValue(['other']);
      mockClient.verify.mockRejectedValue(new ProError(code));
      await manageAs(proStatus('pro_active'));
      await press('Restore purchase');
      expect(screen.getByText(said)).toBeOnTheScreen();
      expect(screen.getByText('Pro is on')).toBeOnTheScreen();
    },
  );

  test('coming back from the store’s page reads the plan again', async () => {
    const listeners: ((state: string) => void)[] = [];
    const real = AppState.addEventListener;
    AppState.addEventListener = ((_type: string, listener: (state: string) => void) => {
      listeners.push(listener);
      return { remove: () => {} };
    }) as typeof AppState.addEventListener;
    try {
      await manageAs(proStatus('pro_active'));
      mockClient.status.mockResolvedValue(proStatus('pro_active', { willRenew: false }));
      await act(async () => listeners.forEach((listener) => listener('active')));
      expect(screen.getByText('Ends on 20 Jan 2027')).toBeOnTheScreen();
    } finally {
      AppState.addEventListener = real;
    }
  });

  test('a cancelled renewal says when Pro ends', async () => {
    await manageAs(proStatus('pro_active', { willRenew: false }));
    expect(screen.getByText('Ends on 20 Jan 2027')).toBeOnTheScreen();
  });

  test('grace says until when to fix the payment', async () => {
    await manageAs(proStatus('grace'));
    expect(screen.getByText('Pro is on while a payment is retried')).toBeOnTheScreen();
    expect(screen.getByText(/Pro stays on until 25 Jan 2027/)).toBeOnTheScreen();
  });

  // The server names only what decides the state: a support grant can sit over a store subscription that still charges.
  test('access given by support says so and keeps the way to the store subscription', async () => {
    await manageAs(proStatus('pro_active', { source: 'grant', willRenew: false }));
    expect(screen.getByText(/Given by FitLog support/)).toBeOnTheScreen();
    expect(button('Manage subscription')).not.toBeNull();
  });

  test('coming back to the screen reads the plan again', async () => {
    await manageAs(proStatus('pro_active'));
    mockClient.status.mockResolvedValue(proStatus('expired'));
    await act(async () => mockFocus());
    await act(async () => mockFocus());
    expect(screen.getByText('Your Pro has ended')).toBeOnTheScreen();
  });
});
