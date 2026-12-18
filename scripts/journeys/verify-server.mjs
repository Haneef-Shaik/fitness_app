// What the server holds after a journey (PRD 25: screenshots alone cannot prove persistence). The runner reads the
// account's sessions and sets from the journey replay with the service key, and these pure checks return one line
// per problem; an empty list is a pass. Deleted rows are ignored, as the app ignores them.

import { JOURNEY_API_URL } from './config.mjs';

/** The calendar date (YYYY-MM-DD) of an instant in a time zone. A missing zone throws, never the host's zone. */
export function localDateOf(instant, timeZone) {
  if (typeof timeZone !== 'string' || !timeZone) throw new Error('a time zone is required');
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(instant));
  const part = (type) => parts.find((p) => p.type === type)?.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}

const alive = (rows) => rows.filter((row) => !row.deleted_at);
const shape = (row) => `${row.reps}x${Number(row.load_kg)}`;
const sameMultiset = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());

function oneSession(sessions, { name, status }) {
  const live = alive(sessions);
  if (live.length !== 1)
    return { problems: [`expected exactly one session, found ${live.length}`] };
  const [session] = live;
  const problems = [];
  if (session.status !== status)
    problems.push(`the session is ${session.status}, expected ${status}`);
  if (name && session.name !== name)
    problems.push(`the session is named ${JSON.stringify(session.name)}, expected "${name}"`);
  const expectedDate = localDateOf(session.started_at, session.timezone);
  if (session.local_date !== expectedDate)
    problems.push(
      `the session's local date is ${session.local_date}, not its start-local date ${expectedDate}`,
    );
  return { session, problems };
}

function setProblems(sets, session, expected) {
  const live = alive(sets);
  const problems = [];
  const ids = live.map((row) => row.mutation_id);
  if (new Set(ids).size !== ids.length) problems.push('two sets share a mutation id');
  if (session && live.some((row) => row.session_id !== session.id))
    problems.push('a set belongs to another session');
  if (!sameMultiset(live.map(shape), expected))
    problems.push(
      `expected sets ${expected.join(', ')}, found ${live.map(shape).join(', ') || 'none'}`,
    );
  return problems;
}

/** AC01: one completed "Chest day" on its start-local date with exactly the three logged sets, nothing invented. */
export function checkAc01({ sessions, sets }) {
  const { session, problems } = oneSession(sessions, { name: 'Chest day', status: 'completed' });
  problems.push(...setProblems(sets, session, ['8x60', '8x60', '8x20']));
  // Per exercise: two sets at 60 kg on the first, one at 20 kg on the second (none moved between exercises).
  const byExercise = Object.values(
    Object.groupBy(alive(sets), (row) => row.instance_id ?? 'none'),
  ).map((rows) => rows.map(shape).sort().join('+'));
  if (!sameMultiset(byExercise, ['8x60+8x60', '8x20']))
    problems.push(`expected 8x60+8x60 and 8x20 on two exercises, found ${byExercise.join(' / ')}`);
  return problems;
}

/**
 * AC14: the double tap made one set, the lost reply's operation was replayed, the set logged offline and killed right
 * after its feedback arrived once, and nothing was duplicated: exactly two sets, each acknowledged operation once.
 */
export function checkAc14({ sessions, sets, proxyLog, expectedSets = 2 }) {
  const { session, problems } = oneSession(sessions, { status: 'in_progress' });
  const live = alive(sets);
  if (live.length !== expectedSets)
    problems.push(`expected exactly ${expectedSets} sets, found ${live.length}`);
  problems.push(
    ...setProblems(sets, session, Array(live.length).fill('5x60')).map((p) =>
      /^expected sets/.test(p) ? `every set should be 5 reps at 60 kg: ${p}` : p,
    ),
  );
  problems.push(...faultProblems(proxyLog, live));
  return [...new Set(problems)];
}

const succeeded = (entry) => entry.status >= 200 && entry.status < 300;
const firstIndex = (log, id) => log.findIndex((entry) => entry.operation?.id === id);

/**
 * What the proxy log must show for AC14 to count: a set.commit the server committed (2xx) whose reply was lost, then
 * replayed with a 2xx; an offline period; exactly one operation from the double tap before it; exactly one new
 * operation (the set logged offline and killed) first seen after it and delivered later; and every operation sent
 * on the server exactly once.
 */
