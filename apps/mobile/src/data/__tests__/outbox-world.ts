import {
  OPERATION_REUSED_MESSAGE,
  type Operation,
  type PerformedSet,
  type WorkoutSession,
} from '@fitlog/domain';
import { createMemberStore, type MemberTransport } from '../member-store';
import { emptyMemberData, type LocalCache, type MemberData, type Profile } from '../types';

/** Shared fixtures for the outbox fault tests (MB-3): a disk that survives a "kill", and a server that remembers outcomes. */
export const profile: Profile = {
  id: '00000000-0000-4000-8000-000000000001',
  displayName: 'Fixture',
  timezone: 'Asia/Kolkata',
  locale: 'en',
  weightUnit: 'kg',
  lengthUnit: 'cm',
  weeklyGoal: 3,
};

export interface Disk {
  saved: { data: MemberData; operations: Operation[]; drafts: Record<string, unknown> } | null;
  writes: number;
  /** Unsent operations a refusal set aside (D17): the file keeps them, no read shows them. */
  parked?: Operation[];
}
/** A cache whose contents outlive the store that wrote them, like a file: a new store over the same Disk is a relaunch. */
export function diskCache(disk: Disk): LocalCache {
  return {
    read: jest.fn(async () => (disk.saved ? structuredClone(disk.saved) : null)),
    write: jest.fn(async (data, operations, drafts) => {
      disk.saved = structuredClone({ data, operations, drafts });
      disk.writes += 1;
    }),
    close: jest.fn(async () => {}),
    clear: jest.fn(async () => {
      disk.saved = null;
      disk.parked = [];
    }),
    park: jest.fn(async () => {
      const unsent = disk.saved?.operations ?? [];
      disk.parked = [
        ...(disk.parked ?? []).filter((p) => !unsent.some((o) => o.id === p.id)),
        ...unsent,
      ];
      disk.saved = null;
      return unsent.length;
    }),
    restoreParked: jest.fn(async () => {
      const parked = disk.parked ?? [];
      if (parked.length === 0) return 0;
      const base = disk.saved ?? { data: emptyMemberData(), operations: [], drafts: {} };
      const known = new Set(base.operations.map((o) => o.id));
      disk.saved = {
        ...base,
        operations: [
          ...base.operations,
          ...structuredClone(parked.filter((o) => !known.has(o.id))),
        ],
      };
      disk.parked = [];
      return parked.length;
    }),
  };
}

export interface FakeServer {
  /** Operation id to the outcome returned the first time, and to a hash of what was sent. */
  outcomes: Map<string, { hash: string; result: unknown }>;
  setRows: Map<string, unknown>;
  sessions: Map<string, WorkoutSession>;
  applied: string[];
  failNext: { code?: string; message?: string; status?: number; afterApplying?: boolean }[];
  sent: Operation[];
  /** Another device moves the session on. */
  bump(sessionId: string): void;
  /** Another device logs a set: it lands on the server's workout and moves its revision by one. */
  addSet(sessionId: string, set: PerformedSet): void;
}
const hashOf = (op: Operation) =>
  JSON.stringify({ e: op.entityId, k: op.kind, b: op.baseRevision, p: op.payload });
const refuse = (message: string, code?: string, status?: number) =>
  Object.assign(new Error(message), { code, status });
/**
 * The parts of apply_operation_v1 the outbox depends on (MB-1/MB-2 migrations): the stored outcome comes back for the same
 * operation id and input, other input under that id is refused, and every session command needs the session's current
 * revision. scripts/backend/verify-logging.mjs proves the same behaviour on the real database.
 */
