import { Linking } from 'react-native';
import * as hk from '@kingstinct/react-native-healthkit';
import { healthProbe, healthStore } from '../platform.ios';

/** AP-10, iOS: the Apple Health adapter against the library's surface. The run on an iPhone is OW-17. */
jest.mock('@kingstinct/react-native-healthkit', () => ({
  AuthorizationRequestStatus: { unknown: 0, shouldRequest: 1, unnecessary: 2 },
  AuthorizationStatus: { notDetermined: 0, sharingDenied: 1, sharingAuthorized: 2 },
  ComparisonPredicateOperator: { equalTo: 4 },
  isHealthDataAvailable: jest.fn(() => true),
  getRequestStatusForAuthorization: jest.fn(async () => 2),
  authorizationStatusFor: jest.fn(() => 2),
  requestAuthorization: jest.fn(async () => true),
  queryQuantitySamples: jest.fn(async () => []),
  saveQuantitySample: jest.fn(async () => ({ uuid: 'saved' })),
  deleteObjects: jest.fn(async () => 1),
}));

const mocked = jest.mocked(hk);
const store = healthStore!;
const BODY_MASS = 'HKQuantityTypeIdentifierBodyMass';
const SINCE = '2026-12-12T00:00:00.000Z';

describe('the Apple Health store', () => {
  it('is the apple_health source, available when HealthKit is', async () => {
    expect(store.source).toBe('apple_health');
    expect(await store.availability()).toBe('available');
    mocked.isHealthDataAvailable.mockReturnValueOnce(false);
    expect(await store.availability()).toBe('unavailable');
  });

  it('asks only for body mass, and only the chosen direction', async () => {
    await store.request({ read: true, write: false });
    expect(mocked.requestAuthorization).toHaveBeenLastCalledWith({
      toRead: [BODY_MASS],
      toShare: [],
    });
    await store.request({ read: false, write: true });
    expect(mocked.requestAuthorization).toHaveBeenLastCalledWith({
      toRead: [],
      toShare: [BODY_MASS],
    });
    mocked.requestAuthorization.mockClear();
    await store.request({ read: false, write: false });
    expect(mocked.requestAuthorization).not.toHaveBeenCalled();
  });

  it('knows whether writing is allowed; reading only that it was asked, as Apple never says', async () => {
    mocked.authorizationStatusFor.mockReturnValueOnce(1);
    expect(await store.granted()).toEqual({ read: true, write: false });
    mocked.getRequestStatusForAuthorization.mockResolvedValueOnce(1);
    expect(await store.granted()).toEqual({ read: false, write: true });
  });

  it('reads body mass in kilograms from the given time, with provenance and marker', async () => {
    mocked.queryQuantitySamples.mockResolvedValueOnce([
      {
        uuid: 'u-1',
        quantity: 70.5,
        startDate: new Date('2027-01-10T02:00:00Z'),
        sourceRevision: { source: { bundleIdentifier: 'com.example.scale' } },
        metadata: {},
      },
      {
        uuid: 'u-2',
        quantity: 71,
        startDate: new Date('2027-01-10T03:00:00Z'),
        metadata: { HKSyncIdentifier: 'fitlog:body:x' },
      },
    ] as never);
    expect(await store.read(SINCE)).toEqual([
      {
        externalId: 'u-1',
        measuredAt: '2027-01-10T02:00:00.000Z',
        weightKg: 70.5,
        sourceApp: 'com.example.scale',
        marker: null,
      },
      {
        externalId: 'u-2',
        measuredAt: '2027-01-10T03:00:00.000Z',
        weightKg: 71,
        sourceApp: null,
        marker: 'fitlog:body:x',
      },
    ]);
    expect(mocked.queryQuantitySamples).toHaveBeenCalledWith(BODY_MASS, {
      unit: 'kg',
      limit: 0,
      ascending: true,
      filter: { date: { startDate: new Date(SINCE) } },
    });
  });

  it('writes with Apple sync identifier and version, so a rewrite replaces', async () => {
    await store.write([
      { marker: 'fitlog:body:1', version: 2, measuredAt: '2027-01-10T02:00:00.000Z', weightKg: 71 },
    ]);
    const at = new Date('2027-01-10T02:00:00.000Z');
    expect(mocked.saveQuantitySample).toHaveBeenCalledWith(BODY_MASS, 'kg', 71, at, at, {
      HKSyncIdentifier: 'fitlog:body:1',
      HKSyncVersion: 2,
    });
  });

  it('reports a write HealthKit did not save', async () => {
    mocked.saveQuantitySample.mockResolvedValueOnce(undefined as never);
    await expect(
      store.write([
        { marker: 'm', version: 1, measuredAt: '2027-01-10T02:00:00.000Z', weightKg: 70 },
      ]),
    ).rejects.toThrow();
  });

  it('removes by the sync identifier it wrote, and opens the Health app', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined as never);
    await store.remove(['fitlog:body:1']);
    expect(mocked.deleteObjects).toHaveBeenCalledWith(BODY_MASS, {
      metadata: { withMetadataKey: 'HKSyncIdentifier', operatorType: 4, value: 'fitlog:body:1' },
    });
    await store.openSettings();
    expect(open).toHaveBeenCalledWith('x-apple-health://');
  });

  it('has no test probe', () => {
    expect(healthProbe).toBeNull();
  });
});
