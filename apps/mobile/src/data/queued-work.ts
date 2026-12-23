// The gym work that waits to be sent, kept as drafts: a staff member's payments and visit marks, and a member's own
// check-ins. It is unsent work like a logged set, so a refusal parks it with the unsent operations (D17) and a sign-out keeps
// it. What the server has already taken is only a copy of its records. A leaf module: the cache files read it too.

export const GYM_OUTBOX_KEY = 'gym-outbox:v1';
export const CHECKIN_OUTBOX_KEY = 'gym-checkin:v1';
export const QUEUE_KEYS = [GYM_OUTBOX_KEY, CHECKIN_OUTBOX_KEY] as const;

/** The status each queue gives an entry the server holds. */
const SENT: Readonly<Record<string, string>> = {
  [GYM_OUTBOX_KEY]: 'confirmed',
  [CHECKIN_OUTBOX_KEY]: 'synced',
};

export interface QueueEntry {
  readonly id: string;
  readonly status?: unknown;
}

const entriesOf = (value: unknown): QueueEntry[] => (Array.isArray(value) ? value : []);

/** The entries of one queue the server has not taken: waiting, refused or in conflict. */
export function unsentEntries(key: string, value: unknown): QueueEntry[] {
  return entriesOf(value).filter((entry) => entry?.status !== SENT[key]);
}

/** Two copies of one queue as one, each entry once: the older copy leads, and an entry held by both is taken from the newer. */
export function joinQueue(older: unknown, newer: unknown): QueueEntry[] {
  const now = entriesOf(newer);
  const held = new Set(now.map((entry) => entry.id));
  return [...entriesOf(older).filter((entry) => !held.has(entry.id)), ...now];
}
