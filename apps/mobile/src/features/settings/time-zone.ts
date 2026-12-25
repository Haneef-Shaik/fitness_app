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

/** The words of zone names that are not simply capitalised, as the time-zone database writes them. */
const ODD_WORDS: ReadonlyMap<string, string> = new Map(
  [
    ...['ACT', 'CET', 'CHAT', 'CST6CDT', 'EET', 'EST', 'EST5EDT', 'GB', 'GMT', 'GMT0', 'HST', 'IN'],
    ...['LHI', 'MET', 'MST', 'MST7MDT', 'NSW', 'NZ', 'PRC', 'PST8PDT', 'ROC', 'ROK', 'SU', 'UCT'],
    ...['US', 'UTC', 'WET', 'au', 'es', 'of', 'BajaNorte', 'BajaSur', 'ComodRivadavia'],
    ...['DeNoronha', 'DumontDUrville', 'EasterIsland', 'McMurdo'],
  ].map((word) => [word.toLowerCase(), word]),
);
const capitalised = (word: string) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();

function isTimeZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

/**
 * The time zone a member typed, in the case the server knows it by; null when it is not one. The case is put right here and not
 * read back from the engine, which may answer with an older name (Asia/Calcutta for Asia/Kolkata) or with the text as typed.
 */
export function zoneNameFrom(typed: string): string | null {
  const text = typed.trim();
  // An engine also takes an offset such as "+05:30", which is not the name of a zone.
  if (!/^[a-z]/i.test(text)) return null;
  const name = text.replace(
    /[a-z][a-z0-9]*/gi,
    (word) => ODD_WORDS.get(word.toLowerCase()) ?? capitalised(word),
  );
  return isTimeZone(name) ? name : null;
}
