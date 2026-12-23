import { Platform } from 'react-native';
import {
  deleteRecordsByTimeRange,
  deleteRecordsByUuids,
  getGrantedPermissions,
  getSdkStatus,
  initialize,
  insertRecords,
  openHealthConnectSettings,
  readRecords,
  requestPermission,
  SdkAvailabilityStatus,
  type Permission,
} from 'react-native-health-connect';
import type { HealthProbe } from './probe';
import type { HealthAccess, HealthStore, HealthWeight, HealthWrite } from './types';

/** AP-10, Android: weight through Health Connect (react-native-health-connect, MIT). */

/** Health Connect's library needs API 26; the app supports Android 10 and later (docs/architecture/004). */
const MIN_API = 26;
const PAGE_SIZE = 1000;
/** A bound on paging: 30 days of weights are nowhere near it. */
const MAX_PAGES = 50;
/** Health Connect's recording method for a value the member typed. */
const MANUAL_ENTRY = 3;
/** The journey build's application id (scripts/journeys/config.mjs). */
export const PROBE_ORIGIN = 'com.fitlog.app.journeys';
/** A journey build talks to a disposable stack on this computer; a build pointed anywhere else never probes. */
const LOCAL_BACKEND = /^http:\/\/127\.0\.0\.1:\d+$/;
/**
 * Set only in the journey build used for the device run (docs/evidence/AP-10). It limits every read to records the
 * journey app itself wrote, so the run never reads the phone owner's health data, and it can write a test weight that
 * carries no FitLog marker, standing in for another app's. No store or development build sets it.
 */
const PROBING =
  process.env.EXPO_PUBLIC_HEALTH_PROBE === '1' &&
  LOCAL_BACKEND.test(process.env.EXPO_PUBLIC_SUPABASE_URL ?? '');

async function ready() {
  if (!(await initialize())) throw new Error('Health Connect could not start');
}

async function granted(): Promise<HealthAccess> {
  await ready();
  const permissions = await getGrantedPermissions();
  const has = (accessType: 'read' | 'write') =>
    permissions.some((p) => p.recordType === 'Weight' && p.accessType === accessType);
  return { read: has('read'), write: has('write') };
}

async function read(since: string): Promise<readonly HealthWeight[]> {
  await ready();
  let found: readonly HealthWeight[] = [];
  let pageToken: string | undefined;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const response = await readRecords('Weight', {
      timeRangeFilter: { operator: 'after', startTime: since },
      pageSize: PAGE_SIZE,
      ...(PROBING ? { dataOriginFilter: [PROBE_ORIGIN] } : {}),
      ...(pageToken ? { pageToken } : {}),
    });
    found = found.concat(
      response.records.map((record) => ({
        externalId: record.metadata?.id ?? '',
        measuredAt: record.time,
        weightKg: record.weight.inKilograms,
        sourceApp: record.metadata?.dataOrigin ?? null,
        marker: record.metadata?.clientRecordId ?? null,
      })),
    );
    pageToken = response.pageToken;
    if (!pageToken) break;
  }
  return found;
}

const toRecord = (
  weightKg: number,
  time: string,
  clientRecordId: string,
  clientRecordVersion: number,
) => ({
  recordType: 'Weight' as const,
  time,
  weight: { value: weightKg, unit: 'kilograms' as const },
  metadata: { clientRecordId, clientRecordVersion, recordingMethod: MANUAL_ENTRY },
});

export const healthStore: HealthStore | null = {
  source: 'health_connect',
  async availability() {
    if (Number(Platform.Version) < MIN_API) return 'unavailable';
    const status = await getSdkStatus();
    if (status === SdkAvailabilityStatus.SDK_AVAILABLE) return 'available';
    return status === SdkAvailabilityStatus.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED
      ? 'update_needed'
      : 'unavailable';
  },
  granted,
  async request(wanted) {
    const permissions: Permission[] = [
      ...(wanted.read ? [{ accessType: 'read' as const, recordType: 'Weight' as const }] : []),
      ...(wanted.write ? [{ accessType: 'write' as const, recordType: 'Weight' as const }] : []),
    ];
    if (permissions.length === 0) return { read: false, write: false };
    await ready();
    await requestPermission(permissions);
    return granted();
  },
  read,
  async write(records: readonly HealthWrite[]) {
    await ready();
    await insertRecords(
      records.map((r) => toRecord(r.weightKg, r.measuredAt, r.marker, r.version)),
    );
  },
  async remove(markers) {
    await ready();
    await deleteRecordsByUuids('Weight', [], [...markers]);
  },
  async openSettings() {
    openHealthConnectSettings();
  },
};

export const healthProbe: HealthProbe | null = PROBING
  ? {
      async write(weightKg) {
        await ready();
        const now = new Date().toISOString();
        await insertRecords([toRecord(weightKg, now, `probe:${now}`, 1)]);
      },
      async clear(since) {
        await ready();
        // Health Connect lets an app delete only what it wrote itself.
        await deleteRecordsByTimeRange('Weight', { operator: 'after', startTime: since });
      },
    }
  : null;