export function fakeServer(): FakeServer & MemberTransport {
  const server: FakeServer = {
    outcomes: new Map(),
    setRows: new Map(),
    sessions: new Map(),
    applied: [],
    failNext: [],
    sent: [],
    bump(sessionId) {
      const s = server.sessions.get(sessionId);
      if (s) server.sessions.set(sessionId, { ...s, revision: s.revision + 1 });
    },
    addSet(sessionId, set) {
      const s = server.sessions.get(sessionId);
      if (!s) return;
      server.setRows.set(set.id, set);
      server.sessions.set(sessionId, { ...s, revision: s.revision + 1, sets: [...s.sets, set] });
    },
  };
  function apply(operation: Operation) {
    const payload = operation.payload as Record<string, any>;
    if (operation.kind === 'session.create') {
      // The database's one_active_workout rule (PRD 7.1).
      if ([...server.sessions.values()].some((s) => s.status === 'in_progress' && !s.deletedAt))
        throw refuse('Another workout is active', '40001');
      server.sessions.set(operation.entityId, {
        ...payload.session,
        revision: 1,
        syncState: 'synced',
      });
      return { id: operation.entityId, revision: 1 };
    }
    const current = server.sessions.get(operation.entityId);
    if (!current) throw refuse('Workout not found', '42501');
    const isCommit = operation.kind === 'set.commit';
    // PRD 20.3: a new set (a new id) merges whatever revision the workout has reached; everything else needs the current one.
    // The same rules as private.apply_set_commit and the older command layers (scripts/backend/verify-set-merge.mjs).
    if (
      isCommit
        ? operation.baseRevision > current.revision
        : current.revision !== operation.baseRevision
    )
      throw refuse('Workout changed; review conflict', '40001');
    let next: WorkoutSession = { ...current, revision: current.revision + 1 };
    if (isCommit) {
      if (current.status !== 'in_progress') throw refuse('Workout is no longer active', '40001');
      if (server.setRows.has(payload.set.id))
        throw refuse('duplicate key value violates unique constraint', '23505');
      server.setRows.set(payload.set.id, payload.set);
      next = { ...next, sets: [...current.sets, payload.set] };
    } else if (operation.kind === 'set.edit' || operation.kind === 'set.delete') {
      const setId = operation.kind === 'set.edit' ? payload.set.id : payload.setId;
      const held = current.sets.find((x) => x.id === setId && !x.deletedAt);
      if (!held || held.revision !== payload.setRevision) throw refuse('Set changed', '40001');
      const changed =
        operation.kind === 'set.edit'
          ? { ...payload.set, revision: held.revision + 1 }
          : { ...held, deletedAt: '2026-12-05T10:00:00.000Z', revision: held.revision + 1 };
      server.setRows.set(setId, changed);
      next = { ...next, sets: current.sets.map((x) => (x.id === setId ? changed : x)) };
    } else if (operation.kind === 'session.update') {
      next = { ...next, instances: payload.session.instances, pauses: payload.session.pauses };
    } else if (operation.kind === 'session.finish') {
      if (current.status !== 'in_progress') throw refuse('Workout is no longer active', '40001');
      next = { ...next, status: payload.status, endedAt: payload.endedAt, notes: payload.notes };
    }
    server.sessions.set(operation.entityId, next);
    return { id: operation.entityId, revision: next.revision };
  }
  return Object.assign(server, {
    load: jest.fn(async () => ({
      ...emptyMemberData(),
      sessions: structuredClone([...server.sessions.values()]),
    })),
    send: jest.fn(async (operation: Operation) => {
      server.sent.push(operation);
      const planned = server.failNext.shift();
      if (planned && !planned.afterApplying)
        throw refuse(planned.message ?? 'Network request failed', planned.code, planned.status);
      const old = server.outcomes.get(operation.id);
      let result: unknown;
      if (old) {
        if (old.hash !== hashOf(operation)) throw refuse(OPERATION_REUSED_MESSAGE, '22023');
        result = old.result;
      } else {
        result = apply(operation);
        server.outcomes.set(operation.id, { hash: hashOf(operation), result });
        server.applied.push(operation.id);
      }
      if (planned?.afterApplying)
        throw refuse(planned.message ?? 'Network request failed', planned.code, planned.status);
      return result;
    }),
  }) as FakeServer & MemberTransport;
}

export function counter() {
  let n = 100;
  return () => `00000000-0000-4000-8000-${String(n++).padStart(12, '0')}`;
}
export const exercise = {
  id: '00000000-0000-4000-8000-0000000000e1',
  version: 1,
  name: 'Bench',
  type: 'resistance' as const,
  loadBasis: 'total' as const,
  multiplier: 1 as const,
  equipment: 'Barbell',
  primaryMuscles: ['Chest'],
  secondaryMuscles: [],
  instructions: '',
  aliases: [],
  ownerId: null,
  archived: false,
};
export const setInput = (instanceId: string, patch: Record<string, unknown> = {}) => ({
  instanceId,
  reps: 8,
  loadKg: 80,
  durationSeconds: null,
  distanceMetres: null,
  rpe: null,
  rir: null,
  type: 'working' as const,
  notes: '',
  ...patch,
});

/** One member, one disk, an adjustable clock; `open()` is a (re)launch. */
export function world(options: { start?: number } = {}) {
  const disk: Disk = { saved: null, writes: 0 };
  const clock = { now: options.start ?? Date.parse('2026-12-05T10:00:00Z') };
  const uuid = counter();
  const server = fakeServer();
  const open = (transport: MemberTransport = server, who: Profile = profile) =>
    createMemberStore(who, diskCache(disk), transport, uuid, {
      now: () => clock.now,
      random: () => 0,
    });
  /** A started workout with one exercise instance, ready for sets. */
  async function started(store: ReturnType<typeof open>) {
    const sessionId = await store.startWorkout('Chest day');
    const instanceId = uuid();
    await store.updateWorkout(sessionId, (s) => ({
      ...s,
      instances: [{ id: instanceId, exercise, prescription: null, skipped: false }],
    }));
    return { sessionId, instanceId };
  }
  return { disk, clock, uuid, server, open, started };
}
