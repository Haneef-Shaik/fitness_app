import type { BodyEntry } from '@fitlog/domain';
import { planExport, planImport } from './plan';
import { loadHealthSettings, saveHealthSettings, type HealthSettings } from './settings-store';
import { markerFor, type HealthAccess, type HealthStore } from './types';

/**
 * AP-10: one weight sync. It reads the member's choice and what the system still allows before touching anything, so
 * removing a permission stops that direction at once, and it asks again before each step, so Stop or a sign-out ends a
 * run already under way. It never deletes or edits a FitLog entry.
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
  /**
   * Who holds the phone's session now: null when nobody is signed in. It must not wait for the server; it may reject when an
   * expired session cannot be renewed without a network.
   */
  readonly signedInId: () => Promise<string | null>;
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

/** How long a run waits to hear who is signed in before it goes on as it began. */
const SESSION_WAIT_MS = 2000;

/**
 * Whether the phone now definitely holds another account's session, or none. A session that cannot be checked (expired, with
 * no network) is still this member's: signing out or switching accounts needs no network and is seen at once.
 */
async function accountLeft(deps: SyncDeps): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const unsure = new Promise<string>((resolve) => {
    timer = setTimeout(() => resolve(deps.ownerId), SESSION_WAIT_MS);
  });
  try {
    return (await Promise.race([deps.signedInId(), unsure])) !== deps.ownerId;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/** Whether this run may still act in `direction`: its member is here and has not turned it off since it began. */
async function stillOn(deps: SyncDeps, direction: 'read' | 'write'): Promise<boolean> {
  if (await accountLeft(deps)) return false;
  return (await loadHealthSettings(deps.ownerId))[direction];
}

async function bringIn(deps: SyncDeps, settings: HealthSettings, since: string) {
  const records = await deps.store.read(since);
  const { drafts, copies } = planImport(records, deps.entries(), {
    source: deps.store.source,
    ownerId: deps.ownerId,
    timezone: deps.timezone,
    now: deps.now(),
    newId: deps.newId,
    skipped: settings.skipped ?? [],
  });
  await rememberCopies(
    deps.ownerId,
    records.map((r) => r.externalId),
    copies,
  );
  let imported = 0;
  let failed = 0;
  if (drafts.length > 0) {
    await deps.commit(async () => {
      for (const draft of drafts) {
        if (!(await stillOn(deps, 'read'))) break;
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

/** Keeps the skipped copies the health store still holds, and adds the new ones. */
async function rememberCopies(ownerId: string, held: readonly string[], copies: readonly string[]) {
  const present = new Set(held);
  await saveHealthSettings(ownerId, (current) => ({
    ...current,
    skipped: [...(current.skipped ?? []).filter((id) => present.has(id)), ...copies],
  }));
}

async function writeOut(deps: SyncDeps, settings: HealthSettings, since: string) {
  const { writes, removes } = planExport(deps.entries(), settings.exported, since);
  let written = 0;
  let removed = 0;
  if (writes.length > 0 && (await stillOn(deps, 'write'))) {
    await deps.store.write(writes.map(({ entryId: _entryId, ...record }) => record));
    written = writes.length;
    await saveHealthSettings(deps.ownerId, (current) => ({
      ...current,
      exported: {
        ...current.exported,
        ...Object.fromEntries(writes.map((w) => [w.entryId, w.version])),
      },
    }));
  }
  if (removes.length > 0 && (await stillOn(deps, 'write'))) {
    await deps.store.remove(removes.map(markerFor));
    removed = removes.length;
    await saveHealthSettings(deps.ownerId, (current) => ({
      ...current,
      exported: Object.fromEntries(
        Object.entries(current.exported).filter(([entryId]) => !removes.includes(entryId)),
      ),
    }));
  }
  return { written, removed };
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
    read && deps.online ? await bringIn(deps, settings, since) : { imported: 0, failed: 0 };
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
