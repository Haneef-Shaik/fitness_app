/** The moments two zones are compared at: the first of each month, far enough apart to catch a change of clocks. */
const MONTHS_AHEAD = 24;

function wallClock(zone: string): (at: Date) => string {
  const format = new Intl.DateTimeFormat('en', {
    timeZone: zone,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
  });
  return (at) => format.format(at);
}

/**
 * True when two time-zone names keep the same time, today and over the next two years: "Asia/Calcutta" is the old name of
 * "Asia/Kolkata", and a phone may still report it. A name that is not a zone keeps no time at all.
 */
export function sameTimeZone(a: string, b: string, now: Date = new Date()): boolean {
  if (a === b) return true;
  try {
    const first = wallClock(a);
    const second = wallClock(b);
    return Array.from(
      { length: MONTHS_AHEAD },
      (_, month) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + month, 1, 12)),
    )
      .concat(now)
      .every((at) => first(at) === second(at));
  } catch {
    return false;
  }
}
