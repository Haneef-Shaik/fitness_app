import { z } from 'zod';
import * as Crypto from 'expo-crypto';
import { assertRosterFresh, isRoleGone, purgeRoster } from '@/features/gym/roster/roster-store';
import { gymCommand } from './gym-api';
import type { MemberStore } from './member-store';
import { GYM_OUTBOX_KEY } from './queued-work';

/** The two 409 reasons the server names. Any other 409 carries no hint. */
export const CONFLICT_HINTS = ['duplicate_reference', 'stale_revision'] as const;
export type ConflictHint = (typeof CONFLICT_HINTS)[number];

/**
 * Why the server refused a queued visit mark for good (G19.api hints). Kept as a word the app has copy for, never the server's
 * message. `role_revoked` also means the cached roster this phone holds is no longer worth anything.
 */
export const VISIT_REFUSAL_REASONS = [
  'role_revoked',
  'link_revoked',
  'roster_stale',
  'future_time',
  'invalid_input',
] as const;
export type VisitRefusalReason = (typeof VISIT_REFUSAL_REASONS)[number];

const schema = z.array(
  z.object({
    id: z.uuid(),
    gymId: z.uuid(),
    /**
     * The account that queued the command (decision D16), sent with it so the server can refuse it under any other session.
     * Absent on an operation an earlier build stored: the store that holds it belongs to the account that queued it.
     */
    ownerId: z.uuid().optional(),
    kind: z.enum(['payment.record', 'visit.record']),
    payload: z.record(z.string(), z.unknown()),
    createdAt: z.iso.datetime(),
    status: z.enum(['pending', 'confirmed', 'conflict', 'rejected']),
    result: z.unknown().nullable(),
    error: z.string().nullable(),
    /** Why the server answered 409, from its stable `hint` (never from the message text). */
    hint: z.enum(CONFLICT_HINTS).optional(),
    /** Why a queued visit mark was refused for good; set only on a `rejected` operation. */
    reason: z.enum(VISIT_REFUSAL_REASONS).optional(),
  }),
);
export type GymOperation = z.infer<typeof schema>[number];
const key = GYM_OUTBOX_KEY;

export function gymOperations(store: MemberStore): GymOperation[] {
  const value = store.getSnapshot().drafts[key];
  return value ? schema.parse(value) : [];
}

/**
 * What lets a staff command be created. `server`: the screen has just read the gym from the server, which
 * is the proof of the role. `roster`: the screen is working from the downloaded roster (offline), which is
 * allowed only while the roster is at most 24 hours old (PRD 20.1.1). A cached role is never authority at
 * the server: the sync below sends the command and the server checks the current role.
 */
export type GymAuthority =
  | { readonly source: 'server' }
  | { readonly source: 'roster'; readonly userId: string; readonly now?: () => number };

export async function queueGymCommand(
  store: MemberStore,
  gymId: string,
  kind: GymOperation['kind'],
  payload: Record<string, unknown>,
  id = Crypto.randomUUID(),
  authority: GymAuthority = { source: 'server' },
) {
  if (authority.source === 'roster') {
    assertRosterFresh(store, { userId: authority.userId, gymId }, (authority.now ?? Date.now)());
  }
  const operation: GymOperation = {
    id,
    gymId,
    ownerId: store.profile.id,
    kind,
    payload,
    createdAt: new Date().toISOString(),
    status: 'pending',
    result: null,
    error: null,
  };
  await store.mutateDraft(key, (raw) => {
    const all = raw ? schema.parse(raw) : [];
    return all.some((o) => o.id === id) ? all : [...all, operation];
  });
  void syncGymOutbox(store).catch(() => {});
  return id;
}

/** Answers that mean the same request will never succeed as it stands, and what the operation becomes. */
const CONFLICT_CODES = new Set(['PT409', '40001', '23505']);
const REJECT_CODES = new Set(['PT403', 'PT404', 'PT412', 'PT422', 'PT423', '42501']);

/**
 * The server's answer when the request was made under an account other than the one that queued the command: nothing was
 * applied or stored. Read from the code and the stable hint, never from the words. It is not the operation's fault, so it is
 * never recorded against it.
 */
