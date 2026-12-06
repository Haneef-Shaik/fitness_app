import type { PerformedSet } from './models.ts';

/** A second identical tap on Log set inside this window is the same tap (PRD 7.2: prevent double tap locally). */
export const DOUBLE_TAP_WINDOW_MS = 1000;
/** Raised by apply_operation_v1 when an operation id comes back with different input; the client sends it to conflict review. */
export const OPERATION_REUSED_MESSAGE = 'Operation ID reused';

const RETRY_START_SECONDS = 2;
const RETRY_CAP_SECONDS = 300;
const MAX_REST_SECONDS = 86_400;

export type OutboxFailure = 'conflict' | 'rejected' | 'retry' | 'auth';
export interface FailureEvidence {
  code?: string | undefined;
  message?: string | undefined;
  status?: number | undefined;
}
export interface SupersetInstance {
  id: string;
  supersetId: string | null;
  planned: number;
  restSeconds: number;
  skipped: boolean;
}
export interface SetInput {
  instanceId: string;
  reps: number | null;
  loadKg: number | null;
  durationSeconds: number | null;
  distanceMetres: number | null;
  rpe: number | null;
  rir: number | null;
  type: PerformedSet['type'];
  notes: string;
}

/** The rest deadline a commit sets. A deadline, never a countdown, so a restart or background recovers the time left (PRD 7.3). */
export function restAfterCommit(nowMs: number, restSeconds: number): string | null {
  if (!Number.isFinite(nowMs)) throw new Error('Invalid time');
  if (!Number.isInteger(restSeconds) || restSeconds < 0 || restSeconds > MAX_REST_SECONDS) {
    throw new Error('Invalid rest');
  }
  return restSeconds === 0 ? null : new Date(nowMs + restSeconds * 1000).toISOString();
}

/** +15/-15 or skip (`null`). A rest that already ended starts from now; the result never ends before now. */
export function adjustRest(
  deadline: string | null,
  nowMs: number,
  seconds: number | null,
): string | null {
  if (seconds === null) return null;
  if (!Number.isFinite(nowMs) || !Number.isFinite(seconds)) throw new Error('Invalid rest');
  const current = deadline === null ? Number.NaN : new Date(deadline).getTime();
  const start = Number.isFinite(current) ? Math.max(nowMs, current) : nowMs;
  const next = start + seconds * 1000;
  return next <= nowMs ? null : new Date(next).toISOString();
}

/** Whole seconds left, rounded up, from the stored deadline alone. */
export function restRemaining(deadline: string | null, nowMs: number): number {
  if (deadline === null) return 0;
  const end = new Date(deadline).getTime();
  return Number.isFinite(end) ? Math.max(0, Math.ceil((end - nowMs) / 1000)) : 0;
}

function supersetGroup(instances: readonly SupersetInstance[], logged: SupersetInstance) {
  if (logged.supersetId === null) return [];
  const members = instances.filter((i) => i.supersetId === logged.supersetId && !i.skipped);
  // A "superset" of one exercise is an ordinary exercise.
  return members.length >= 2 ? members : [];
}
function find(instances: readonly SupersetInstance[], id: string) {
  const index = instances.findIndex((i) => i.id === id);
  const instance = instances[index];
  if (!instance) throw new Error('Unknown exercise instance');
  return { index, instance };
}

/**
 * The exercise to suggest after a set (PRD 7.3: A1, B1, A2, B2). Of the group's exercises that still have planned sets, the one
 * with the fewest sets, ties going to the next after the one just logged. It only suggests; the member may log any exercise.
 * `null` outside a superset or when every member has done its planned sets.
 */
export function nextInstanceAfterSet(
  instances: readonly SupersetInstance[],
  liveSetCounts: ReadonlyMap<string, number>,
  loggedId: string,
): string | null {
  const { index, instance } = find(instances, loggedId);
  const group = new Set(supersetGroup(instances, instance).map((i) => i.id));
  if (group.size === 0) return null;
  const rotated = [...instances.slice(index + 1), ...instances.slice(0, index + 1)].filter((i) =>
    group.has(i.id),
  );
  let best: SupersetInstance | null = null;
  for (const candidate of rotated) {
    const count = liveSetCounts.get(candidate.id) ?? 0;
    if (count >= candidate.planned) continue;
    if (best === null || count < (liveSetCounts.get(best.id) ?? 0)) best = candidate;
  }
  return best?.id ?? null;
}

/** Rest after a commit: none between the exercises of a round, the logged exercise's own rest once nobody in the group is behind. */
export function restSecondsForCommit(
  instances: readonly SupersetInstance[],
  liveSetCounts: ReadonlyMap<string, number>,
  loggedId: string,
): number {
  const { instance } = find(instances, loggedId);
  const logged = liveSetCounts.get(instance.id) ?? 0;
  const behind = supersetGroup(instances, instance).some((member) => {
    const count = liveSetCounts.get(member.id) ?? 0;
    return member.id !== instance.id && count < logged && count < member.planned;
  });
  return behind ? 0 : instance.restSeconds;
}

const FIELDS = [
  'instanceId',
  'reps',
  'loadKg',
  'durationSeconds',
  'distanceMetres',
  'rpe',
  'rir',
  'type',
  'notes',
] as const satisfies readonly (keyof SetInput)[];
/** True when `next` repeats the set committed a moment ago, field for field: the second half of a double tap. */
export function isDoubleTap(
  previous: { input: SetInput; committedAtMs: number } | null,
  next: SetInput,
  nowMs: number,
): boolean {
  if (previous === null) return false;
  const gap = nowMs - previous.committedAtMs;
  if (gap < 0 || gap >= DOUBLE_TAP_WINDOW_MS) return false;
  return FIELDS.every((field) => previous.input[field] === next[field]);
}

/**
 * What the outbox does with a failed send (PRD 20.2, 20.3):
 * - `auth` pauses sync and keeps the queue;
 * - `conflict` goes to conflict review (stale base, a changed replay, a second active workout);
 * - `rejected` needs attention and is never retried;
 * - `retry` backs off and sends again.
 */
export function classifyOperationFailure(failure: FailureEvidence): OutboxFailure {
  const { code, message = '', status } = failure;
  if (code === 'ACCOUNT_CHANGED') return 'auth';
  if (status === 401 || code === 'PGRST301' || code === 'PGRST302' || code === 'PGRST303')
    return 'auth';
  if (message.includes(OPERATION_REUSED_MESSAGE)) return 'conflict';
  if (/dependency pending/i.test(message)) return 'retry';
  if (code === '40001' || code === '23505') return 'conflict';
  if (code === '42501' || code === 'P0001' || code?.startsWith('22') || code?.startsWith('23'))
    return 'rejected';
  if (status !== undefined && status >= 400 && status < 500 && status !== 408 && status !== 429)
    return 'rejected';
  return 'retry';
}

/** Exponential backoff with jitter: 2 s doubling to a 5 minute cap, then 50 to 100 percent of that (random in [0, 1)). */
export function retryDelaySeconds(attempts: number, random: number): number {
  if (!Number.isInteger(attempts) || attempts < 0) throw new Error('Invalid attempts');
  if (!(random >= 0 && random < 1)) throw new Error('Invalid random value');
  const ceiling = Math.min(RETRY_CAP_SECONDS, RETRY_START_SECONDS * 2 ** Math.min(attempts, 20));
  return ceiling * (0.5 + 0.5 * random);
}
