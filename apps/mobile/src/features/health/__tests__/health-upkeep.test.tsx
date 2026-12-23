/** The signed-in app syncs on start, on return and when a body entry changes, and only when the member chose to. */
import { AppState, type AppStateStatus } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, render } from '@testing-library/react-native';
import { HealthUpkeep } from '../HealthUpkeep';
import { saveHealthSettings } from '../settings-store';
import { resetHealthOutcomes } from '../use-health-sync';
import { fakeHealthStore, typed, OWNER } from './health-fixtures';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('expo-crypto', () => ({ randomUUID: () => '00000000-0000-4000-8000-000000000042' }));
jest.mock('@/data/api', () => ({ saveBody: jest.fn(async () => undefined) }));
let mockBody = [typed(1)];
let mockOffline = false;
jest.mock('@/data/MemberProvider', () => ({
  useMember: () => ({
    profile: { id: '00000000-0000-4000-8000-000000000001', timezone: 'Asia/Kolkata' },
    data: { body: mockBody },
    offline: mockOffline,
    store: { onlineWrite: async (work: () => Promise<void>) => work() },
  }),
}));
jest.mock('../platform', () => ({ healthStore: null, healthProbe: null }));

const flush = () => act(async () => {});
const listeners: ((state: AppStateStatus) => void)[] = [];
beforeEach(async () => {
  await AsyncStorage.clear();
  await saveHealthSettings(OWNER, (current) => ({
    ...current,
    read: false,
    write: false,
    since: null,
    exported: {},
  }));
  resetHealthOutcomes();
  mockBody = [typed(1)];
  mockOffline = false;
  listeners.length = 0;
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
    listeners.push(listener as (state: AppStateStatus) => void);
    return { remove: jest.fn() } as never;
  });
});
const turnOn = () =>
  saveHealthSettings(OWNER, (current) => ({
    ...current,
    write: true,
    since: '2026-12-12T00:00:00.000Z',
  }));

it('does not touch the health store while the member has chosen nothing', async () => {
  const health = fakeHealthStore();
  render(<HealthUpkeep health={health} />);
  await flush();
  expect(health.availability).not.toHaveBeenCalled();
});

it('copies on start, again after a new entry, and again on return without copying twice', async () => {
  await turnOn();
  const health = fakeHealthStore();
  const view = render(<HealthUpkeep health={health} />);
  await flush();
  await flush();
  expect(health.write).toHaveBeenCalledTimes(1);

  mockBody = [typed(1), typed(2)];
  view.rerender(<HealthUpkeep health={health} />);
  await flush();
  await flush();
  expect(health.write).toHaveBeenCalledTimes(2);
  expect(health.write.mock.calls[1]?.[0]).toHaveLength(1);

  health.granted.mockClear();
  await act(async () => listeners.forEach((listener) => listener('active')));
  await flush();
  expect(health.granted).toHaveBeenCalled();
  expect(health.write).toHaveBeenCalledTimes(2);
});

it('reads again as soon as the connection is back', async () => {
  await saveHealthSettings(OWNER, (current) => ({
    ...current,
    read: true,
    since: '2026-12-12T00:00:00.000Z',
  }));
  mockOffline = true;
  const health = fakeHealthStore();
  const view = render(<HealthUpkeep health={health} />);
  await flush();
  await flush();
  expect(health.read).not.toHaveBeenCalled();

  mockOffline = false;
  view.rerender(<HealthUpkeep health={health} />);
  await flush();
  await flush();
  expect(health.read).toHaveBeenCalledTimes(1);
});

it('does nothing on a device with no health store', async () => {
  await turnOn();
  expect(() => render(<HealthUpkeep health={null} />)).not.toThrow();
  await flush();
});
