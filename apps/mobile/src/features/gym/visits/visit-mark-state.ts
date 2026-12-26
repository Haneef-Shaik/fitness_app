import { localDateAt } from '@fitlog/domain';
import type { GymOperation } from '@/data/gym-outbox';

/**
 * The mark this phone made for a member today, by the gym's own calendar, whatever the server has said about it since. It is read
 * from the queue and not from a screen's memory, so a second screen, or the same one opened again, knows the visit is marked.
 */
export function markedToday(
  operations: readonly GymOperation[],
  of: {
    readonly gymId: string;
    readonly memberId: string;
    readonly timezone: string;
    readonly now: number;
  },
): GymOperation | null {
  const today = localDateAt(new Date(of.now), of.timezone);
  const marks = operations.filter(
    (o) =>
      o.kind === 'visit.record' &&
      o.gymId.toLowerCase() === of.gymId.toLowerCase() &&
      o.payload.memberId === of.memberId &&
      typeof o.payload.occurredAt === 'string' &&
      localDateAt(new Date(o.payload.occurredAt), of.timezone) === today,
  );
  return marks.reduce<GymOperation | null>(
    (latest, o) =>
      latest === null || String(o.payload.occurredAt) >= String(latest.payload.occurredAt)
        ? o
        : latest,
    null,
  );
}
