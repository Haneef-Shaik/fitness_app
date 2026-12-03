import { localDate, timezone } from './models.ts';
import { addDays, localDateAt } from './calculations.ts';

/** Resolve a wall clock time in an IANA zone, refusing a nonexistent local date/time. */
export function instantAtLocalTime(date: string, zone: string, hour = 12, minute = 0): string {
  localDate.parse(date);
  timezone.parse(zone);
  if (
    !Number.isInteger(hour) ||
    hour < 0 ||
    hour > 23 ||
    !Number.isInteger(minute) ||
    minute < 0 ||
    minute > 59
  )
    throw new Error('Invalid local time');
  const target = Date.parse(
    `${date}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00Z`,
  );
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  let guess = target;
  for (let i = 0; i < 4; i++) {
    const p = Object.fromEntries(formatter.formatToParts(guess).map((v) => [v.type, v.value]));
    const rendered = Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}Z`);
    if (rendered === target) return new Date(guess).toISOString();
    guess += target - rendered;
  }
  throw new Error('This local time does not exist. Choose another time.');
}
/**
 * The first instant at or after which the local date in `zone` is at least `date`, by binary search. Local dates can step
 * backwards (Canadian zones fell back at 00:01 before 2011), so this is only a candidate; earliestInstant checks the rest.
 */
function firstInstantOf(date: string, zone: string): number {
  // From 1900 (FIRST_LOCAL_DAY) every zone's offset lies within ±15 hours of UTC, so the day's first instant is inside
  // this window. Earlier local mean times reached ±16 hours (Manila, Sitka), which is why earlier dates are refused.
  const midnightUtc = Date.parse(`${date}T00:00:00Z`);
  let low = midnightUtc - 15 * 3_600_000;
  let high = midnightUtc + 15 * 3_600_000;
  while (high - low > 1000) {
    const middle = low + Math.floor((high - low) / 2000) * 1000;
    if (localDateAt(new Date(middle), zone) < date) low = middle;
    else high = middle;
  }
  return high;
}

const HOUR = 3_600_000;
const wallClocks = new Map<string, Intl.DateTimeFormat>();
/** The zone's UTC offset in force at `instant`, in milliseconds (the wall clock read as UTC, minus the instant). */
function offsetAt(instant: number, zone: string): number {
  let format = wallClocks.get(zone);
  if (!format) {
    format = new Intl.DateTimeFormat('en-CA', {
      timeZone: zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
    wallClocks.set(zone, format);
  }
  const p = Object.fromEntries(format.formatToParts(instant).map((v) => [v.type, v.value]));
  return (
    Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}Z`) -
    Math.floor(instant / 1000) * 1000
  );
}

/**
 * The earliest instant whose local date passes `accept`, entering on or around `target`'s midnight: the binary-search
 * candidate, plus every instant at which the wall clock reads `target` 00:00 under an offset in force within three hours
 * of it (a date that steps backwards is entered twice, and the first entry is the earlier one). Null when none passes.
 */
function earliestInstant(
  target: string,
  zone: string,
  accept: (local: string) => boolean,
): number | null {
  const searched = firstInstantOf(target, zone);
  const midnight = Date.parse(`${target}T00:00:00Z`);
  const candidates = [searched];
  for (const probe of [searched - 3 * HOUR, searched - 1000, searched, searched + 3 * HOUR]) {
    const offset = offsetAt(probe, zone);
    if (offsetAt(midnight - offset, zone) === offset) candidates.push(midnight - offset);
  }
  const passing = candidates.filter((instant) => accept(localDateAt(new Date(instant), zone)));
  return passing.length ? Math.min(...passing) : null;
}

/** The local days localDayRange gives, as SQL private.local_day_bounds does; a diary needs no earlier or later date. */
export const FIRST_LOCAL_DAY = '1900-01-01';
export const LAST_LOCAL_DAY = '9999-12-30';

/**
 * A local day as UTC instants, start-inclusive and next-day-exclusive (PRD 4.2). DST days are 23 or 25 hours, a day
 * whose midnight does not exist starts at its first existing instant, and a date the zone skipped entirely is refused.
 * The start is the earliest instant with the date and the end the earliest instant with a later date, also where the
 * local date steps backwards. Dates outside FIRST_LOCAL_DAY..LAST_LOCAL_DAY are refused. SQL mirrors this in
 * private.local_day_bounds.
 */
export function localDayRange(date: string, zone: string): { start: string; end: string } {
  localDate.parse(date);
  timezone.parse(zone);
  if (date < FIRST_LOCAL_DAY || date > LAST_LOCAL_DAY)
    throw new Error(
      `The date ${date} is outside the supported range ${FIRST_LOCAL_DAY} to ${LAST_LOCAL_DAY}`,
    );
  const start = earliestInstant(date, zone, (local) => local === date);
  // A date the zone skipped (Samoa jumped from 29 to 31 December 2011) has no instants; its "range" would be empty.
  if (start === null) throw new Error(`The date ${date} never happened in ${zone}`);
  // The end is the first instant of the next date that exists, so the day before a skipped date keeps its full length.
  const end = earliestInstant(addDays(date, 1), zone, (local) => local > date);
  if (end === null) throw new Error(`No date after ${date} was found in ${zone}`);
  return { start: new Date(start).toISOString(), end: new Date(end).toISOString() };
}

export function instantForDiaryDate(date: string, zone: string, draftTime: string): string {
  return localDateAt(draftTime, zone) === date ? draftTime : instantAtLocalTime(date, zone);
}
