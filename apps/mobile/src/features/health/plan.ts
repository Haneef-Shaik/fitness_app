import { bodyEntrySchema, localDateAt, type BodyEntry, type HealthSource } from '@fitlog/domain';
import { FITLOG_MARKER, markerFor, type HealthWeight, type HealthWrite } from './types';

/**
 * AP-10: what one sync should do, decided from what the health store holds and what FitLog holds. No side effects.
 *
 * Two rules make a loop impossible: a record FitLog wrote (its marker) is never read in, and an entry that came from a
 * health store is never written out.
 */

/** As the server's body.save refuses anything later (20270111090000). */
const FUTURE_SLACK_MS = 5 * 60 * 1000;
const MAX_WEIGHT_KG = 500;
const MAX_ID_LENGTH = 200;
/** Two weights at one instant this close are one measurement copied between apps. */
const SAME_WEIGHT_KG = 0.01;

const toGram = (kg: number) => Math.round(kg * 1000) / 1000;

function storable(record: HealthWeight, now: number): boolean {
  const at = Date.parse(record.measuredAt);
  const kg = toGram(record.weightKg);
  return (
    Number.isFinite(at) &&
    at <= now + FUTURE_SLACK_MS &&
    Number.isFinite(kg) &&
    kg > 0 &&
    kg <= MAX_WEIGHT_KG &&
    record.externalId.length > 0 &&
    record.externalId.length <= MAX_ID_LENGTH
  );
}

export interface ImportContext {
  readonly source: HealthSource;
  readonly ownerId: string;
  readonly timezone: string;
  readonly now: number;
  readonly newId: () => string;
  /** External ids left out before as copies (see `copies`); they stay out. */
  readonly skipped?: readonly string[];
}

export interface ImportPlan {
  readonly drafts: readonly BodyEntry[];
  /** External ids left out as a copy of a weight already here, or of another record being taken now. */
  readonly copies: readonly string[];
}

interface Moment {
  readonly measuredAt: string;
  readonly weightKg: number | null;
}

/** One measurement held twice: the same instant and, to within ten grams, the same weight. */
const sameMeasurement = (a: Moment, b: Moment) =>
  Date.parse(a.measuredAt) === Date.parse(b.measuredAt) &&
  a.weightKg !== null &&
  b.weightKg !== null &&
  Math.abs(a.weightKg - b.weightKg) < SAME_WEIGHT_KG;

/** Splits the records into those to take and those that only repeat a weight already here or already taken. */
function setAsideCopies(records: readonly HealthWeight[], entries: readonly BodyEntry[]) {
  return records.reduce<{ fresh: readonly HealthWeight[]; copies: readonly string[] }>(
    ({ fresh, copies }, record) =>
      entries.some((e) => sameMeasurement(e, record)) ||
      fresh.some((r) => sameMeasurement(r, record))
        ? { fresh, copies: [...copies, record.externalId] }
        : { fresh: [...fresh, record], copies },
    { fresh: [], copies: [] },
  );
}

/** The body entries to create. `entries` must include deleted ones: what a member deleted stays deleted. */
export function planImport(
  records: readonly HealthWeight[],
  entries: readonly BodyEntry[],
  { source, ownerId, timezone, now, newId, skipped = [] }: ImportContext,
): ImportPlan {
  const known = new Set(entries.filter((e) => e.source === source).map((e) => e.externalId));
  const left = new Set(skipped);
  const candidates = records.filter(
    (record, index) =>
      !record.marker?.startsWith(FITLOG_MARKER) &&
      storable(record, now) &&
      !known.has(record.externalId) &&
      !left.has(record.externalId) &&
      records.findIndex((r) => r.externalId === record.externalId) === index,
  );
  const { fresh, copies } = setAsideCopies(candidates, entries);
  const drafts = fresh.map((record) => {
    const measuredAt = new Date(record.measuredAt).toISOString();
    return bodyEntrySchema.parse({
      id: newId(),
      ownerId,
      measuredAt,
      localDate: localDateAt(measuredAt, timezone),
      timezone,
      weightKg: toGram(record.weightKg),
      bodyFat: null,
      measurements: {},
      notes: '',
      deletedAt: null,
      revision: 1,
      source,
      externalId: record.externalId,
      sourceApp:
        record.sourceApp && record.sourceApp.length <= MAX_ID_LENGTH ? record.sourceApp : null,
    });
  });
  return { drafts, copies };
}

export interface ExportPlan {
  readonly writes: readonly (HealthWrite & { readonly entryId: string })[];
  /** Entry ids whose copy this phone wrote and must now take back. */
  readonly removes: readonly string[];
}

/** `exported` is the revision of each entry this phone has written to the health store. */
export function planExport(
  entries: readonly BodyEntry[],
  exported: Readonly<Record<string, number>>,
  since: string,
): ExportPlan {
  const from = Date.parse(since);
  // A copy already written is kept in step wherever its entry is dated now.
  const inReach = (e: BodyEntry) =>
    Date.parse(e.measuredAt) >= from || exported[e.id] !== undefined;
  const writes = entries.flatMap((e) =>
    e.source === null &&
    e.deletedAt === null &&
    e.weightKg !== null &&
    inReach(e) &&
    exported[e.id] !== e.revision
      ? [
          {
            entryId: e.id,
            marker: markerFor(e.id),
            version: e.revision,
            measuredAt: new Date(e.measuredAt).toISOString(),
            weightKg: e.weightKg,
          },
        ]
      : [],
  );
  const removes = entries
    .filter((e) => exported[e.id] !== undefined && (e.deletedAt !== null || e.weightKg === null))
    .map((e) => e.id);
  return { writes, removes };
}
