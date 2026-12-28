/** Today asks once whether messages from FitLog may reach this phone, and registers the phone on a yes. */
import { act, fireEvent, screen } from '@testing-library/react-native';
import { t } from '@/lib/i18n';
import type { OsStatus, PermissionGateway } from '@/states/permission-primer';
import { primerStorageKey } from '@/states/permission-primer';
import { renderKit } from '@/ui/__tests__/kit-harness';
import { PushOffer, PUSH_OFFER_KEY } from '../PushOffer';

jest.mock('react-native-reanimated', () =>
  jest.requireActual('@/motion/__tests__/reanimated-fake'),
);
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: jest.fn(() => ({ width: 411, height: 914, scale: 2.625, fontScale: 1 })),
}));
const mockStorage = new Map<string, string>();
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async (key: string) => mockStorage.get(key) ?? null),
  setItem: jest.fn(async (key: string, value: string) => {
    mockStorage.set(key, value);
  }),
}));
jest.mock('@/lib/supabase', () => ({ requireBackend: jest.fn() }));
jest.mock('expo-notifications', () => ({}));

const settle = () => act(async () => void (await new Promise((done) => setTimeout(done, 0))));
function phone(status: OsStatus, answer: 'granted' | 'denied' = 'granted') {
  let now = status;
  return {
    check: jest.fn(async () => now),
    request: jest.fn(async () => (now = answer)),
    openSettings: jest.fn(async () => {}),
  } satisfies PermissionGateway;
}
const register = jest.fn(async () => 'registered');
async function open(gateway: PermissionGateway) {
  const view = await renderKit(<PushOffer gateway={gateway} register={register} />);
  await settle();
  return view;
}
const asked = () => screen.queryByText(t('pushOfferTitle')) !== null;

beforeEach(() => {
  process.env.EXPO_PUBLIC_PUSH_ENABLED = '1';
  mockStorage.clear();
  register.mockClear();
});
afterEach(() => {
  delete process.env.EXPO_PUBLIC_PUSH_ENABLED;
});

it('a yes asks the phone, registers it at once and closes the card', async () => {
  const gateway = phone('undetermined');
  await open(gateway);
  expect(gateway.request).not.toHaveBeenCalled();
  fireEvent.press(screen.getByLabelText(t('pushOfferYes')));
  await settle();
  expect(gateway.request).toHaveBeenCalledTimes(1);
  expect(register).toHaveBeenCalledTimes(1);
  expect(asked()).toBe(false);
});

it('a no on the phone’s own question registers nothing and closes the card', async () => {
  await open(phone('undetermined', 'denied'));
  fireEvent.press(screen.getByLabelText(t('pushOfferYes')));
  await settle();
  expect(register).not.toHaveBeenCalled();
  expect(asked()).toBe(false);
});

it('"Not now" closes the card for good, and leaves the reminder settings free to ask', async () => {
  const view = await open(phone('undetermined'));
  fireEvent.press(screen.getByLabelText(t('permNotNow')));
  await settle();
  expect(asked()).toBe(false);
  expect(mockStorage.get(PUSH_OFFER_KEY)).toBe('declined');
  expect(mockStorage.has(primerStorageKey('notifications'))).toBe(false);
  await view.unmount();
  await open(phone('undetermined'));
  expect(asked()).toBe(false);
});

it.each(['granted', 'denied'] as const)(
  'says nothing when notifications are %s',
  async (status) => {
    await open(phone(status));
    expect(asked()).toBe(false);
  },
);

it('says nothing in a build without push', async () => {
  delete process.env.EXPO_PUBLIC_PUSH_ENABLED;
  const gateway = phone('undetermined');
  await open(gateway);
  expect(asked()).toBe(false);
  expect(gateway.check).not.toHaveBeenCalled();
});
