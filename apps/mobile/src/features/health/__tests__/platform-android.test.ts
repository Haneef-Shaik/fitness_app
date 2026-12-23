import { Platform } from 'react-native';
import * as hc from 'react-native-health-connect';
import { healthProbe, healthStore, PROBE_ORIGIN } from '../platform.android';

jest.mock('react-native-health-connect', () => ({
  SdkAvailabilityStatus: {
    SDK_UNAVAILABLE: 1,
    SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED: 2,
    SDK_AVAILABLE: 3,
  },
  RecordingMethod: { RECORDING_METHOD_MANUAL_ENTRY: 3 },
  initialize: jest.fn(async () => true),
  getSdkStatus: jest.fn(async () => 3),
  getGrantedPermissions: jest.fn(async () => []),
  requestPermission: jest.fn(async () => []),
  readRecords: jest.fn(async () => ({ records: [] })),
  insertRecords: jest.fn(async () => []),
  deleteRecordsByUuids: jest.fn(async () => undefined),
  deleteRecordsByTimeRange: jest.fn(async () => undefined),
  openHealthConnectSettings: jest.fn(),
}));

const mocked = jest.mocked(hc);
const store = healthStore!;
const SINCE = '2026-12-12T00:00:00.000Z';
const version = (api: number) =>
  jest.spyOn(Platform, 'Version', 'get').mockReturnValue(api as never);
const hcRecord = (id: string, kg: number, metadata: Record<string, unknown> = {}) => ({
  time: '2027-01-10T02:00:00Z',
  weight: { inKilograms: kg },
  metadata: { id, dataOrigin: 'com.example.scale', ...metadata },
});

beforeEach(() => {
  version(34);
});
afterEach(() => {
  jest.restoreAllMocks();
});

describe('the Health Connect store', () => {
  it('is the health_connect source', () => {
    expect(store.source).toBe('health_connect');
  });

  it('is unavailable below API 26 without asking the library', async () => {
    version(25);
    expect(await store.availability()).toBe('unavailable');
    expect(mocked.getSdkStatus).not.toHaveBeenCalled();
  });

  it.each([
    [3, 'available'],
    [2, 'update_needed'],
    [1, 'unavailable'],
  ])('reads SDK status %s as %s', async (status, expected) => {
    mocked.getSdkStatus.mockResolvedValueOnce(status as never);
    expect(await store.availability()).toBe(expected);
  });

  it('counts only the weight permissions, each way', async () => {
    mocked.getGrantedPermissions.mockResolvedValueOnce([
      { accessType: 'read', recordType: 'Weight' },
      { accessType: 'write', recordType: 'Steps' },
    ] as never);
    expect(await store.granted()).toEqual({ read: true, write: false });
  });

  it('asks only for the chosen direction, and only for weight', async () => {
    await store.request({ read: true, write: false });
    expect(mocked.requestPermission).toHaveBeenLastCalledWith([
      { accessType: 'read', recordType: 'Weight' },
    ]);
    await store.request({ read: true, write: true });
    expect(mocked.requestPermission).toHaveBeenLastCalledWith([
      { accessType: 'read', recordType: 'Weight' },
      { accessType: 'write', recordType: 'Weight' },
    ]);
    mocked.requestPermission.mockClear();
    await store.request({ read: false, write: false });
    expect(mocked.requestPermission).not.toHaveBeenCalled();
  });

  it('reads every page from the given time, with no origin filter', async () => {
    mocked.readRecords
      .mockResolvedValueOnce({
        records: [hcRecord('a', 70.5, { clientRecordId: 'fitlog:body:x' })],
        pageToken: 'next',
      } as never)
      .mockResolvedValueOnce({ records: [hcRecord('b', 71)] } as never);
    const out = await store.read(SINCE);
    expect(out).toEqual([
      {
        externalId: 'a',
        measuredAt: '2027-01-10T02:00:00Z',
        weightKg: 70.5,
        sourceApp: 'com.example.scale',
        marker: 'fitlog:body:x',
      },
      {
        externalId: 'b',
        measuredAt: '2027-01-10T02:00:00Z',
        weightKg: 71,
        sourceApp: 'com.example.scale',
        marker: null,
      },
    ]);
    expect(mocked.readRecords).toHaveBeenNthCalledWith(1, 'Weight', {
      timeRangeFilter: { operator: 'after', startTime: SINCE },
      pageSize: 1000,
    });
    expect(mocked.readRecords).toHaveBeenNthCalledWith(2, 'Weight', {
      timeRangeFilter: { operator: 'after', startTime: SINCE },
      pageSize: 1000,
      pageToken: 'next',
    });
  });

  it('writes weight in kilograms with the marker, the revision and manual entry', async () => {
    await store.write([
      {
        marker: 'fitlog:body:1',
        version: 4,
        measuredAt: '2027-01-10T02:00:00.000Z',
        weightKg: 71.4,
      },
    ]);
    expect(mocked.insertRecords).toHaveBeenCalledWith([
      {
        recordType: 'Weight',
        time: '2027-01-10T02:00:00.000Z',
        weight: { value: 71.4, unit: 'kilograms' },
        metadata: {
          clientRecordId: 'fitlog:body:1',
          clientRecordVersion: 4,
          recordingMethod: 3,
        },
      },
    ]);
  });

  it('removes its own records by marker, and opens Health Connect settings', async () => {
    await store.remove(['fitlog:body:1']);
    expect(mocked.deleteRecordsByUuids).toHaveBeenCalledWith('Weight', [], ['fitlog:body:1']);
    await store.openSettings?.();
    expect(mocked.openHealthConnectSettings).toHaveBeenCalled();
  });

  it('fails rather than carry on when Health Connect cannot start', async () => {
    mocked.initialize.mockResolvedValueOnce(false);
    await expect(store.read(SINCE)).rejects.toThrow();
    expect(mocked.readRecords).not.toHaveBeenCalled();
  });

  it('has no test probe in a normal build', () => {
    expect(healthProbe).toBeNull();
  });
});