function isOwnerMismatch(error: unknown): boolean {
  const { code, hint } = (error ?? {}) as { code?: unknown; hint?: unknown };
  return code === 'PT412' && hint === 'owner_mismatch';
}

function outcomeOf(error: unknown): 'conflict' | 'rejected' | null {
  const code = (error as { code?: unknown } | null)?.code;
  if (typeof code !== 'string') return null;
  if (CONFLICT_CODES.has(code)) return 'conflict';
  if (REJECT_CODES.has(code) || code.startsWith('22') || code.startsWith('23')) return 'rejected';
  return null;
}

/** The server's hint, only if it is one the app knows; anything else is dropped, not stored. */
function hintOf(error: unknown): ConflictHint | undefined {
  const hint = (error as { hint?: unknown } | null)?.hint;
  return CONFLICT_HINTS.find((known) => known === hint);
}

/** The reason a refusal carries, only if it is one the app has copy for; anything else is dropped, not stored. */
function reasonOf(error: unknown): VisitRefusalReason | undefined {
  const hint = (error as { hint?: unknown } | null)?.hint;
  return VISIT_REFUSAL_REASONS.find((known) => known === hint);
}

const inFlight = new WeakMap<MemberStore, Promise<void>>();
export function syncGymOutbox(store: MemberStore): Promise<void> {
  const running = inFlight.get(store);
  if (running) return running;
  const work = (async () => {
    for (const operation of gymOperations(store).filter((o) => o.status === 'pending')) {
      let patch: Partial<GymOperation>;
      // The account that queued it. An operation an earlier build stored has none: this store is that account's own file.
      const owner = operation.ownerId ?? store.profile.id;
      // An operation that names another account than the one whose file holds it can never be sent by this account: it is a
      // refusal for a person to see, decided here, before anything leaves the phone (the server would refuse it as well).
      if (owner !== store.profile.id) {
        await store.mutateDraft(key, (raw) =>
          schema
            .parse(raw)
            .map((o) =>
              o.id === operation.id
                ? { ...o, status: 'rejected' as const, error: 'Queued by another account' }
                : o,
            ),
        );
        continue;
      }
      // Queued work is sent only while the member who queued it is signed in (AC29). If that cannot be confirmed, for any
      // reason, nothing is sent, nothing is recorded against the operation (it was never sent) and the pass stops, which
      // also keeps the queue in order; the next pass asks again. Asking is outside the send's try on purpose: an error
      // from the check that happens to carry a final-looking code must not be read as the server refusing the payment.
      try {
        await store.assertSignedIn();
      } catch {
        return;
      }
      try {
        const result = await gymCommand(
          operation.gymId,
          operation.kind,
          operation.payload,
          operation.id,
          owner,
        );
        // The server holds it now: the payment reference and the staff note have no reason to stay on the phone (PRD 20.1.1).
        const { reference: _reference, note: _note, ...payload } = operation.payload;
        patch = { result, status: 'confirmed', error: null, payload };
      } catch (e) {
        // The request was made under another account (the session changed after the check). Nothing was applied. Leave the
        // operation queued, and stop the pass to keep the order: it goes out when its own account is signed in.
        if (isOwnerMismatch(e)) return;
        // No answer, or an answer that is not final: leave it queued, in order, for the next try.
        const status = outcomeOf(e);
        if (!status) continue;
        // A final refusal is the operation's fault only if the account that queued it is still signed in: if the session
        // changed while the request was in flight, the answer was for another account and is not recorded.
        try {
          await store.assertSignedIn();
        } catch {
          return;
        }
        const hint = status === 'conflict' ? hintOf(e) : undefined;
        const reason =
          status === 'rejected' && operation.kind === 'visit.record' ? reasonOf(e) : undefined;
        // The role is gone: what this phone holds of that gym's register is no longer its to keep (PRD 20.1.1).
        // A payment is refused with no reason (only visit marks are told one), so the codes a register read takes as a lost role
        // purge it here too. A needless purge costs one download; a missed one leaves other people's records.
        const gone =
          operation.kind === 'payment.record' && isRoleGone((e as { code?: unknown }).code);
        if (reason === 'role_revoked' || gone) await purgeRoster(store, operation.gymId);
        patch = {
          status,
          error: (e as { message?: string }).message ?? 'Could not save',
          ...(hint ? { hint } : {}),
          ...(reason ? { reason } : {}),
        };
      }
      await store.mutateDraft(key, (raw) =>
        schema.parse(raw).map((o) => (o.id === operation.id ? { ...o, ...patch } : o)),
      );
    }
  })().finally(() => {
    inFlight.delete(store);
  });
  inFlight.set(store, work);
  return work;
}

