import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { z } from 'zod';
import { addDays, localDateAt, weekStart } from './calculations.ts';
import { instantAtLocalTime, localDayRange } from './dates.ts';
import { CANONICAL_DECIMAL, formatDecimal } from './encoding.ts';
import { canonicalUnitOf, fromCanonical, measureUnit, toCanonical } from './units.ts';

// One fixture file drives this test and scripts/backend/sql/ac16-fixtures.sql (AC16, PRD 4.2); expected values live only there.
const decimal = z.string().regex(CANONICAL_DECIMAL);
const vectorId = z.string().regex(/^[a-z0-9]+([.-][a-z0-9]+)*$/);
const instant = z.iso.datetime();
const date = z.iso.date();
const fixtureSchema = z.strictObject({
  fixture: z.literal('ac16-dates-units'),
  fixtureVersion: z.literal(1),
  source: z.string().min(1),
  decimal: z.string().min(1),
  intervals: z.string().min(1),
  scope: z.string().min(1),
  conversions: z
    .array(
      z.strictObject({
        id: vectorId,
        value: decimal.nullable(),
        unit: measureUnit,
        canonicalUnit: measureUnit,
        canonical: decimal.nullable(),
      }),
    )
    .min(8),
  inDisplayUnit: z
    .array(
      z.strictObject({
        id: vectorId,
        canonical: decimal,
        canonicalUnit: measureUnit,
        unit: measureUnit,
        value: decimal,
      }),
    )
    .min(3),
  localDates: z
    .array(z.strictObject({ id: vectorId, instant, zone: z.string(), localDate: date }))
    .min(8),
  dayRanges: z
    .array(
      z.strictObject({
        id: vectorId,
        date,
        zone: z.string(),
        start: instant,
        end: instant,
        minutes: z.number().int().positive(),
        endLocalDate: date.optional(),
      }),
    )
    .min(6),
  skippedDates: z.array(z.strictObject({ id: vectorId, date, zone: z.string() })).min(1),
  weeks: z
    .array(z.strictObject({ id: vectorId, date, weekStart: date, weekEndExclusive: date }))
    .min(3),
  nonexistentLocalTimes: z
    .array(
      z.strictObject({
        id: vectorId,
        date,
        time: z.string().regex(/^\d{2}:\d{2}$/),
        zone: z.string(),
      }),
    )
    .min(1),
  preferenceChanges: z
    .array(
      z.strictObject({
        id: vectorId,
        description: z.string().min(1),
        record: z.strictObject({
          measuredAt: instant,
          zone: z.string(),
          localDate: date,
          weightKg: decimal,
        }),
        before: z.strictObject({
          timezone: z.string(),
          weightUnit: z.enum(['kg', 'lb']),
          lengthUnit: z.enum(['cm', 'in']),
        }),
        after: z.strictObject({
          timezone: z.string(),
          weightUnit: z.enum(['kg', 'lb']),
          lengthUnit: z.enum(['cm', 'in']),
        }),
        dateInNewZone: date,
        weightInNewUnit: decimal,
      }),
    )
    .min(1),
});
const fixture = fixtureSchema.parse(
  JSON.parse(
    readFileSync(new URL('../fixtures/ac16-dates-units.v1.json', import.meta.url), 'utf8'),
  ),
);
const iso = (value: string) => new Date(value).toISOString();
const failuresOf = <T extends { id: string }>(
  vectors: readonly T[],
  check: (v: T) => string | null,
) =>
  vectors.flatMap((v) => {
    const why = check(v);
    return why ? [`${v.id}: ${why}`] : [];
  });

test('AC16 conversions store canonical values and keep the entered value and unit', () => {
  assert.deepEqual(
    failuresOf(fixture.conversions, (v) => {
      const result = toCanonical(v.value === null ? null : Number(v.value), v.unit);
      if (canonicalUnitOf(v.unit) !== v.canonicalUnit || result.unit !== v.canonicalUnit)
        return `canonical unit ${result.unit}, expected ${v.canonicalUnit}`;
      const got = result.value === null ? null : formatDecimal(result.value);
      if (got !== v.canonical) return `canonical ${got}, expected ${v.canonical}`;
      if (
        result.entered.unit !== v.unit ||
        result.entered.value !== (v.value === null ? null : Number(v.value))
      )
        return 'the entered value or unit was not preserved';
      return null;
    }),
    [],
  );
});

test('AC16 canonical values convert to the display unit without changing the stored value', () => {
  assert.deepEqual(
    failuresOf(fixture.inDisplayUnit, (v) => {
      const got = fromCanonical(Number(v.canonical), v.canonicalUnit, v.unit);
      return got === null || formatDecimal(got) !== v.value
        ? `got ${got === null ? null : formatDecimal(got)}, expected ${v.value}`
        : null;
    }),
    [],
  );
});

