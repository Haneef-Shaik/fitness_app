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

const FIELDS = Object.keys(sessionSchema.shape);

export function parseSession(session: WorkoutSession): WorkoutSession {
  // Not arrays (a damaged stored session): the full schema reports it, as it always did.
  if (!Array.isArray(session.instances) || !Array.isArray(session.sets))
    return sessionSchema.parse(session);
  try {
    const head = envelope.parse(session);
    const parts: Record<string, unknown> = {
      ...head,
      timezone: checkedZone(session.timezone),
      instances: session.instances.map((i) =>
        checked<SessionInstance>(checkedInstances, i, (v) => sessionInstanceSchema.parse(v)),
      ),
      sets: session.sets.map((s) =>
        checked<PerformedSet>(checkedSets, s, (v) => performedSetSchema.parse(v)),
      ),
    };
    // In the schema's own key order, so the stored text of a session is the same as the full parse gave and a cache written
    // by an earlier version is not rewritten row by row on the first commit.
    return Object.fromEntries(FIELDS.map((key) => [key, parts[key]])) as WorkoutSession;
  } catch (error) {
    // The failure is reported by the full schema, with the paths and messages it always gave.
    sessionSchema.parse(session);
    throw error;
  }
}
