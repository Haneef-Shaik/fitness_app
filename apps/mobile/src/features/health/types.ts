import type { HealthSource } from '@fitlog/domain';

/**
 * AP-10: the one shape Health Connect (platform.android.ts) and Apple Health (platform.ios.ts) are used through. It knows
 * one data type, body weight: there is no way to ask a health store for anything else from here.
 */

/** `update_needed`: Health Connect is missing or too old on this phone (Android 13 and earlier). */
export type HealthAvailability = 'available' | 'update_needed' | 'unavailable';

export interface HealthAccess {
  readonly read: boolean;
  readonly write: boolean;
}

/** A weight as the health store holds it. */
export interface HealthWeight {
  /** The store's own id for the record. */
  readonly externalId: string;
  readonly measuredAt: string;
  readonly weightKg: number;
  /** The package or bundle id of the app that recorded it. */
  readonly sourceApp: string | null;
  /** The id the writing app gave the record; FitLog's own start with `FITLOG_MARKER`. */
  readonly marker: string | null;
}

export interface HealthWrite {
  readonly marker: string;
  /** The entry's revision: the store replaces the record with the same marker when this rises. */
  readonly version: number;
  readonly measuredAt: string;
  readonly weightKg: number;
}

export interface HealthStore {
  readonly source: HealthSource;
  availability(): Promise<HealthAvailability>;
  /** What the app may do now. Apple Health never says whether reading was refused; see platform.ios.ts. */
  granted(): Promise<HealthAccess>;
  /** Asks the system for the wanted access, then returns what is granted. */
  request(wanted: HealthAccess): Promise<HealthAccess>;
  read(since: string): Promise<readonly HealthWeight[]>;
  write(records: readonly HealthWrite[]): Promise<void>;
  /** Removes records this app wrote, by their marker. It cannot touch another app's records. */
  remove(markers: readonly string[]): Promise<void>;
  /** Only where the system gives a way in that is not a link: Health Connect. */
  openSettings?(): Promise<void>;
}

/** Every record FitLog writes is marked with this and the body entry's id, and is never read back in: no loop. */
export const FITLOG_MARKER = 'fitlog:body:';
export const markerFor = (entryId: string) => `${FITLOG_MARKER}${entryId}`;