describe('the journey-build probe', () => {
  /** The module as a journey build with the probe holds it, with that registry's own copy of the library mock. */
  const load = (backend = 'http://127.0.0.1:55321') => {
    const beforeUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
    process.env.EXPO_PUBLIC_SUPABASE_URL = backend;
    let made!: { probed: typeof import('../platform.android'); library: typeof hc };
    const before = process.env.EXPO_PUBLIC_HEALTH_PROBE;
    process.env.EXPO_PUBLIC_HEALTH_PROBE = '1';
    jest.isolateModules(() => {
      made = {
        // eslint-disable-next-line @typescript-eslint/no-require-imports -- the probe flag is read when the module loads
        probed: require('../platform.android'),
        // eslint-disable-next-line @typescript-eslint/no-require-imports -- the mock this registry holds
        library: require('react-native-health-connect'),
      };
    });
    if (before === undefined) delete process.env.EXPO_PUBLIC_HEALTH_PROBE;
    else process.env.EXPO_PUBLIC_HEALTH_PROBE = before;
    if (beforeUrl === undefined) delete process.env.EXPO_PUBLIC_SUPABASE_URL;
    else process.env.EXPO_PUBLIC_SUPABASE_URL = beforeUrl;
    return made;
  };

  it('reads only records the journey app wrote, so no real health data is read', async () => {
    const { probed, library } = load();
    await probed.healthStore!.read(SINCE);
    const calls = jest.mocked(library.readRecords).mock.calls;
    expect(calls).toHaveLength(1);
    expect(calls[0]?.[1].dataOriginFilter).toEqual([PROBE_ORIGIN]);
    expect(PROBE_ORIGIN).toBe('com.fitlog.app.journeys');
  });

  it.each(['https://project.supabase.co', 'https://127.0.0.1.example.com', ''])(
    'stays off in a build pointed at %s, whatever the flag says',
    async (backend) => {
      const { probed, library } = load(backend);
      expect(probed.healthProbe).toBeNull();
      await probed.healthStore!.read(SINCE);
      expect(jest.mocked(library.readRecords).mock.calls[0]?.[1]).not.toHaveProperty(
        'dataOriginFilter',
      );
    },
  );

  it('writes an unmarked test weight, and clears only what this app wrote', async () => {
    const { probed, library } = load();
    await probed.healthProbe!.write(64.5);
    const [records] = jest.mocked(library.insertRecords).mock.calls[0] ?? [];
    expect(records?.[0]).toMatchObject({ recordType: 'Weight', weight: { value: 64.5 } });
    expect(JSON.stringify(records)).not.toContain('fitlog:body:');
    await probed.healthProbe!.clear(SINCE);
    expect(library.deleteRecordsByTimeRange).toHaveBeenCalledWith('Weight', {
      operator: 'after',
      startTime: SINCE,
    });
  });
});
