import type { BodyEntry } from '@fitlog/domain';
import { planExport, planImport } from './plan';
import { loadHealthSettings, saveHealthSettings, type HealthSettings } from './settings-store';
import { markerFor, type HealthAccess, type HealthStore } from './types';

/**
 * AP-10: one weight sync. It reads the member's choice and what the system still allows before touching anything, so
 * removing a permission stops that direction at once. It never deletes or edits a FitLog entry.
 */
export interface SyncDeps {
  readonly store: HealthStore;
  readonly ownerId: string;
  readonly timezone: string;
  readonly now: () => number;
  readonly newId: () => string;
  readonly online: boolean;
  /** The member's body entries as they are now, deleted ones included. */
  readonly entries: () => readonly BodyEntry[];
  /** Wraps the imports so the app refreshes once after them (the member store's online write). */
  readonly commit: (work: () => Promise<void>) => Promise<void>;
  /** body.save from base 0; the server keeps one entry per source and external id. */
  readonly importEntry: (entry: BodyEntry) => Promise<void>;
}

/** Which chosen directions the system no longer allows. */
export type Revoked = HealthAccess;

export type SyncOutcome =
  | { readonly state: 'off' | 'unavailable' | 'update_needed' | 'error' }
  | { readonly state: 'paused'; readonly revoked: Revoked }
  | {
      readonly state: 'done';
      readonly imported: number;
      readonly written: number;
      readonly removed: number;
      /** Weights the server refused or that did not reach it. */
      readonly failed: number;
      /** Reading waits for a connection; writing does not need one. */
      readonly offline: boolean;
      readonly revoked: Revoked;
    };

async function bringIn(deps: SyncDeps, since: string) {
  const drafts = planImport(await deps.store.read(since), deps.entries(), {
    source: deps.store.source,
    ownerId: deps.ownerId,
    timezone: deps.timezone,
    now: deps.now(),
    newId: deps.newId,
  });
  let imported = 0;
  let failed = 0;
  if (drafts.length > 0) {
    await deps.commit(async () => {
      for (const draft of drafts) {
        try {
          await deps.importEntry(draft);
          imported += 1;
        } catch {
          // One refused weight does not hold the others back; it is counted and tried again next time.
          failed += 1;
        }
      }
    });
  }
  return { imported, failed };
}

async function writeOut(deps: SyncDeps, settings: HealthSettings, since: string) {
  const { writes, removes } = planExport(deps.entries(), settings.exported, since);
  if (writes.length > 0) {
    await deps.store.write(writes.map(({ entryId: _entryId, ...record }) => record));
    await saveHealthSettings(deps.ownerId, (current) => ({
      ...current,
      exported: {
        ...current.exported,
        ...Object.fromEntries(writes.map((w) => [w.entryId, w.version])),
      },
    }));
  }
  if (removes.length > 0) {
    await deps.store.remove(removes.map(markerFor));
    await saveHealthSettings(deps.ownerId, (current) => ({
      ...current,
      exported: Object.fromEntries(
        Object.entries(current.exported).filter(([entryId]) => !removes.includes(entryId)),
      ),
    }));
  }
  return { written: writes.length, removed: removes.length };
}

async function run(deps: SyncDeps): Promise<SyncOutcome> {
  const settings = await loadHealthSettings(deps.ownerId);
  const { since } = settings;
  if ((!settings.read && !settings.write) || since === null) return { state: 'off' };
  const availability = await deps.store.availability();
  if (availability !== 'available') return { state: availability };

  const granted = await deps.store.granted();
  const revoked: Revoked = {
    read: settings.read && !granted.read,
    write: settings.write && !granted.write,
  };
  const read = settings.read && granted.read;
  const write = settings.write && granted.write;
  if (!read && !write) return { state: 'paused', revoked };

  const brought =
    read && deps.online ? await bringIn(deps, since) : { imported: 0, failed: 0 };
  const sent = write ? await writeOut(deps, settings, since) : { written: 0, removed: 0 };
  await saveHealthSettings(deps.ownerId, (current) => ({
    ...current,
    lastSyncAt: new Date(deps.now()).toISOString(),
  }));
  return { state: 'done', ...brought, ...sent, offline: read && !deps.online, revoked };
}

let queue: Promise<unknown> = Promise.resolve();

/** Syncs one at a time, in the order asked: a second request sees what the first one wrote. Never rejects. */
export function syncWeight(deps: SyncDeps): Promise<SyncOutcome> {
  const next = queue.then(() => run(deps)).catch((): SyncOutcome => ({ state: 'error' }));
  queue = next;
  return next;
}
