import type { WidgetSnapshot } from './snapshot';

export interface WidgetPorts {
  /** Keeps the snapshot for redraws made with the app closed; null removes it. */
  save(snapshot: WidgetSnapshot | null): Promise<void>;
  /** Draws the widgets on screen now; null draws the neutral state. */
  redraw(snapshot: WidgetSnapshot | null): Promise<void>;
}

/**
 * The one writer of the widget. Writes run one at a time, so the last committed records are what stays on screen, and
 * only the open account may write: a late publish from an account that signed out is dropped.
 */
export function createWidgetPublisher(ports: WidgetPorts) {
  let account: string | null = null;
  let queue: Promise<unknown> = Promise.resolve();
  const settled = () => undefined;
  const enqueue = <T>(job: () => Promise<T>): Promise<T> => {
    const run = queue.then(job);
    // One failed write never stops the next one.
    queue = run.then(settled, settled);
    return run;
  };
  const save = (snapshot: WidgetSnapshot | null) =>
    ports.save(snapshot).then(
      () => true,
      () => false,
    );
  /** False when the store would not take it. */
  const write = async (snapshot: WidgetSnapshot | null) => {
    let saved = await save(snapshot);
    if (!saved) {
      // A refused write must not leave the older copy behind for a redraw with the app closed, so it is removed.
      const removed = await save(null);
      saved = snapshot === null && removed;
    }
    // Drawn whatever the store says: a sign-out must not leave figures on the screen.
    await ports.redraw(snapshot);
    return saved;
  };
  /** Rejects when the figures may still be on this phone, so a deletion never reports a clean one. */
  const clear = () => {
    account = null;
    return enqueue(async () => {
      if (!(await write(null))) throw new Error('The widget copy could not be removed');
    });
  };
  return {
    open(userId: string) {
      account = userId;
    },
    /** True once written. A widget is never worth failing the app over: false, and the next publish tries again. */
    publish(snapshot: WidgetSnapshot) {
      return enqueue(async () => snapshot.userId === account && write(snapshot)).catch(() => false);
    },
    clear,
    /** The sign-in changed: a sign-out or another account takes the figures off the screen. */
    sessionChanged(userId: string | null) {
      if (userId === null || (account !== null && userId !== account)) return clear();
      return Promise.resolve();
    },
  };
}

export type WidgetPublisher = ReturnType<typeof createWidgetPublisher>;
