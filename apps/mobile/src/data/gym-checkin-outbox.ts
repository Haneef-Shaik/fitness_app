import { z } from 'zod';
import * as Crypto from 'expo-crypto';
import {
  checkinCommandSchema,
  checkinResultSchema,
  locationBandSchema,
  parsePosterPayload,
  type LocationBand,
} from '@fitlog/domain';
import { gymCheckin } from './gym-visits-api';
import { clearCachedCard } from './gym-card-cache';
import { forgetLinkedGym } from './gym-linked-cache';
import type { MemberStore } from './member-store';
import { CHECKIN_OUTBOX_KEY } from './queued-work';

// G19.app: a member's own check-in. It is a durable local record first (PRD 15.1: scan, durable local record, success or sync
// status) and is sent afterwards, in order, until the server answers. The original time is the time of the scan and never changes;
// the clock sent with it is the clock at the moment of sending, because the server compares that clock with its own to find a
// phone that is off by more than ten minutes. No coordinate exists here: a band chosen on the device is the only location word,
// and the stored entry refuses any key it does not name.

/** The refusals the server names for a check-in (G19.api hints). Anything else a final answer carries is `other`. */
export const CHECKIN_HINTS = [
  'poster_invalid',
  'poster_revoked',
  'link_revoked',
  'too_many_checkins',
  'future_time',
  'invalid_input',
  'other',
] as const;
export type CheckinHint = (typeof CHECKIN_HINTS)[number];

const key = CHECKIN_OUTBOX_KEY;
const MAX_RETRIES = 3;
const entrySchema = z
  .object({
    /** The command id: what the server replays on. */
    id: z.uuid(),
    visitId: z.uuid(),
    gymId: z.uuid(),
    /** The account that queued it (AC29); it is only ever sent by that account. */
    ownerId: z.uuid(),
    poster: z.string().optional(),
    occurredAt: z.iso.datetime(),
    locationBand: locationBandSchema,
    createdAt: z.iso.datetime(),
    status: z.enum(['pending', 'synced', 'needs_attention']),
    result: checkinResultSchema.nullable(),
    hint: z.enum(CHECKIN_HINTS).optional(),
    /**
     * A command id to send under in place of `id`, minted when the server said the first one was already used with other contents. The
     * clock sent with a check-in changes on every attempt, so an attempt whose answer was lost differs from its retry; the visit id is
     * what the server de-duplicates a check-in on, so a retry under a new command id still records one visit.
     */
    retryId: z.uuid().optional(),
    retries: z.number().int().min(0).max(MAX_RETRIES).optional(),
  })
  .strict();
const listSchema = z.array(entrySchema);
export type CheckinEntry = z.infer<typeof entrySchema>;

export class CheckinPosterError extends Error {
  constructor(readonly reason: 'invalid' | 'wrong_gym') {
    super('This is not a poster of this gym');
  }
}

/** Every entry of this account, oldest first; a stored entry that names a key nobody decided on makes the read fail. */
export function checkinEntries(store: MemberStore, gymId?: string): CheckinEntry[] {
  const value = store.getSnapshot().drafts[key];
  const all = value ? listSchema.parse(value) : [];
  return gymId === undefined
    ? all
    : all.filter((e) => e.gymId.toLowerCase() === gymId.toLowerCase());
}

export interface QueueCheckinInput {
  readonly gymId: string;
  /** The text of the scanned QR. Left out for a check-in without a scan (unverified, PRD 15.1). */
  readonly poster?: string | undefined;
  /** The band the phone chose. The phone knows no point to measure from yet, so it is `unknown` unless a caller says otherwise. */
  readonly band?: LocationBand | undefined;
  readonly now?: () => number;
  readonly id?: string;
  readonly visitId?: string;
  /** Start sending at once (the default). A caller that sends on its own schedule turns it off. */
  readonly autoSync?: boolean;
}

/**
 * Writes the check-in to the phone and starts sending it. Resolves when the record is durable, never after the network. A poster
 * that is not the shape of one, or names another gym, is refused here before anything is stored; whether its signature is good is
 * only the server's to say.
 */