export function faultProblems(proxyLog, live) {
  const problems = [];
  const commits = proxyLog.filter((entry) => entry.operation?.kind === 'set.commit');
  const lost = commits.filter((entry) => entry.outcome === 'lost' && succeeded(entry));
  if (!lost.length)
    problems.push(
      'no set.commit reply was lost after the server committed it: the fault never happened',
    );
  const offlineAt = proxyLog.findIndex((entry) => entry.outcome === 'refused');
  if (offlineAt < 0)
    problems.push('the app was never offline: the kill-after-feedback part did not run offline');
  const ids = [...new Set(commits.map((entry) => entry.operation.id))];
  const before = ids.filter((id) => offlineAt < 0 || firstIndex(proxyLog, id) < offlineAt);
  if (before.length !== 1)
    problems.push(`the double tap must send exactly one set operation, it sent ${before.length}`);
  const after = offlineAt < 0 ? [] : ids.filter((id) => firstIndex(proxyLog, id) > offlineAt);
  if (after.length !== 1)
    problems.push(`exactly one set must be logged offline, ${after.length} were sent after it`);
  const deliveredFrom = (id, from) =>
    proxyLog
      .slice(from)
      .some(
        (entry) => entry.operation?.id === id && entry.outcome === 'passed' && succeeded(entry),
      );
  // A lost operation must be delivered after its loss; the offline one at any point from its first send.
  const checks = [
    ...lost.map((entry) => [entry.operation.id, proxyLog.indexOf(entry) + 1]),
    ...after.map((id) => [id, firstIndex(proxyLog, id)]),
  ];
  for (const id of new Set(
    checks.filter(([id, from]) => !deliveredFrom(id, from)).map(([id]) => id),
  ))
    problems.push(`the operation ${id} was never replayed with a 2xx answer`);
  for (const id of ids) {
    const rows = live.filter((row) => row.mutation_id === id).length;
    if (rows !== 1)
      problems.push(`the acknowledged set ${id} has ${rows} rows on the server, not 1`);
  }
  return problems;
}

/**
 * AC38 (relink half, PRD 6.3): the workout that counted toward the later planned day now counts toward the free earlier one the member
 * picked on the phone; the later day went back to Missed (it is past); the workout's own date and time did not move; and the move was
 * sent by the app as exactly one session.relink that the server accepted.
 */
export function checkAc38({ sessions, occurrences, proxyLog }) {
  const live = alive(sessions);
  const problems = [];
  if (live.length !== 1) return [`expected exactly one workout, found ${live.length}`];
  const [session] = live;
  if (session.status !== 'completed')
    problems.push(`the workout is ${session.status}, expected completed`);
  if (occurrences.length !== 2)
    return [...problems, `expected exactly two planned days, found ${occurrences.length}`];
  const [earlier, later] = [...occurrences].sort((a, b) =>
    a.local_date.localeCompare(b.local_date),
  );
  if (session.occurrence_id !== earlier.id)
    problems.push(
      `the workout counts toward ${session.occurrence_id}, not the earlier day ${earlier.local_date}`,
    );
  if (earlier.status !== 'completed' || earlier.session_id !== session.id)
    problems.push(
      `the earlier day is ${earlier.status} with session ${earlier.session_id}, expected completed by the workout`,
    );
  if (later.status !== 'missed' || later.session_id !== null)
    problems.push(
      `the later day is ${later.status} with session ${later.session_id}, expected missed and free`,
    );
  if (session.local_date !== later.local_date)
    problems.push(
      `the workout's date moved to ${session.local_date}; a relink never changes it (${later.local_date})`,
    );
  const sent = proxyLog.filter(
    (entry) =>
      entry.operation?.kind === 'session.relink' && entry.operation.entityId === session.id,
  );
  const accepted = sent.filter(
    (entry) => entry.outcome === 'passed' && entry.status >= 200 && entry.status < 300,
  );
  if (accepted.length !== 1)
    problems.push(
      `the app should send one accepted session.relink, it sent ${sent.length} and ${accepted.length} were accepted`,
    );
  return problems;
}

/** Reads the account's sessions, sets and planned days from the replay with the service key. */
export async function readServer({ apiUrl, secretKey }, ownerId, send = globalThis.fetch) {
  if (apiUrl !== JOURNEY_API_URL) throw new Error(`Reading only from ${JOURNEY_API_URL}; refusing`);
  if (!/^[0-9a-f-]{36}$/.test(ownerId)) throw new Error('owner id must be a uuid');
  const get = async (path) => {
    const response = await send(`${apiUrl}${path}`, {
      headers: { apikey: secretKey, Authorization: `Bearer ${secretKey}` },
    });
    if (!response.ok) throw new Error(`GET ${path.split('?')[0]} failed with ${response.status}`);
    return response.json();
  };
  const [sessions, sets, occurrences] = await Promise.all([
    get(
      `/rest/v1/workout_sessions?owner_id=eq.${ownerId}&select=id,name,status,started_at,ended_at,local_date,timezone,deleted_at,occurrence_id,revision`,
    ),
    get(
      `/rest/v1/performed_sets?owner_id=eq.${ownerId}&select=id,session_id,instance_id,mutation_id,reps,load_kg,deleted_at`,
    ),
    get(
      `/rest/v1/schedule_occurrences?owner_id=eq.${ownerId}&select=id,local_date,status,session_id,revision&order=local_date`,
    ),
  ]);
  return { sessions, sets, occurrences };
}
