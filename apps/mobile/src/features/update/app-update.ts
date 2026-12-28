import { requireOptionalNativeModule } from 'expo';

// Google Play's in-app updates, through the local native module modules/fitlog-app-update (docs/release/UPDATE-NOTICE.md).
// Play itself knows which release each phone may have, so nothing here holds a version number and a release needs no extra step.

/** How Play's own update screen ended. `accepted` is rarely seen: a finished update restarts the app. */
export type UpdateResult = 'accepted' | 'cancelled' | 'failed';

export interface NativeAppUpdate {
  /** Whether Play has a newer release for this phone. Rejects when it cannot say. */
  check(): Promise<boolean>;
  start(): Promise<UpdateResult>;
  /** This app's page in the Play Store. */
  openStore(): Promise<void>;
}

/** Null on the web, on iOS and in an Android build made without the module. */
export const loadAppUpdate = (): NativeAppUpdate | null =>
  requireOptionalNativeModule<NativeAppUpdate>('FitlogAppUpdate');

/**
 * Whether to offer an update. No answer means no: Play rejects when it cannot be reached or does not know this copy of the app,
 * and neither is something the member can act on.
 */
export async function hasUpdate(updates: NativeAppUpdate): Promise<boolean> {
  try {
    return await updates.check();
  } catch {
    return false;
  }
}

/**
 * Runs the update, or opens the store page when Play could not and the member still wants it. False when the store page did
 * not open either.
 */
export async function runUpdate(
  updates: NativeAppUpdate,
  stillWanted: () => boolean = () => true,
): Promise<boolean> {
  const result = await updates.start().catch(() => 'failed' as const);
  if (result !== 'failed' || !stillWanted()) return true;
  try {
    await updates.openStore();
    return true;
  } catch {
    return false;
  }
}
