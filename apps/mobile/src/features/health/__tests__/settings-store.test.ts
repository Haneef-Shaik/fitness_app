/** AP-10: a damaged or unsavable choice never starts a sync and never loses another change. */
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  clearHealthSettings,
  HEALTH_OFF,
  healthSettingsKey,
  loadHealthSettings,
  saveHealthSettings,
} from '../settings-store';
import { OWNER } from './health-fixtures';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

beforeEach(async () => {
  await AsyncStorage.clear();
});

it.each([
  ['not JSON', '{read'],
  ['the wrong shape', '{"read":"yes","write":true}'],
  ['null', 'null'],
])('reads %s as off', async (_name, raw) => {
  await AsyncStorage.setItem(healthSettingsKey(OWNER), raw);
  expect(await loadHealthSettings(OWNER)).toEqual(HEALTH_OFF);
});

it('keeps both of two changes made at once', async () => {
  await Promise.all([
    saveHealthSettings(OWNER, (current) => ({ ...current, read: true })),
    saveHealthSettings(OWNER, (current) => ({ ...current, write: true })),
  ]);
  expect(await loadHealthSettings(OWNER)).toMatchObject({ read: true, write: true });
});

it('reports a save that failed and still takes the next one', async () => {
  jest.spyOn(AsyncStorage, 'setItem').mockRejectedValueOnce(new Error('disk full'));
  await expect(
    saveHealthSettings(OWNER, (current) => ({ ...current, read: true })),
  ).rejects.toThrow('disk full');
  await saveHealthSettings(OWNER, (current) => ({ ...current, write: true }));
  expect(await loadHealthSettings(OWNER)).toMatchObject({ read: false, write: true });
});

it('removes what it holds for one account only', async () => {
  const other = '00000000-0000-4000-8000-0000000000ff';
  await saveHealthSettings(OWNER, (current) => ({ ...current, read: true }));
  await saveHealthSettings(other, (current) => ({ ...current, read: true }));
  await clearHealthSettings(OWNER);
  expect(await AsyncStorage.getItem(healthSettingsKey(OWNER))).toBeNull();
  expect(await loadHealthSettings(other)).toMatchObject({ read: true });
});
