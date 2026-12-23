import type { BodyEntry } from '@fitlog/domain';
import type { HealthAccess, HealthAvailability, HealthStore, HealthWeight } from '../types';

export const OWNER = '00000000-0000-4000-8000-000000000001';

export function typed(n: number, over: Partial<BodyEntry> = {}): BodyEntry {
  return {
    id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
    ownerId: OWNER,
    measuredAt: '2027-01-10T02:00:00.000Z',
    localDate: '2027-01-10',
    timezone: 'Asia/Kolkata',
    weightKg: 71.4,
    bodyFat: null,
    measurements: {},
    notes: '',
    deletedAt: null,
    revision: 1,
    source: null,
    externalId: null,
    sourceApp: null,
    ...over,
  };
}

type Seed = Pick<HealthWeight, 'externalId' | 'weightKg' | 'marker'>;
const seeded = (seed: Seed): HealthWeight => ({
  // In the past for any clock the tests run on: a sync refuses a weight from the future.
  measuredAt: '2026-12-20T02:00:00.000Z',
  sourceApp: 'com.example.scale',
  ...seed,
});

/** A health store in memory: it keeps what is written, by marker, as Health Connect and HealthKit both do. */
export function fakeHealthStore({
  records = [],
  availability = 'available',
  access = { read: true, write: true },
}: {
  records?: Seed[];
  availability?: HealthAvailability;
  access?: HealthAccess;
} = {}) {
  let held: readonly HealthWeight[] = records.map(seeded);
  let granted = access;
  const store = {
    source: 'health_connect' as const,
    availability: jest.fn(async () => availability),
    granted: jest.fn(async () => granted),
    request: jest.fn(async (wanted: HealthAccess) => ({
      read: wanted.read && granted.read,
      write: wanted.write && granted.write,
    })),
    read: jest.fn(async () => held),
    write: jest.fn(async (writes: Parameters<HealthStore['write']>[0]) => {
      for (const w of writes) {
        held = [
          ...held.filter((r) => r.marker !== w.marker),
          {
            externalId: `hc-of-${w.marker}`,
            measuredAt: w.measuredAt,
            weightKg: w.weightKg,
            sourceApp: 'com.fitlog.app',
            marker: w.marker,
          },
        ];
      }
    }),
    remove: jest.fn(async (markers: readonly string[]) => {
      held = held.filter((r) => r.marker === null || !markers.includes(r.marker));
    }),
    openSettings: jest.fn(async () => undefined),
  };
  return {
    ...store,
    records: () => held,
    add: (seed: Seed) => {
      held = [...held, seeded(seed)];
    },
    revoke: (next: HealthAccess) => {
      granted = next;
    },
  };
}
