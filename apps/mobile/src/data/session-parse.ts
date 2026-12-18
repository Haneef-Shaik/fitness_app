import {
  performedSetSchema,
  sessionInstanceSchema,
  sessionSchema,
  type PerformedSet,
  type SessionInstance,
  type WorkoutSession,
} from '@fitlog/domain';

/**
 * `sessionSchema.parse` for a session that is saved again and again while a workout runs.
 *
 * Parsing the whole session on every set commit cost 29 ms on the reference phone (MB-3.fast): 18 exercises, each with its
 * prescription and the same exercise again, and every earlier set, all copied and checked once more for the sake of one
 * new set. The exercises and sets of a session are immutable values (the store replaces them, never edits them, and the row
 * cache's serialised text already relies on that), so each one is checked once, when it first appears, and recognised by
 * identity afterwards. The session's own fields are checked on every call, and an exercise or set that is not one this
 * module checked is checked in full, so the result is exactly what `sessionSchema.parse` would return.
 */
const envelope = sessionSchema.omit({ instances: true, sets: true, timezone: true });
/**
 * The schema tests a zone name by building an `Intl.DateTimeFormat`, which took about 25 ms of every parse on the
 * reference phone (it was most of the cost left once the exercises and sets were checked once). Whether a zone name is real
 * does not change while the app runs, so a name that passed is not tested again; one that failed is tested every time.
 */
const zoneSchema = sessionSchema.shape.timezone;
const knownZones = new Set<string>();
function checkedZone(value: string): string {
  if (knownZones.has(value)) return value;
  const zone = zoneSchema.parse(value);
  knownZones.add(zone);
  return zone;
}
const checkedInstances = new WeakSet<object>();
const checkedSets = new WeakSet<object>();

function checked<T extends object>(known: WeakSet<object>, value: T, parse: (v: unknown) => T): T {
  if (known.has(value)) return value;
  const parsed = parse(value);
  known.add(parsed);
  return parsed;
}

export function parseSession(session: WorkoutSession): WorkoutSession {
  const head = envelope.parse(session);
  const timezone = checkedZone(session.timezone);
  const instances = session.instances.map((i) =>
    checked<SessionInstance>(checkedInstances, i, (v) => sessionInstanceSchema.parse(v)),
  );
  const sets = session.sets.map((s) =>
    checked<PerformedSet>(checkedSets, s, (v) => performedSetSchema.parse(v)),
  );
  return { ...head, timezone, instances, sets };
}
