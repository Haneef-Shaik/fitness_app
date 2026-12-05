import type { PerformedSet } from './models.ts';

export const DOUBLE_TAP_WINDOW_MS = 1000;
export const OPERATION_REUSED_MESSAGE = 'Operation ID reused with different input';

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

export function restAfterCommit(_nowMs: number, _restSeconds: number): string | null {
  throw new Error('not implemented');
}
export function adjustRest(_deadline: string | null, _nowMs: number, _seconds: number | null): string | null {
  throw new Error('not implemented');
}
export function restRemaining(_deadline: string | null, _nowMs: number): number {
  throw new Error('not implemented');
}
export function nextInstanceAfterSet(_instances: readonly SupersetInstance[], _liveSetCounts: ReadonlyMap<string, number>, _loggedId: string): string | null {
  throw new Error('not implemented');
}
export function restSecondsForCommit(_instances: readonly SupersetInstance[], _liveSetCounts: ReadonlyMap<string, number>, _loggedId: string): number {
  throw new Error('not implemented');
}
export function isDoubleTap(_previous: { input: SetInput; committedAtMs: number } | null, _next: SetInput, _nowMs: number): boolean {
  throw new Error('not implemented');
}
export function classifyOperationFailure(_failure: FailureEvidence): OutboxFailure {
  throw new Error('not implemented');
}
export function retryDelaySeconds(_attempts: number, _random: number): number {
  throw new Error('not implemented');
}
