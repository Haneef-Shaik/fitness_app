/** K-09 connected apps: the member chooses each direction for weight, sees what a sync did and what stopped it. */
import { AccessibilityInfo } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { t, tf } from '@/lib/i18n';
import { PRIVACY_POLICY_URL } from '@/lib/legal-links';
import { memberFixture, OWNER } from '@/features/settings/__tests__/settings-fixtures';
import { renderKit } from '@/ui/__tests__/kit-harness';
import { ConnectedAppsScreen } from '../ConnectedAppsScreen';
import { loadHealthSettings, saveHealthSettings } from '../settings-store';
import { resetHealthOutcomes } from '../use-health-sync';
import { fakeHealthStore, typed } from './health-fixtures';

jest.mock('react-native-reanimated', () =>
  jest.requireActual('@/motion/__tests__/reanimated-fake'),
);
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: jest.fn(() => ({ width: 411, height: 914, scale: 2.625, fontScale: 1 })),
}));
jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: jest.requireActual('react-native').View,
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), push: jest.fn(), canGoBack: () => true }),
}));
jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
jest.mock('expo-crypto', () => ({ randomUUID: () => '00000000-0000-4000-8000-000000000042' }));
const mockSaveBody = jest.fn(async () => undefined);
jest.mock('@/data/api', () => ({
  saveBody: (...args: unknown[]) => mockSaveBody(...(args as [])),
  currentUserId: async () =>
    jest.requireActual('@/features/settings/__tests__/settings-fixtures').OWNER,
}));
let mockMember: ReturnType<typeof member>;
jest.mock('@/data/MemberProvider', () => ({ useMember: () => mockMember }));
const mockBrowser = jest.fn(async () => ({ type: 'opened' }));
jest.mock('expo-web-browser', () => ({
  openBrowserAsync: (...args: unknown[]) => mockBrowser(...(args as [])),
}));
jest.mock('../platform', () => ({ healthStore: null, healthProbe: null }));

const member = (over: { offline?: boolean; body?: ReturnType<typeof typed>[] } = {}) => {
  const base = memberFixture(over.offline === undefined ? {} : { offline: over.offline });
  return {
    ...base,
    lastLoadedAt: '2027-01-11T00:00:00.000Z',
    data: { ...base.data, body: over.body ?? [] },
  };
};
const flush = () => act(async () => {});
const read = () => screen.getByRole('switch', { name: /^Read weight from/ });
const write = () => screen.getByRole('switch', { name: /^Write weight to/ });
const press = (element: ReturnType<typeof read>) => act(async () => fireEvent.press(element));
const button = (name: string) => screen.getByRole('button', { name });
const APP = { app: 'Health Connect' };
const on = (over = {}) =>
  saveHealthSettings(OWNER, () => ({
    read: true,
    write: true,
    since: '2026-12-12T00:00:00.000Z',
    exported: {},
    lastSyncAt: null,
    ...over,
  }));

async function open(health: ReturnType<typeof fakeHealthStore> | null, probe: never | null = null) {
  await renderKit(<ConnectedAppsScreen health={health} probe={probe} />);
  await flush();
  await flush();
}

beforeEach(async () => {
  await AsyncStorage.clear();
  await saveHealthSettings(OWNER, (current) => ({
    ...current,
    read: false,
    write: false,
    since: null,
    exported: {},
    lastSyncAt: null,
  }));
  resetHealthOutcomes();
  mockMember = member();
  mockSaveBody.mockClear();
});

