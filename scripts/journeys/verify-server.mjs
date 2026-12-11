// What the server holds after a journey (PRD 25: screenshots alone cannot prove persistence). The runner reads the
// account's sessions and sets from the journey replay with the service key, and these pure checks return one line
// per problem; an empty list is a pass. Deleted rows are ignored, as the app ignores them.

/** The calendar date (YYYY-MM-DD) of an instant in a time zone. */
export function localDateOf(instant, timeZone) {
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
  return [...problems, ...setProblems(sets, session, ['8x60', '8x60', '8x20'])];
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
  const commits = proxyLog.filter((entry) => entry.operation?.kind === 'set.commit');
  const lost = commits.filter((entry) => entry.outcome === 'lost');
  if (!lost.length) problems.push('no set.commit reply was lost: the fault never happened');
  if (!proxyLog.some((entry) => entry.outcome === 'refused'))
    problems.push('the app was never offline: the kill-after-feedback part did not run offline');
  for (const { operation } of lost) {
    const at = proxyLog.indexOf(lost.find((entry) => entry.operation.id === operation.id));
    const replayed = proxyLog
      .slice(at + 1)
      .some((entry) => entry.operation?.id === operation.id && entry.outcome === 'passed');
    if (!replayed) problems.push(`the lost operation ${operation.id} was never replayed`);
    const rows = live.filter((row) => row.mutation_id === operation.id).length;
    if (rows !== 1)
      problems.push(`the lost operation ${operation.id} has ${rows} sets on the server, not 1`);
  }
  const sent = new Set(commits.map((entry) => entry.operation.id));
  for (const id of sent)
    if (!live.some((row) => row.mutation_id === id))
      problems.push(`the acknowledged set ${id} is not on the server`);
  return [...new Set(problems)];
}

/** Reads the account's sessions and sets from the replay with the service key. */
export async function readServer({ apiUrl, secretKey }, ownerId, send = globalThis.fetch) {
  if (!/^[0-9a-f-]{36}$/.test(ownerId)) throw new Error('owner id must be a uuid');
  const get = async (path) => {
    const response = await send(`${apiUrl}${path}`, {
      headers: { apikey: secretKey, Authorization: `Bearer ${secretKey}` },
    });
    if (!response.ok) throw new Error(`GET ${path.split('?')[0]} failed with ${response.status}`);
    return response.json();
  };
  const [sessions, sets] = await Promise.all([
    get(
      `/rest/v1/workout_sessions?owner_id=eq.${ownerId}&select=id,name,status,started_at,ended_at,local_date,timezone,deleted_at`,
    ),
    get(
      `/rest/v1/performed_sets?owner_id=eq.${ownerId}&select=id,session_id,mutation_id,reps,load_kg,deleted_at`,
    ),
  ]);
  return { sessions, sets };
}