export async function queueCheckin(
  store: MemberStore,
  input: QueueCheckinInput,
): Promise<CheckinEntry> {
  if (input.poster !== undefined) {
    const parsed = parsePosterPayload(input.poster);
    if (!parsed) throw new CheckinPosterError('invalid');
    if (parsed.gymId.toLowerCase() !== input.gymId.toLowerCase())
      throw new CheckinPosterError('wrong_gym');
  }
  const band = locationBandSchema.parse(input.band ?? 'unknown');
  const at = new Date((input.now ?? Date.now)()).toISOString();
  const id = input.id ?? Crypto.randomUUID();
  const entry: CheckinEntry = entrySchema.parse({
    id,
    visitId: input.visitId ?? Crypto.randomUUID(),
    gymId: input.gymId.toLowerCase(),
    ownerId: store.profile.id,
    ...(input.poster === undefined ? {} : { poster: input.poster }),
    occurredAt: at,
    locationBand: band,
    createdAt: at,
    status: 'pending',
    result: null,
  });
  let kept = entry;
  await store.mutateDraft(key, (raw) => {
    const all = raw ? listSchema.parse(raw) : [];
    const same = all.find((e) => e.id === id);
    if (same) {
      kept = same;
      return all;
    }
    return [...all, entry];
  });
  if (input.autoSync !== false) void syncCheckins(store).catch(() => {});
  return kept;
}

const FINAL_CODES = new Set(['PT403', 'PT404', 'PT412', 'PT422', 'PT423', '42501']);
function isFinal(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  if (typeof code !== 'string') return false;
  return FINAL_CODES.has(code) || code.startsWith('22') || code.startsWith('23');
}
function hintOf(error: unknown): CheckinHint {
  const hint = (error as { hint?: unknown } | null)?.hint;
  return CHECKIN_HINTS.find((known) => known !== 'other' && known === hint) ?? 'other';
}
/** The answers that mean this account is no longer the gym's linked member. */
function isLinkGone(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  return code === 'PT404' || code === '42501' || hintOf(error) === 'link_revoked';
}
/** Takes the gym's kept link and card off the phone; a failed removal only leaves what the next live answer replaces. */
async function forgetGym(store: MemberStore, gymId: string): Promise<void> {
  await forgetLinkedGym(store, gymId).catch(() => undefined);
  await clearCachedCard(store, gymId).catch(() => undefined);
}
function isIdReused(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === '22023';
}
function isOwnerMismatch(error: unknown): boolean {
  const { code, hint } = (error ?? {}) as { code?: unknown; hint?: unknown };
  return code === 'PT412' && hint === 'owner_mismatch';
}

interface Running {
  promise: Promise<void>;
  /** Set when a check-in was queued while a pass was running: the pass looks again before it ends. */
  again: boolean;
}
const inFlight = new WeakMap<MemberStore, Running>();

/** Sends what is waiting, oldest first. A refused entry does not hold back the next one; a dropped line leaves it queued. */
export function syncCheckins(
  store: MemberStore,
  options: { readonly now?: () => number } = {},
): Promise<void> {
  const running = inFlight.get(store);
  if (running) {
    running.again = true;
    return running.promise;
  }
  const now = options.now ?? Date.now;
  const state: Running = { again: false, promise: Promise.resolve() };
  inFlight.set(store, state);
  state.promise = (async () => {
    do {
      state.again = false;
      if (!(await pass(store, now))) return;
      // Checked and left in one step: a caller that arrives after this line finds no pass running and starts its own.
      if (!state.again) inFlight.delete(store);
    } while (state.again);
  })().finally(() => {
    if (inFlight.get(store) === state) inFlight.delete(store);
  });
  return state.promise;
}

