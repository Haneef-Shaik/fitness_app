// G19.app (AC08, AC13): the judgement of a check-in journey from what the gym's server holds afterwards. Pure, so its tests can feed it any state.

const COORDINATE_KEY = /^(lat|lng|lon|latitude|longitude|coords?|coordinates?|position|geo\w*)$/i;

/**
 * `want`: `count` (how many self visits the member must have; null for a timing run that makes many), `from` and `to` (epoch ms: the
 * journey's own window; the original time must fall inside it), `minDelayMs` (a check-in queued offline: it must have reached the gym at
 * least this long after the scan, with the scan's own time kept).
 * `read`: `visits` (the staff read `gym_visits_v1` of the member), `memberId`.
 * Returns the problems; none means the end state is right.
 */
export function judgeCheckin({ count, from, to, minDelayMs = 0 }, { visits, memberId }) {
  const problems = [];
  const mine = visits.filter((v) => v.memberId === memberId);
  const selfVisits = mine.filter((v) => v.source === 'self');
  if (count !== null && selfVisits.length !== count)
    problems.push(`the member has ${selfVisits.length} self check-in(s), expected ${count}`);
  if (mine.length !== selfVisits.length)
    problems.push('the member has a visit that is not a self check-in');
  for (const visit of selfVisits) {
    const tag = `visit ${String(visit.id).slice(0, 8)}`;
    const occurred = Date.parse(visit.occurredAt);
    const received = Date.parse(visit.receivedAt);
    if (!(occurred >= from && occurred <= to))
      problems.push(`${tag}: the original time is outside the journey (${visit.occurredAt})`);
    if (!(received >= occurred)) problems.push(`${tag}: it was received before it was scanned`);
    if (minDelayMs > 0 && !(received - occurred >= minDelayMs))
      problems.push(
        `${tag}: delivered ${received - occurred} ms after the scan, expected at least ${minDelayMs} (the time was not kept)`,
      );
    // The app measures nothing about where a person is: a check-in is never verified by a band, and the band is unknown.
    if (visit.verification !== 'unverified')
      problems.push(`${tag}: verification is ${visit.verification}, expected unverified`);
    if (visit.locationBand !== null && visit.locationBand !== 'unknown')
      problems.push(`${tag}: the location band is ${visit.locationBand}`);
    for (const key of Object.keys(visit))
      if (COORDINATE_KEY.test(key)) problems.push(`${tag}: the server holds a ${key} field`);
  }
  return problems;
}
