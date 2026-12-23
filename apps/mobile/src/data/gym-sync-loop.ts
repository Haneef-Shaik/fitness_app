import { sweepAllRosters } from '@/features/gym/roster/roster-store';
import type { MemberStore } from './member-store';
import { syncCheckins } from './gym-checkin-outbox';
import { syncGymOutbox } from './gym-outbox';

const EVERY_MS = 15_000;

interface Deps {
  readonly outbox?: (store: MemberStore) => Promise<void>;
  readonly checkins?: (store: MemberStore) => Promise<void>;
  /** Calls the listener each time the app comes to the front; returns what removes it. */
  readonly onForeground: (listener: () => void) => () => void;
}

/**
 * Sends queued gym work (a staff member's commands and a member's own check-ins) when the store opens, every 15 seconds and when
 * the app comes to the front. A failure is the queue's to remember, never the screen's: nothing here throws, and the two queues do
 * not wait for each other. On the same beat a roster past its age is deleted, whether or not a staff screen is ever opened again
 * (PRD 20.1.1; `RosterSweeper` adds the role rule inside a staff workspace). Returns the function that ends it.
 */
export function startGymSync(store: MemberStore, deps: Deps): () => void {
  const outbox = deps.outbox ?? syncGymOutbox;
  const checkins = deps.checkins ?? syncCheckins;
  const sweep = (member: MemberStore) =>
    sweepAllRosters(member, { userId: member.profile.id, now: Date.now() });
  const run = () => {
    for (const send of [outbox, checkins, sweep]) {
      try {
        void send(store).catch(() => undefined);
      } catch {
        // A send that fails before it starts is the same as one that fails after: the queue keeps the work.
      }
    }
  };
  run();
  const timer = setInterval(run, EVERY_MS);
  const remove = deps.onForeground(run);
  return () => {
    clearInterval(timer);
    remove();
  };
}
