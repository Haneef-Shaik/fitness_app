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
  let queue: Promise<void> = Promise.resolve();
  const enqueue = (job: () => Promise<void>) => {
    // A widget is never worth failing the app over: the next publish tries again.
    queue = queue.then(job).catch(() => undefined);
    return queue;
  };
  const write = async (snapshot: WidgetSnapshot | null) => {
    // A refused write must not leave the older copy behind for a redraw with the app closed, so it is removed. The
    // widget is drawn whatever the store says: a sign-out must not leave figures on the screen.
    await ports
      .save(snapshot)
      .catch(() => ports.save(null))
      .catch(() => undefined);
    await ports.redraw(snapshot);
  };
  const clear = () => {
    account = null;
    return enqueue(() => write(null));
  };
  return {
    open(userId: string) {
      account = userId;
    },
    publish(snapshot: WidgetSnapshot) {
      return enqueue(async () => {
        if (snapshot.userId === account) await write(snapshot);
      });
    },
    clear,
    /** The sign-in changed: a sign-out or another account takes the figures off the screen. */
    sessionChanged(userId: string | null) {
      if (userId === null || (account !== null && userId !== account)) return clear();
      return queue;
    },
  };
}

export type WidgetPublisher = ReturnType<typeof createWidgetPublisher>;