/** One pass over the waiting entries. False when the account could not be confirmed as signed in: nothing more is tried. */
async function pass(store: MemberStore, now: () => number): Promise<boolean> {
  let retried = false;
  for (const entry of checkinEntries(store).filter((e) => e.status === 'pending')) {
    if (entry.ownerId !== store.profile.id) {
      await settle(store, entry.id, { status: 'needs_attention', hint: 'other' });
      continue;
    }
    try {
      await store.assertSignedIn();
    } catch {
      return false;
    }
    let command: z.infer<typeof checkinCommandSchema>;
    try {
      command = checkinCommandSchema.parse({
        id: entry.retryId ?? entry.id,
        gymId: entry.gymId,
        kind: 'visit.checkin',
        payload: {
          visitId: entry.visitId,
          occurredAt: entry.occurredAt,
          clientNow: new Date(now()).toISOString(),
          ...(entry.poster === undefined ? {} : { poster: entry.poster }),
          locationBand: entry.locationBand,
        },
      });
    } catch {
      // What was stored can no longer be built into a command: it can never be sent, so it is not left waiting for ever.
      await settle(store, entry.id, { status: 'needs_attention', hint: 'invalid_input' });
      continue;
    }
    try {
      const result = checkinResultSchema.parse(await gymCheckin(command));
      await settle(store, entry.id, { status: 'synced', result });
    } catch (error) {
      if (isOwnerMismatch(error)) return false;
      if (isIdReused(error) && (entry.retries ?? 0) < MAX_RETRIES) {
        // The first answer was lost, so the server holds this check-in under the first attempt's clock: ask again under a new command id.
        await settle(store, entry.id, {
          retryId: Crypto.randomUUID(),
          retries: (entry.retries ?? 0) + 1,
        });
        retried = true;
        continue;
      }
      if (!isFinal(error)) continue;
      try {
        await store.assertSignedIn();
      } catch {
        return false;
      }
      await settle(store, entry.id, { status: 'needs_attention', hint: hintOf(error) });
      if (isLinkGone(error)) await forgetGym(store, entry.gymId);
    }
  }
  if (retried) return pass(store, now);
  return true;
}

async function settle(
  store: MemberStore,
  id: string,
  patch: Partial<Pick<CheckinEntry, 'status' | 'result' | 'hint' | 'retryId' | 'retries'>>,
) {
  await store.mutateDraft(key, (raw) =>
    listSchema.parse(raw).map((e) => (e.id === id ? { ...e, ...patch } : e)),
  );
}

/**
 * A refused check-in that may be sent again: its refusal named no reason, which is what a send gets after the account is banned
 * and before the app learns of it. Only the account that queued it may.
 */
export function canResendCheckin(entry: CheckinEntry, accountId: string): boolean {
  return (
    entry.status === 'needs_attention' &&
    (entry.hint ?? 'other') === 'other' &&
    entry.ownerId === accountId
  );
}

/**
 * Puts a refused check-in back in the queue with the same visit, time and command id; the server judges it afresh. The new
 * command ids a lost answer may need (`retries`) are counted from nothing again.
 */
export async function resendCheckin(store: MemberStore, id: string): Promise<void> {
  await store.mutateDraft(key, (raw) => {
    const all = raw ? listSchema.parse(raw) : [];
    const target = all.find((e) => e.id === id);
    if (!target || !canResendCheckin(target, store.profile.id))
      throw new Error('Only a refused check-in of this account can be sent again');
    return all.map((e) => {
      if (e.id !== id) return e;
      const { hint: _hint, retries: _retries, ...kept } = e;
      return { ...kept, status: 'pending' as const };
    });
  });
  void syncCheckins(store).catch(() => {});
}

/** Removes a refused check-in from the phone after the member has seen it. Anything still waiting or answered is kept. */
export async function dismissCheckin(store: MemberStore, id: string): Promise<void> {
  await store.mutateDraft(key, (raw) => {
    const all = raw ? listSchema.parse(raw) : [];
    const target = all.find((e) => e.id === id);
    if (target?.status !== 'needs_attention')
      throw new Error('Only a check-in that needs attention can be removed');
    return all.filter((e) => e.id !== id);
  });
}