describe('ConnectedAppsScreen (K-09)', () => {
  it('starts with both directions off and asks the health app for nothing', async () => {
    const health = fakeHealthStore();
    await open(health);
    expect(screen.getByText(tf('healthIntro', APP))).toBeOnTheScreen();
    expect(read()).not.toBeChecked();
    expect(write()).not.toBeChecked();
    expect(screen.queryByRole('button', { name: t('healthSyncNow') })).toBeNull();
    expect(health.request).not.toHaveBeenCalled();
    expect(health.read).not.toHaveBeenCalled();
  });

  it('asks only for the direction turned on, keeps the choice and syncs', async () => {
    const health = fakeHealthStore({ records: [{ externalId: 'a', weightKg: 70, marker: null }] });
    await open(health);
    await press(read());
    await flush();
    expect(health.request).toHaveBeenCalledWith({ read: true, write: false });
    expect(read()).toBeChecked();
    expect(write()).not.toBeChecked();
    expect(mockSaveBody).toHaveBeenCalledTimes(1);
    expect(health.write).not.toHaveBeenCalled();
    const settings = await loadHealthSettings(OWNER);
    expect(settings).toMatchObject({ read: true, write: false });
    expect(Date.now() - Date.parse(settings.since!)).toBeGreaterThan(29 * 86_400_000);
    expect(
      screen.getByText(tf('healthResult', { ...APP, imported: 1, written: 0, removed: 0 })),
    ).toBeOnTheScreen();
    expect(screen.getByText(/^Last updated /)).toBeOnTheScreen();
  });

  it('sends an imported weight as a new entry that keeps where it came from', async () => {
    await open(fakeHealthStore({ records: [{ externalId: 'a', weightKg: 70, marker: null }] }));
    await press(read());
    await flush();
    expect(mockSaveBody).toHaveBeenCalledWith(
      expect.objectContaining({
        source: 'health_connect',
        externalId: 'a',
        sourceApp: 'com.example.scale',
        weightKg: 70,
      }),
      expect.objectContaining({ baseRevision: 0 }),
    );
  });

  it('keeps the first start date when a direction is turned on again', async () => {
    await on({ read: false, write: false, since: '2026-12-01T00:00:00.000Z' });
    await open(fakeHealthStore());
    await press(read());
    await flush();
    expect((await loadHealthSettings(OWNER)).since).toBe('2026-12-01T00:00:00.000Z');
  });

  it('looks back 30 days, not further', async () => {
    await open(fakeHealthStore());
    await press(read());
    await flush();
    const { since } = await loadHealthSettings(OWNER);
    expect(Date.now() - Date.parse(since!)).toBeLessThan(31 * 86_400_000);
  });

  it('offers to open the health app only where the store can', async () => {
    const { openSettings: _none, ...health } = fakeHealthStore({
      access: { read: false, write: false },
    });
    await open(health as never);
    await press(write());
    expect(screen.getByText(tf('healthRefused', APP))).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: tf('healthOpenApp', APP) })).toBeNull();
  });

  it('says when the choice could not be saved', async () => {
    await open(fakeHealthStore());
    jest.spyOn(AsyncStorage, 'setItem').mockRejectedValueOnce(new Error('disk full'));
    await press(read());
    await flush();
    expect(screen.getByText(tf('healthSaveFailed', APP))).toBeOnTheScreen();
    expect(read()).not.toBeChecked();
  });

  it('says when writing was removed', async () => {
    await on();
    await open(fakeHealthStore({ access: { read: true, write: false } }));
    expect(screen.getByText(tf('healthRevokedWrite', APP))).toBeOnTheScreen();
  });

  it('stays off when the health app refuses, and offers to open it', async () => {
    const health = fakeHealthStore({ access: { read: false, write: false } });
    await open(health);
    await press(write());
    expect(write()).not.toBeChecked();
    expect(screen.getByText(tf('healthRefused', APP))).toBeOnTheScreen();
    await press(button(tf('healthOpenApp', APP)));
    expect(health.openSettings).toHaveBeenCalled();
    expect((await loadHealthSettings(OWNER)).write).toBe(false);
  });

  it('says access was removed, stops that direction and offers to allow it again', async () => {
    await on();
    const health = fakeHealthStore({ access: { read: false, write: true } });
    await open(health);
    expect(screen.getByText(tf('healthRevokedRead', APP))).toBeOnTheScreen();
    expect(screen.queryByText(tf('healthRevokedWrite', APP))).toBeNull();
    expect(health.read).not.toHaveBeenCalled();
    await press(button(t('healthAllowAgain')));
    expect(health.request).toHaveBeenCalledWith({ read: true, write: true });
  });

  it('turns both off with Stop syncing and removes nothing', async () => {
    await on();
    const health = fakeHealthStore();
    mockMember = member({ body: [typed(1)] });
    await open(health);
    await press(button(t('healthSyncNow')));
    await press(button(t('healthStop')));
    expect(read()).not.toBeChecked();
    expect(write()).not.toBeChecked();
    expect(screen.getByText(tf('healthStopped', APP))).toBeOnTheScreen();
    expect(health.remove).not.toHaveBeenCalled();
    expect(mockMember.data.body).toHaveLength(1);
    // What was copied is remembered, so turning on again does not copy it twice.
    expect(Object.keys((await loadHealthSettings(OWNER)).exported)).toHaveLength(1);
  });

  it('turns one direction off without asking the health app', async () => {
    await on();
    const health = fakeHealthStore();
    await open(health);
    health.request.mockClear();
    await press(read());
    expect(read()).not.toBeChecked();
    expect(write()).toBeChecked();
    expect(health.request).not.toHaveBeenCalled();
  });

  it('says reading waits for a connection', async () => {
    await on();
    mockMember = member({ offline: true });
    await open(fakeHealthStore());
    await press(button(t('healthSyncNow')));
    expect(screen.getByText(tf('healthOffline', APP))).toBeOnTheScreen();
  });

  it('says when a sync failed', async () => {
    await on();
    const health = fakeHealthStore();
    health.read.mockRejectedValue(new Error('secret provider text'));
    await open(health);
    await press(button(t('healthSyncNow')));
    expect(screen.getByText(t('healthError'))).toBeOnTheScreen();
    expect(screen.queryByText(/secret provider text/)).toBeNull();
  });

  it.each([
    ['unavailable', 'healthUnavailable'],
    ['update_needed', 'healthUpdateNeeded'],
  ] as const)('shows %s with no switches', async (availability, key) => {
    await open(fakeHealthStore({ availability }));
    expect(screen.getByText(tf(key, APP))).toBeOnTheScreen();
    expect(screen.queryByRole('switch')).toBeNull();
  });

  it('says where weight sync works on a device with no health store', async () => {
    await open(null);
    expect(screen.getByText(t('healthNoStore'))).toBeOnTheScreen();
    expect(screen.queryByRole('switch')).toBeNull();
  });

  it('warns that Apple Health does not say whether reading was refused', async () => {
    const health = { ...fakeHealthStore(), source: 'apple_health' as const };
    await open(health as never);
    expect(screen.getByText(t('healthAppleReadNote'))).toBeOnTheScreen();
  });

  it('gives a journey build its test actions, and lists only what the filtered read returns', async () => {
    const health = fakeHealthStore({
      records: [{ externalId: 'a', weightKg: 64.5, marker: 'probe:x' }],
    });
    const probe = { write: jest.fn(async () => {}), clear: jest.fn(async () => {}) };
    await open(health, probe as never);
    await press(button(t('healthProbeWrite')));
    expect(probe.write).toHaveBeenCalledWith(64.5);
    await press(button(t('healthProbeShow')));
    expect(
      screen.getByText(tf('healthProbeList', { count: 1, list: '64.5 kg (test)' })),
    ).toBeTruthy();
    await press(button(t('healthProbeClear')));
    expect(probe.clear).toHaveBeenCalled();
  });

  it('shows no test actions without the probe', async () => {
    await open(fakeHealthStore());
    expect(screen.queryByRole('button', { name: t('healthProbeWrite') })).toBeNull();
    expect(screen.queryByRole('button', { name: t('healthProbeShow') })).toBeNull();
  });
});

it('links to the privacy policy before any weight is shared (Health Connect rules)', async () => {
  await open(fakeHealthStore());
  fireEvent.press(screen.getByRole('link', { name: 'Read the privacy policy' }));
  expect(mockBrowser).toHaveBeenCalledWith(PRIVACY_POLICY_URL);
});
