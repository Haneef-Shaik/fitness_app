import { deviceStore } from '@/features/auth/device-store';
import { parseSnapshot, type WidgetSnapshot } from './snapshot';

/** In the keystore-backed store, like the other health-adjacent values this phone keeps outside the member cache. */
export const SNAPSHOT_KEY = 'fitlog.widget.snapshot.v1';

export async function readSnapshot(): Promise<WidgetSnapshot | null> {
  try {
    return parseSnapshot(await deviceStore.getItem(SNAPSHOT_KEY));
  } catch {
    // Unreadable is the same as nothing saved: the widget asks to be opened.
    return null;
  }
}

export function saveSnapshot(snapshot: WidgetSnapshot | null): Promise<void> {
  return snapshot === null
    ? deviceStore.removeItem(SNAPSHOT_KEY)
    : deviceStore.setItem(SNAPSHOT_KEY, JSON.stringify(snapshot));
}
