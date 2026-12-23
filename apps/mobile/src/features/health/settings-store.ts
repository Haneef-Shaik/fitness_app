import { useEffect, useSyncExternalStore } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { z } from 'zod';

/**
 * AP-10: the member's weight sync choice on this phone, per account: the system permission belongs to the app, so a second
 * account signing in must choose for itself. It holds choices, record ids and revisions, never a weight.
 */
const settingsSchema = z.object({
  read: z.boolean(),
  write: z.boolean(),
  /** How far back a sync looks: 30 days before the first time a choice was turned on. */
  since: z.string().nullable(),
  /** The revision of each body entry this phone wrote to the health store. */
  exported: z.record(z.string(), z.number().int().positive()),
  lastSyncAt: z.string().nullable(),
  /** External ids left out as copies of a weight already here, so that editing that weight does not bring them back. */
  skipped: z.array(z.string()).optional(),
});
export type HealthSettings = z.infer<typeof settingsSchema>;

export const HEALTH_OFF: HealthSettings = Object.freeze({
  read: false,
  write: false,
  since: null,
  exported: {},
  lastSyncAt: null,
});

export const healthSettingsKey = (ownerId: string) => `fitlog.health.weight.v1.${ownerId}`;

const latest = new Map<string, HealthSettings>();
const listeners = new Set<() => void>();
const publish = (ownerId: string, settings: HealthSettings) => {
  latest.set(ownerId, settings);
  listeners.forEach((notify) => notify());
};

/** What is saved; anything unreadable or malformed is off, so a damaged value never starts a sync. */
export async function loadHealthSettings(ownerId: string): Promise<HealthSettings> {
  const raw = await AsyncStorage.getItem(healthSettingsKey(ownerId));
  let value: unknown = null;
  try {
    value = raw === null ? null : JSON.parse(raw);
  } catch {
    value = null;
  }
  const parsed = settingsSchema.safeParse(value);
  return parsed.success ? parsed.data : HEALTH_OFF;
}

let writes: Promise<unknown> = Promise.resolve();

/** Changes the saved value from the latest one, one change at a time. Rejects when it cannot be saved. */
export function saveHealthSettings(
  ownerId: string,
  change: (current: HealthSettings) => HealthSettings,
): Promise<HealthSettings> {
  const next = writes.then(async () => {
    const settings = change(await loadHealthSettings(ownerId));
    await AsyncStorage.setItem(healthSettingsKey(ownerId), JSON.stringify(settings));
    publish(ownerId, settings);
    return settings;
  });
  writes = next.catch(() => undefined);
  return next;
}

/** Forgets one account's choice and ids, when the account is deleted. */
export function clearHealthSettings(ownerId: string): Promise<void> {
  const next = writes.then(async () => {
    await AsyncStorage.removeItem(healthSettingsKey(ownerId));
    publish(ownerId, HEALTH_OFF);
  });
  writes = next.catch(() => undefined);
  return next;
}

const subscribe = (notify: () => void) => {
  listeners.add(notify);
  return () => {
    listeners.delete(notify);
  };
};

/** The member's choice, kept current across screens; null while it is first being read. */
export function useHealthSettings(ownerId: string): HealthSettings | null {
  const value = useSyncExternalStore(subscribe, () => latest.get(ownerId) ?? null);
  useEffect(() => {
    let active = true;
    loadHealthSettings(ownerId)
      .then((settings) => {
        if (active) publish(ownerId, settings);
      })
      // Unreadable storage is shown as off; a later change reports its own failure.
      .catch(() => {
        if (active) publish(ownerId, HEALTH_OFF);
      });
    return () => {
      active = false;
    };
  }, [ownerId]);
  return value;
}
