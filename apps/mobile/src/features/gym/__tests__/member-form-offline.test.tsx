import { act, fireEvent, screen } from '@testing-library/react-native';
import { setCurrentLocale } from '@/lib/i18n';
import { renderKit } from '@/ui/__tests__/kit-harness';
import { GymMemberEditScreen } from '../GymMembersScreen';

/**
 * AP-6, PRD 20.1.1: a member's phone, email, address and administrative notes are never cached on the phone. The edit form
 * autosaves what staff type (unsaved input is preserved, PRD 20.1); what it filled in from the server is not typed input.
 */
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
jest.mock('expo-crypto', () => ({ randomUUID: () => 'generated-id' }));
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }),
  useLocalSearchParams: () => ({ gymId: 'gym-1', memberId: 'member-1' }),
}));

const SERVER = {
  id: 'member-1',
  name: 'Asha Rao',
  phone: '+919800000001',
  email: 'asha@example.test',
  notes: 'SENTINEL-ADMIN-NOTE',
  joined_on: '2026-01-05',
  age_status: 'adult',
  revision: 3,
};
const mockDrafts: Record<string, unknown> = {};
const mockStore = {
  saveDraft: jest.fn(async (key: string, value: unknown) => {
    mockDrafts[key] = value;
  }),
};
jest.mock('@/data/MemberProvider', () => ({
  useMember: () => ({ store: mockStore, drafts: mockDrafts }),
}));
jest.mock('@/data/gym-api', () => ({ gymCommand: jest.fn() }));
jest.mock('../GymProvider', () => ({
  useGym: () => ({
    gym: { id: 'gym-1', timezone: 'Asia/Kolkata' },
    role: 'owner',
    can: () => true,
  }),
}));
jest.mock('../hooks', () => ({
  useGymAccount: () => ({
    account: { member: SERVER },
    error: '',
    failure: null,
    reload: jest.fn(),
  }),
}));

const KEY = 'gym:gym-1:member:member-1';
const stored = () => JSON.stringify(mockDrafts[KEY]);
const autosave = () => act(async () => void jest.advanceTimersByTime(400));

beforeEach(() => {
  jest.useFakeTimers();
  setCurrentLocale('en');
  mockStore.saveDraft.mockClear();
  for (const key of Object.keys(mockDrafts)) delete mockDrafts[key];
});
afterEach(() => jest.useRealTimers());

test('opening the edit form caches no phone, email, notes or name from the server', async () => {
  await renderKit(<GymMemberEditScreen />);
  await autosave();
  expect(mockStore.saveDraft).toHaveBeenCalled();
  for (const value of [SERVER.phone, SERVER.email, SERVER.notes, SERVER.name])
    expect(stored()).not.toContain(value);
});

test('what staff type is kept, and only that', async () => {
  await renderKit(<GymMemberEditScreen />);
  await act(async () =>
    fireEvent.changeText(screen.getByDisplayValue(SERVER.phone), '+919811111111'),
  );
  await autosave();
  expect(stored()).toContain('+919811111111');
  expect(stored()).not.toContain(SERVER.email);
  expect(stored()).not.toContain(SERVER.notes);
});

test('a kept change comes back beside the server values, with the same operation id', async () => {
  mockDrafts[KEY] = { id: 'member-1', operation: 'op-kept', phone: '+919811111111' };
  await renderKit(<GymMemberEditScreen />);
  expect(screen.getByDisplayValue('+919811111111')).toBeOnTheScreen();
  expect(screen.getByDisplayValue(SERVER.email)).toBeOnTheScreen();
  expect(screen.getByDisplayValue(SERVER.notes)).toBeOnTheScreen();
  await autosave();
  expect(mockDrafts[KEY]).toMatchObject({ operation: 'op-kept', phone: '+919811111111' });
});