/**
 * Sends a conflicted or rejected operation again after a person has reviewed it, with the member's current
 * revision. It keeps the operation ID and the payment ID, so the server can still replay it: one payment, one receipt.
 */
export async function resubmitOperation(
  store: MemberStore,
  id: string,
  patch: {
    /** The role the person holds now (the shell's live role): front desk never sends the duplicate-review key. */
    readonly role: 'owner' | 'manager' | 'front_desk';
    readonly expectedRevision: number;
    readonly reviewDuplicateReference?: boolean;
  },
): Promise<void> {
  if (patch.role === 'front_desk' && patch.reviewDuplicateReference === true) {
    throw new Error('Front desk cannot review a duplicate payment reference');
  }
  await store.mutateDraft(key, (raw) => {
    const all = raw ? schema.parse(raw) : [];
    const target = all.find((o) => o.id === id);
    if (!target || (target.status !== 'conflict' && target.status !== 'rejected')) {
      throw new Error('Only an operation that needs attention can be sent again');
    }
    return all.map((o) => {
      if (o.id !== id) return o;
      // The server refuses the key in any spelling from front desk, so a payload queued by an owner or manager who has
      // since become front desk loses it here.
      const { reviewDuplicateReference: queued, ...rest } = o.payload;
      const carried =
        patch.role === 'front_desk' || queued === undefined
          ? {}
          : { reviewDuplicateReference: queued };
      return {
        ...o,
        payload: {
          ...rest,
          ...carried,
          expectedRevision: patch.expectedRevision,
          // Only a person who reviewed the duplicate sets this, and only as a real boolean.
          ...(patch.reviewDuplicateReference === true ? { reviewDuplicateReference: true } : {}),
        },
        status: 'pending' as const,
        error: null,
        hint: undefined,
      };
    });
  });
  void syncGymOutbox(store).catch(() => {});
}

/**
 * A refused visit mark that may be sent again: its refusal named no reason. That is what a send gets after the account is banned
 * and before the app learns of it (for a mark, PT404 with no hint), so a mark kept through a ban would otherwise never reach the gym. Only the
 * account that queued it may, and a payment has its own review (`resubmitOperation`).
 */
export function canResendVisit(operation: GymOperation, accountId: string): boolean {
  return (
    operation.kind === 'visit.record' &&
    operation.status === 'rejected' &&
    operation.reason === undefined &&
    (operation.ownerId ?? accountId) === accountId
  );
}

/**
 * Sends the same command again, unchanged, so the server can tell it from a new one. It judges role, link, roster age and an
 * owner's reconciliation afresh, so asking decides nothing on the phone.
 */
export async function resendVisit(store: MemberStore, id: string): Promise<void> {
  await store.mutateDraft(key, (raw) => {
    const all = raw ? schema.parse(raw) : [];
    const target = all.find((o) => o.id === id);
    if (!target || !canResendVisit(target, store.profile.id)) {
      throw new Error('Only a refused visit mark of this account can be sent again');
    }
    return all.map((o) => (o.id === id ? { ...o, status: 'pending' as const, error: null } : o));
  });
  void syncGymOutbox(store).catch(() => {});
}

/**
 * Removes an operation that needs attention after a person has reviewed it: the payload, with its reference and note,
 * leaves the phone. The server keeps its own record of anything it accepted. A pending or confirmed operation is refused.
 */
export async function discardOperation(store: MemberStore, id: string): Promise<void> {
  await store.mutateDraft(key, (raw) => {
    const all = raw ? schema.parse(raw) : [];
    const target = all.find((o) => o.id === id);
    if (!target || (target.status !== 'conflict' && target.status !== 'rejected')) {
      throw new Error('Only an operation that needs attention can be discarded');
    }
    return all.filter((o) => o.id !== id);
  });
}