test('AC16 local dates follow the stored zone across DST and the date line', () => {
  assert.deepEqual(
    failuresOf(fixture.localDates, (v) =>
      localDateAt(v.instant, v.zone) === v.localDate
        ? null
        : `got ${localDateAt(v.instant, v.zone)}, expected ${v.localDate}`,
    ),
    [],
  );
});

test('AC16 local days are start-inclusive, next-day-exclusive and not assumed to be 24 hours', () => {
  assert.deepEqual(
    failuresOf(fixture.dayRanges, (v) => {
      const range = localDayRange(v.date, v.zone);
      if (range.start !== iso(v.start) || range.end !== iso(v.end))
        return `got [${range.start}, ${range.end}), expected [${iso(v.start)}, ${iso(v.end)})`;
      if ((Date.parse(range.end) - Date.parse(range.start)) / 60_000 !== v.minutes)
        return `length is not ${v.minutes} minutes`;
      if (localDateAt(range.start, v.zone) !== v.date) return 'start is not inside the day';
      if (localDateAt(new Date(Date.parse(range.start) - 1000), v.zone) === v.date)
        return 'the second before start is still inside the day';
      if (localDateAt(new Date(Date.parse(range.end) - 1000), v.zone) !== v.date)
        return 'the last second before end is not inside the day';
      // The next date that exists: the following date, or endLocalDate when the zone skipped it.
      if (localDateAt(range.end, v.zone) !== (v.endLocalDate ?? addDays(v.date, 1)))
        return 'end is not the start of the next existing day';
      return null;
    }),
    [],
  );
});

test('AC16 a local date that never happened in the zone is refused, not given an empty range', () => {
  assert.deepEqual(
    failuresOf(fixture.skippedDates, (v) => {
      try {
        return `got ${JSON.stringify(localDayRange(v.date, v.zone))}`;
      } catch (error) {
        return /never happened/.test((error as Error).message) ? null : (error as Error).message;
      }
    }),
    [],
  );
});

test('AC16 local days are given from 1900-01-01 to 9999-12-30, as in SQL; other dates are refused', () => {
  assert.equal(localDayRange('1900-01-01', 'UTC').start, '1900-01-01T00:00:00.000Z');
  assert.equal(localDayRange('9999-12-30', 'UTC').end, '9999-12-31T00:00:00.000Z');
  for (const [date, zone] of [
    ['1899-12-31', 'UTC'],
    ['1844-12-30', 'Asia/Manila'],
    ['1867-10-18', 'America/Sitka'],
    ['9999-12-31', 'UTC'],
  ] as const)
    assert.throws(
      () => localDayRange(date, zone),
      /outside the supported range/,
      `${date} ${zone}`,
    );
});

test('AC16 weeks run Monday to Sunday with an exclusive end', () => {
  assert.deepEqual(
    failuresOf(fixture.weeks, (v) =>
      weekStart(v.date) === v.weekStart && addDays(weekStart(v.date), 7) === v.weekEndExclusive
        ? null
        : `got ${weekStart(v.date)}`,
    ),
    [],
  );
});

test('AC16 a local time skipped by DST is refused, never silently shifted', () => {
  assert.deepEqual(
    failuresOf(fixture.nonexistentLocalTimes, (v) => {
      const [hour, minute] = v.time.split(':').map(Number) as [number, number];
      try {
        return `resolved to ${instantAtLocalTime(v.date, v.zone, hour, minute)}`;
      } catch (error) {
        return /does not exist/.test((error as Error).message) ? null : (error as Error).message;
      }
    }),
    [],
  );
});

test('AC16 a timezone and unit change keeps the stored local date and canonical value', () => {
  assert.deepEqual(
    failuresOf(fixture.preferenceChanges, (v) => {
      if (localDateAt(v.record.measuredAt, v.record.zone) !== v.record.localDate)
        return 'the record date does not match its stored zone';
      if (
        localDateAt(v.record.measuredAt, v.after.timezone) !== v.dateInNewZone ||
        v.dateInNewZone === v.record.localDate
      )
        return 'the vector does not move the date in the new zone';
      const got = fromCanonical(Number(v.record.weightKg), 'kg', v.after.weightUnit);
      return got !== null && formatDecimal(got) === v.weightInNewUnit
        ? null
        : `weight in ${v.after.weightUnit} is ${got}, expected ${v.weightInNewUnit}`;
    }),
    [],
  );
});

test('conversions refuse non-finite values and mismatched dimensions', () => {
  assert.throws(() => toCanonical(Number.NaN, 'lb'), /finite/);
  assert.throws(() => toCanonical(Number.POSITIVE_INFINITY, 'kg'), /finite/);
  assert.throws(() => fromCanonical(10, 'kg', 'in'), /same dimension/);
  assert.throws(() => fromCanonical(10, 'lb', 'kg'), /canonical unit/);
  assert.throws(() => localDayRange('2026-02-30', 'Asia/Kolkata'));
  assert.throws(() => localDayRange('2026-10-12', 'Mars/Olympus'));
});
