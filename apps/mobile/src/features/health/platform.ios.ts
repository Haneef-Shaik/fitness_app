import { Linking } from 'react-native';
import type { HealthProbe } from './probe';
import type { HealthAccess, HealthStore } from './types';

/** AP-10, iOS: body mass through Apple Health (@kingstinct/react-native-healthkit, MIT). Proven on a device in OW-17. */

const BODY_MASS = 'HKQuantityTypeIdentifierBodyMass';
/** HealthKit replaces a sample with the same sync identifier when the version rises. */
const SYNC_ID = 'HKSyncIdentifier';
const SYNC_VERSION = 'HKSyncVersion';

/**
 * The library is loaded on first use, not with the app: its native module starts when it is imported, and a member who
 * never opens connected apps should not pay for it.
 */
const healthKit = () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- loaded on first use, see above
  require('@kingstinct/react-native-healthkit') as typeof import('@kingstinct/react-native-healthkit');

/**
 * Apple Health never tells an app whether reading was refused: a refused read returns no samples. So `read` here means
 * only that the member has been asked. Writing is known.
 */
async function granted(): Promise<HealthAccess> {
  const {
    AuthorizationRequestStatus,
    AuthorizationStatus,
    authorizationStatusFor,
    getRequestStatusForAuthorization,
  } = healthKit();
  const asked = await getRequestStatusForAuthorization({ toRead: [BODY_MASS] });
  return {
    read: asked === AuthorizationRequestStatus.unnecessary,
    write: authorizationStatusFor(BODY_MASS) === AuthorizationStatus.sharingAuthorized,
  };
}

export const healthStore: HealthStore | null = {
  source: 'apple_health',
  async availability() {
    return healthKit().isHealthDataAvailable() ? 'available' : 'unavailable';
  },
  granted,
  async request(wanted) {
    if (!wanted.read && !wanted.write) return { read: false, write: false };
    await healthKit().requestAuthorization({
      toRead: wanted.read ? [BODY_MASS] : [],
      toShare: wanted.write ? [BODY_MASS] : [],
    });
    return granted();
  },
  async read(since) {
    const samples = await healthKit().queryQuantitySamples(BODY_MASS, {
      unit: 'kg',
      limit: 0,
      ascending: true,
      filter: { date: { startDate: new Date(since) } },
    });
    return samples.map((sample) => {
      const marker = sample.metadata?.[SYNC_ID];
      return {
        externalId: sample.uuid,
        measuredAt: sample.startDate.toISOString(),
        weightKg: sample.quantity,
        sourceApp: sample.sourceRevision?.source.bundleIdentifier ?? null,
        marker: typeof marker === 'string' ? marker : null,
      };
    });
  },
  async write(records) {
    const { saveQuantitySample } = healthKit();
    for (const record of records) {
      const at = new Date(record.measuredAt);
      const saved = await saveQuantitySample(BODY_MASS, 'kg', record.weightKg, at, at, {
        [SYNC_ID]: record.marker,
        [SYNC_VERSION]: record.version,
      });
      if (!saved) throw new Error('Apple Health did not save the weight');
    }
  },
  async remove(markers) {
    const { ComparisonPredicateOperator, deleteObjects } = healthKit();
    for (const marker of markers) {
      await deleteObjects(BODY_MASS, {
        metadata: {
          withMetadataKey: SYNC_ID,
          operatorType: ComparisonPredicateOperator.equalTo,
          value: marker,
        },
      });
    }
  },
  async openSettings() {
    await Linking.openURL('x-apple-health://');
  },
};

export const healthProbe: HealthProbe | null = null;
