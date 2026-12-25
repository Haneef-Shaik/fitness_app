import {
  addDays,
  bodyDailyValues,
  bodyMovingAverage,
  type BodyEntry,
  type BodyMetric,
  type BodyRecord,
  type Span,
} from '@fitlog/domain';
import { CM_PER_INCH, KG_PER_LB, type CopyKey } from '@/lib/i18n';

// Body screens (I-01…I-06; PRD 11.1, AC19). Every figure comes from the MB-6 domain rules: one value per day (the latest
// by recorded time), a seven-day mean of the measured days with their count, and no value for a day nobody measured.

export const BODY_FIELDS = ['weight', 'bodyFat', 'waist', 'chest', 'arm', 'thigh'] as const;
export type BodyField = (typeof BODY_FIELDS)[number];
export const DEFAULT_FIELDS: readonly BodyField[] = ['weight', 'bodyFat', 'waist'];
export const LENGTH_FIELDS = ['waist', 'chest', 'arm', 'thigh'] as const;

/** A stored field list, repaired to known fields in their usual order; anything else is the default. */
export function parseFields(raw: unknown): BodyField[] {
  if (!Array.isArray(raw)) return [...DEFAULT_FIELDS];
  return BODY_FIELDS.filter((field) => raw.includes(field));
}

const MEASUREMENT_KEY = /^[a-z][a-z0-9_]{0,39}$/;
/** The metric a route names: weight, bodyFat or a measurement key the server accepts; anything else is null. */
export function metricFromParam(param: string | undefined): BodyMetric | null {
  if (param === 'weight' || param === 'bodyFat') return param;
  if (param && MEASUREMENT_KEY.test(param)) return `measurement:${param}`;
  return null;
}

/** The longest custom range, in days. */
export const MAX_RANGE_DAYS = 366;
export type RangeKey = '7' | '30' | '90' | 'custom';
export const RANGE_KEYS: readonly RangeKey[] = ['7', '30', '90', 'custom'];
/** A real calendar date, YYYY-MM-DD. */
export const isLocalDate = (value: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) &&
  new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
/** The dates a range covers, ending today; a custom range must be two real dates in order, else null. */
export function rangeDates(
  key: RangeKey,
  today: string,
  custom?: { from: string; to: string },
): { from: string; to: string } | null {
  if (key !== 'custom') return { from: addDays(today, 1 - Number(key)), to: today };
  if (!custom) return null;
  try {
    if (!isLocalDate(custom.from) || !isLocalDate(custom.to) || custom.from > custom.to)
      return null;
    // A custom range is at most a year: every day is drawn and tapped, so a longer one would freeze the screen.
    if (custom.from < addDays(custom.to, -(MAX_RANGE_DAYS - 1))) return null;
  } catch {
    return null;
  }
  return custom;
}

export interface SeriesPoint {
  date: string;
  /** The day's value; null when nobody measured that day (a gap, never filled in). */
  value: number | null;
  /** The seven-day mean ending that day, when any day in it was measured. */
  average: Span | null;
}

/** One point per day from `from` to `to`. */
export function bodySeries(
  entries: readonly BodyRecord[],
  metric: BodyMetric,
  from: string,
  to: string,
): SeriesPoint[] {
  const daily = new Map(bodyDailyValues(entries, metric).map((d) => [d.localDate, d.value]));
  const points: SeriesPoint[] = [];
  for (let date = from; date <= to; date = addDays(date, 1))
    points.push({
      date,
      value: daily.get(date) ?? null,
      average: daily.has(date) ? bodyMovingAverage(entries, metric, date) : null,
    });
  return points;
}

/** The first and last measured days of a series; null with fewer than two. */
export function firstAndLast(series: readonly { date: string; value: number | null }[]) {
  const measured = series.flatMap(({ date, value }) => (value === null ? [] : [{ date, value }]));
  const first = measured[0];
  const last = measured.at(-1);
  return first && last && measured.length > 1 ? { first, last } : null;
}

function valueOf(entry: BodyRecord, metric: BodyMetric): number | null {
  if (metric === 'weight') return entry.weightKg;
  if (metric === 'bodyFat') return entry.bodyFat;
  return entry.measurements[metric.slice('measurement:'.length)] ?? null;
}
export function metricValue(entry: BodyRecord, metric: BodyMetric) {
  return valueOf(entry, metric);
}

/** The live entries that hold the metric, newest recorded first. */
export function metricEntries(entries: readonly BodyEntry[], metric: BodyMetric): BodyEntry[] {
  return entries
    .filter((e) => e.deletedAt === null && valueOf(e, metric) !== null)
    .sort((a, b) => Date.parse(b.measuredAt) - Date.parse(a.measuredAt) || (a.id < b.id ? 1 : -1));
}

export type BodyDraftFields = Record<BodyField | 'notes', string>;
export type BodyCheck =
  | {
      ok: true;
      weightKg: number | null;
      bodyFat: number | null;
      measurements: Record<string, number>;
      notes: string;
      /** The weight differs from the last one by more than a tenth: ask before saving. */
      warning: boolean;
    }
  | { ok: false; error: CopyKey };

const IMPLAUSIBLE_SHARE = 0.1;
const parse = (text: string) => {
  const trimmed = text.trim().replace(',', '.');
  if (!trimmed) return null;
  return /^\d+(\.\d+)?$/.test(trimmed) ? Number(trimmed) : Number.NaN;
};

/**
 * What the member typed, checked (PRD 11.1): at least one value or a note; weight and lengths above 0 and at most 500,
 * body fat 0–100. Values are stored in kg and cm. A big change is a warning, not a refusal: the app does not judge health.
 */
export function validateBodyDraft(
  draft: BodyDraftFields,
  units: { weightUnit: 'kg' | 'lb'; lengthUnit: 'cm' | 'in' },
  lastWeightKg: number | null,
): BodyCheck {
  const values = Object.fromEntries(BODY_FIELDS.map((f) => [f, parse(draft[f])])) as Record<
    BodyField,
    number | null
  >;
  if (Object.values(values).some((v) => v !== null && Number.isNaN(v)))
    return { ok: false, error: 'bodyErrNumber' };
  const weightKg =
    values.weight === null ? null : values.weight * (units.weightUnit === 'lb' ? KG_PER_LB : 1);
  if (weightKg !== null && !(weightKg > 0 && weightKg <= 500))
    return { ok: false, error: 'bodyErrWeightRange' };
  if (values.bodyFat !== null && !(values.bodyFat >= 0 && values.bodyFat <= 100))
    return { ok: false, error: 'bodyErrFatRange' };
  const measurements: Record<string, number> = {};
  for (const field of LENGTH_FIELDS) {
    const raw = values[field];
    if (raw === null) continue;
    const cm = raw * (units.lengthUnit === 'in' ? CM_PER_INCH : 1);
    if (!(cm > 0 && cm <= 500)) return { ok: false, error: 'bodyErrLengthRange' };
    measurements[field] = cm;
  }
  const notes = draft.notes.trim();
  if (weightKg === null && values.bodyFat === null && !Object.keys(measurements).length && !notes)
    return { ok: false, error: 'bodyErrEmpty' };
  const warning =
    weightKg !== null &&
    lastWeightKg !== null &&
    Math.abs(weightKg - lastWeightKg) > lastWeightKg * IMPLAUSIBLE_SHARE;
  return { ok: true, weightKg, bodyFat: values.bodyFat, measurements, notes, warning };
}

/** True when the member entered anything in the form. */
export const hasBodyInput = (draft: BodyDraftFields) =>
  [...BODY_FIELDS, 'notes' as const].some((field) => draft[field].trim() !== '');
