import { isServerRefusal } from './session-outcome';

/**
 * A read begun before the code that needs it has mounted (QA-3.cold). The shell mounts a second or two after a cold start knows who
 * is signed in, so reads that only need that identity are begun at once and handed to the screen that asks for them later: the
 * wait for the answer is then overlapped with the mounting instead of added to it.
 *
 * The answer is handed over once, for the key it was begun for, and not when older than `maxAgeMs` (an answer that old may no
 * longer be true: a role revoked, a profile changed). A read nobody takes never surfaces as an unhandled rejection; the one who
 * takes it still sees its failure.
 */
export function createEarlyRead<T>(maxAgeMs = 15_000, now: () => number = () => Date.now()) {
  let held: { readonly key: string; readonly at: number; readonly promise: Promise<T> } | null =
    null;
  return {
    begin(key: string, start: () => Promise<T>): void {
      if (held && held.key === key && now() - held.at <= maxAgeMs) return;
      try {
        const promise = start();
        promise.catch(() => undefined);
        held = { key, at: now(), promise };
      } catch {
        held = null;
      }
    },
    take(key: string): Promise<T> | null {
      const current = held;
      held = null;
      if (!current || current.key !== key || now() - current.at > maxAgeMs) return null;
      return current.promise;
    },
    discard(): void {
      held = null;
    },
  };
}

/**
 * What a screen makes of an early read it takes: the answer, or, when the read failed before the screen mounted (a radio that
 * was not up yet), one fresh look instead of a failure the screen never saw happen. A refusal by the server is its answer and
 * is handed over as it is; a failure of the fresh look is the screen's own.
 */
export function freshAfterFailure<T>(early: Promise<T>, fresh: () => Promise<T>): Promise<T> {
  return early.catch((failure: unknown) =>
    isServerRefusal(failure) ? Promise.reject(failure) : fresh(),
  );
}
