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
  const [sessions, sets, occurrences, bodyEntries, goals, mealItems, profiles, exercises, foods] =
    await Promise.all([
      get(
        `/rest/v1/workout_sessions?owner_id=eq.${ownerId}&select=id,name,status,started_at,ended_at,local_date,timezone,deleted_at,occurrence_id,revision,instances`,
      ),
      get(
        `/rest/v1/performed_sets?owner_id=eq.${ownerId}&select=id,session_id,instance_id,mutation_id,reps,load_kg,set_type,deleted_at`,
      ),
      get(
        `/rest/v1/schedule_occurrences?owner_id=eq.${ownerId}&select=id,local_date,status,session_id,revision&order=local_date`,
      ),
      get(
        `/rest/v1/body_entries?owner_id=eq.${ownerId}&select=id,measured_at,local_date,timezone,weight_kg,deleted_at,revision&order=measured_at`,
      ),
      get(
        `/rest/v1/goals?owner_id=eq.${ownerId}&select=id,name,goal_type,metric,baseline,target,status,start_date,deadline`,
      ),
      get(
        `/rest/v1/meal_items?owner_id=eq.${ownerId}&select=id,label,kcal,protein,category,local_date,source,deleted_at,food_id,food_version&order=consumed_at`,
      ),
      get(`/rest/v1/profiles?id=eq.${ownerId}&select=id,weight_unit,length_unit,timezone`),
      get(
        `/rest/v1/exercises?owner_id=eq.${ownerId}&select=id,version,name,multiplier&order=version`,
      ),
      get(`/rest/v1/foods?owner_id=eq.${ownerId}&select=id,version,name,nutrients,source`),
    ]);
  return { sessions, sets, occurrences, bodyEntries, goals, mealItems, profiles, exercises, foods };
}

const HOUR = 3_600_000;
/** The operations the app sent for one entity that the server accepted (2xx, passed through the proxy). */
const accepted = (proxyLog, entityId, kinds) =>
  proxyLog.filter(
    (entry) =>
      entry.operation?.entityId === entityId &&
      kinds.test(entry.operation.kind) &&
      entry.outcome === 'passed' &&
      entry.status >= 200 &&
      entry.status < 300,
  );

/**
 * AC02, AC03, AC17 (member scenarios, training). Seeded: an old "Chest day" (10 x 50 and the strongest set 5 x 100), the AC03 session
 * (40 x 10 warm-up and three 80 x 8) and a draft (5 x 60). The phone removed the old session's strongest set. The set is deleted but
 * kept, the session's start and end did not move, and the other two workouts are exactly as seeded.
 */
export function checkTraining({ sessions, sets, proxyLog }) {
  const live = alive(sessions);
  if (live.length !== 3) return [`expected three workouts, found ${live.length}`];
  const byStart = [...live].sort((a, b) => a.started_at.localeCompare(b.started_at));
  const [old, ac03, draft] = byStart;
  const problems = [];
  for (const [label, row, status] of [
    ['old', old, 'completed'],
    ['AC03', ac03, 'completed'],
    ['draft', draft, 'in_progress'],
  ])
    if (row.status !== status)
      problems.push(`the ${label} workout is ${row.status}, not ${status}`);
  for (const row of live)
    if (row.local_date !== localDateOf(row.started_at, row.timezone))
      problems.push(`workout ${row.id} is not on its start-local date`);
  if (Date.parse(old.ended_at) - Date.parse(old.started_at) !== HOUR)
    problems.push('the old workout start and end moved: an edit must keep its times');
  const of = (session) => alive(sets).filter((row) => row.session_id === session.id);
  const shapes = (rows) =>
    rows.map((row) => `${shape(row)}${row.set_type === 'warmup' ? 'w' : ''}`);
  if (!sameMultiset(shapes(of(old)), ['10x50']))
    problems.push(`the old workout should keep only 10x50, found ${shapes(of(old)).join(', ')}`);
  const strongest = sets.filter((row) => row.session_id === old.id && shape(row) === '5x100');
  if (strongest.length !== 1 || !strongest[0].deleted_at)
    problems.push(
      'the strongest set 5x100 should be deleted (kept as history), not erased or live',
    );
  if (!sameMultiset(shapes(of(ac03)), ['10x40w', '8x80', '8x80', '8x80']))
    problems.push(`the AC03 workout changed: ${shapes(of(ac03)).join(', ')}`);
  if (!sameMultiset(shapes(of(draft)), ['5x60']))
    problems.push(`the draft changed: ${shapes(of(draft)).join(', ')}`);
  if (!accepted(proxyLog, old.id, /^(session|set)\./).length)
    problems.push('the app never sent an accepted edit for the old workout');
  return problems;
}

/**
 * AC15 (QA-3.rest). Seeded: a custom exercise "Journey cable press" used by a finished workout (10 x 30 kg), and a custom food "Journey oats"
 * (120 kcal per 100 g) logged as 100 g. The phone renamed the exercise and raised the food to 200 kcal: each is a new version 2, while the old
 * workout still holds the exercise as it was (name, version 1, its set), and the meal still holds 120 kcal from food version 1.
 */
export function checkSnapshots({ sessions, sets, exercises, foods, mealItems }) {
  const problems = [];
  const live = alive(sessions);
  if (live.length !== 1) return [`expected one workout, found ${live.length}`];
  const versions = (rows) => rows.map((row) => row.version).sort((a, b) => a - b);
  if (!versions(exercises).includes(2))
    problems.push('the edited exercise was not saved as version 2');
  else if (exercises.find((row) => row.version === 2).name === exercises[0].name)
    problems.push('exercise version 2 still has the old name');
  if (!versions(foods).includes(2)) problems.push('the edited food was not saved as version 2');
  else if (foods.find((row) => row.version === 2)?.nutrients?.kcal !== 200)
    problems.push('food version 2 does not hold the new 200 kcal');
  const held = live[0].instances?.[0]?.exercise;
  const first = exercises.find((row) => row.version === 1);
  if (!held || held.version !== 1 || held.name !== first?.name)
    problems.push(
      `the old workout's exercise changed: it holds ${JSON.stringify(held?.name)} version ${held?.version}`,
    );
  if (!sameMultiset(alive(sets).map(shape), ['10x30']))
    problems.push(
      `the old workout's set should be 10x30, found ${alive(sets).map(shape).join(', ')}`,
    );
  const meals = alive(mealItems);
  if (meals.length !== 1) problems.push(`expected one meal, found ${meals.length}`);
  else if (meals[0].kcal !== 120 || meals[0].food_version !== 1)
    problems.push(
      `the logged meal should keep 120 kcal from food version 1, found ${meals[0].kcal} from ${meals[0].food_version}`,
    );
  return problems;
}

/** AC31 (QA-3.rest): with notifications denied the member still logged a set (5 x 60 kg) and a 400 kcal quick meal, each once. */
export function checkPermissions({ sessions, sets, mealItems }) {
  const live = alive(sessions);
  const problems = [];
  if (live.length !== 1) problems.push(`expected one workout, found ${live.length}`);
  if (!sameMultiset(alive(sets).map(shape), ['5x60']))
    problems.push(`expected one 5x60 set, found ${alive(sets).map(shape).join(', ') || 'none'}`);
  const meals = alive(mealItems).filter((row) => row.kcal === 400);
  if (meals.length !== 1 || alive(mealItems).length !== 1)
    problems.push(`expected exactly one 400 kcal meal, found ${alive(mealItems).length} meals`);
  return problems;
}

/**
 * AC29 on two devices. The oldest workout holds 10 x 50 and 5 x 100. The phone, offline, removed the 5 x 100; the second client, online, changed
 * it to 6 x 100; then the phone reconnected and the member chose in the Sync centre. `choice` 'server' (Keep server): the second client's
 * 6 x 100 stays live. 'correction' (Apply as correction): the phone's removal is applied on top, so that set is deleted (kept as history).
 * Either way the 10 x 50 stays and the other two workouts are as seeded: nothing is silently overwritten and nothing else moves.
 */
export function checkConflict({ sessions, sets, choice }) {
  if (!['server', 'correction'].includes(choice))
    throw new Error('the choice is server or correction');
  const live = alive(sessions);
  if (live.length !== 3) return [`expected three workouts, found ${live.length}`];
  const [old, ac03, draft] = [...live].sort((a, b) => a.started_at.localeCompare(b.started_at));
  const problems = [];
  const of = (session) => sets.filter((row) => row.session_id === session.id);
  const shapes = (rows) =>
    rows.map((row) => `${shape(row)}${row.set_type === 'warmup' ? 'w' : ''}`);
  if (
    !sameMultiset(
      shapes(alive(of(old))).filter((x) => x === '10x50'),
      ['10x50'],
    )
  )
    problems.push('the 10x50 set of the old workout is missing or doubled');
  const strongest = of(old).filter((row) => row.load_kg !== null && Number(row.load_kg) === 100);
  if (strongest.length !== 1)
    problems.push(`expected one 100 kg set in the old workout, found ${strongest.length}`);
  else if (shape(strongest[0]) !== '6x100')
    problems.push(
      `the second client's edit (6 x 100) was overwritten: the set is ${shape(strongest[0])}`,
    );
  else if (choice === 'server' && strongest[0].deleted_at)
    problems.push('the member kept the server version, but the set is deleted');
  else if (choice === 'correction' && !strongest[0].deleted_at)
    problems.push('the member applied the correction, but the set is still live');
  if (!sameMultiset(shapes(alive(of(ac03))), ['10x40w', '8x80', '8x80', '8x80']))
    problems.push(`the AC03 workout changed: ${shapes(alive(of(ac03))).join(', ')}`);
  if (!sameMultiset(shapes(alive(of(draft))), ['5x60']))
    problems.push(`the draft changed: ${shapes(alive(of(draft))).join(', ')}`);
  return problems;
}

/**
 * AC05, AC16, AC19, AC42 (member scenarios, body and goals). Seeded: weights 80, 80.6 (same day), 79 and 78. The phone deleted the 78
 * from its edit screen and changed the weight unit to pounds. The entry is deleted but kept, the others hold their kilograms and
 * dates, both goals still exist, the unit is pounds and nothing converted what is stored.
 */
export function checkBody({ bodyEntries, goals, profiles, proxyLog }) {
  const problems = [];
  const weights = bodyEntries.map((row) => `${Number(row.weight_kg)}${row.deleted_at ? 'x' : ''}`);
  if (!sameMultiset(weights, ['80', '80.6', '79', '78x']))
    problems.push(`expected weights 80, 80.6, 79 and a deleted 78, found ${weights.join(', ')}`);
  for (const row of bodyEntries)
    if (row.local_date !== localDateOf(row.measured_at, row.timezone))
      problems.push(`entry ${row.id} is not on its measured-local date`);
  const [first, second] = bodyEntries.filter((row) => [80, 80.6].includes(Number(row.weight_kg)));
  if (!first || !second || first.local_date !== second.local_date)
    problems.push('the two weights of one day should still share their date');
  if (
    !sameMultiset(
      goals.map((g) => g.name),
      ['Cut to 75', 'Bench strength'],
    )
  )
    problems.push(`expected the two seeded goals, found ${goals.map((g) => g.name).join(', ')}`);
  if (goals.some((g) => g.status !== 'active')) problems.push('a goal changed status');
  const weight = goals.find((g) => g.metric === 'weight');
  if (weight && (Number(weight.baseline) !== 80 || Number(weight.target) !== 75))
    problems.push('the weight goal baseline or target moved');
  if (profiles[0]?.weight_unit !== 'lb')
    problems.push(`the weight unit is ${profiles[0]?.weight_unit}, expected lb`);
  const deleted = bodyEntries.find((row) => row.deleted_at);
  if (deleted && !accepted(proxyLog, deleted.id, /^body\.delete$/).length)
    problems.push('the app never sent an accepted body.delete');
  return problems;
}

/**
 * AC04 (manual meal), AC18 (member scenarios, food). Seeded: "Journey toast" 500 kcal with no protein stated and "Journey dal" 300 kcal
 * 20 g protein. The phone added a quick add of 2,000 kcal. A macro nobody stated stays null on the server (unknown, not zero), and the
 * manual meal was sent once and stored once.
 */
export function checkFood({ mealItems, proxyLog }) {
  const live = alive(mealItems);
  const problems = [];
  const shapeOf = (row) =>
    `${Number(row.kcal)}/${row.protein === null ? 'null' : Number(row.protein)}`;
  if (!sameMultiset(live.map(shapeOf), ['500/null', '300/20', '2000/null']))
    problems.push(
      `expected meals 500/null, 300/20 and 2000/null (kcal/protein), found ${live.map(shapeOf).join(', ') || 'none'}`,
    );
  const manual = live.find((row) => Number(row.kcal) === 2000);
  if (manual) {
    const sent = proxyLog.filter(
      (entry) => entry.operation?.kind === 'meal.log' && entry.operation.entityId === manual.id,
    );
    if (accepted(proxyLog, manual.id, /^meal\.log$/).length < 1)
      problems.push('the app never sent an accepted meal.log for the manual meal');
    if (new Set(sent.map((entry) => entry.operation.id)).size !== 1)
      problems.push('the manual meal was sent under more than one operation id');
  }
  return problems;
}

/**
 * AP-7: a scanned product and a typed-in one. Each became one food of the member's own, carrying its barcode (and, for the
 * scanned one, the database's licence), and each was logged as one confirmed item through food.save and meal.log.
 */
export function checkBarcode({ foods, mealItems, proxyLog }) {
  const problems = [];
  const live = alive(mealItems);
  for (const [barcode, credit] of [
    ['8901262010320', 'Open Food Facts (ODbL)'],
    ['2000000000008', 'Pack label'],
  ]) {
    const made = foods.filter((food) => food.source?.includes(`barcode ${barcode}`));
    if (made.length !== 1) {
      problems.push(`expected one food for barcode ${barcode}, found ${made.length}`);
      continue;
    }
    const [food] = made;
    if (!food.source.startsWith(credit))
      problems.push(`the food for barcode ${barcode} does not say it came from ${credit}`);
    const logged = live.filter((row) => row.food_id === food.id);
    if (logged.length !== 1) {
      problems.push(`expected one meal of the food for barcode ${barcode}, found ${logged.length}`);
      continue;
    }
    const [item] = logged;
    if (!(Number(item.kcal) > 0)) problems.push(`the meal for barcode ${barcode} has no calories`);
    for (const [kind, entity] of [
      ['food.save', food.id],
      ['meal.log', item.id],
    ])
      if (accepted(proxyLog, entity, new RegExp(`^${kind.replace('.', '\\.')}$`)).length < 1)
        problems.push(`the app never sent an accepted ${kind} for barcode ${barcode}`);
  }
  return problems;
}

/**
 * D17 (QA-3): a set logged offline, the account disabled before it synced, the app relaunched online. The refused session must park the
 * set, not send it: no set operation reaches the server between the account being disabled and re-enabled; after the member signs in
 * again the parked set is restored and delivered, and the account holds exactly two sets (the synced one and the parked one), each
 * once, with their own mutation ids.
 */
export function checkD17({ sessions, sets, proxyLog, actions }) {
  const problems = [];
  const disabledAt = actions.find((a) => a.action === 'account disabled')?.at;
  const activeAt = actions.find((a) => a.action === 'account active')?.at;
  if (!disabledAt || !activeAt) return ['the journey never disabled and re-enabled the account'];
  const { session, problems: sessionProblems } = oneSession(sessions, { status: 'in_progress' });
  problems.push(...sessionProblems);
  const live = alive(sets);
  problems.push(...setProblems(sets, session, ['5x60', '5x60']));
  const commits = proxyLog.filter((entry) => entry.operation?.kind === 'set.commit');
  const during = commits.filter((entry) => entry.at > disabledAt && entry.at < activeAt);
  if (during.length)
    problems.push(
      `${during.length} set operation(s) were sent while the account was disabled: a refused session must park them`,
    );
  const firstOk = (id) =>
    commits.find(
      (entry) => entry.operation.id === id && entry.outcome === 'passed' && succeeded(entry),
    );
  const late = live.filter((row) => {
    const first = firstOk(row.mutation_id);
    return first && first.at > activeAt;
  });
  if (late.length !== 1)
    problems.push(
      `exactly one set must first reach the server after the account is re-enabled (the parked one), ${late.length} did`,
    );
  const early = live.filter((row) => {
    const first = firstOk(row.mutation_id);
    return first && first.at < disabledAt;
  });
  if (early.length !== 1)
    problems.push(`exactly one set must have synced before the disable, ${early.length} did`);
  for (const row of live) {
    const sent = commits.filter(
      (entry) => entry.operation.id === row.mutation_id && succeeded(entry),
    ).length;
    if (sent < 1) problems.push(`the set ${row.mutation_id} never had an accepted operation`);
  }
  return [...new Set(problems)];
}

/**
 * AC29, the member part (QA-3): a set was logged offline and left in the queue, signing out was refused, the queue drained once back
 * online, then a second member signed in on the same phone. The first account holds exactly its two sets, once each; the second holds
 * nothing at all; and every set operation the app sent is one of the first member's two (none was sent as, or copied to, anyone else).
 */
export function checkSwitchUser({ server, other, proxyLog }) {
  const { session, problems } = oneSession(server.sessions, { status: 'in_progress' });
  problems.push(...setProblems(server.sets, session, ['5x60', '5x60']));
  const mine = new Set(alive(server.sets).map((row) => row.mutation_id));
  const foreign = proxyLog.filter(
    (entry) => entry.operation?.kind === 'set.commit' && !mine.has(entry.operation.id),
  );
  if (foreign.length)
    problems.push(
      `${foreign.length} set operation(s) were sent that are not the first member's two`,
    );
  for (const [name, rows] of Object.entries({
    sessions: alive(other.sessions),
    sets: alive(other.sets),
    'body entries': alive(other.bodyEntries ?? []),
    meals: alive(other.mealItems ?? []),
  }))
    if (rows.length) problems.push(`the second member holds ${rows.length} ${name}, expected none`);
  return [...new Set(problems)];
}

/** AC31 at 200% text: the one set logged on the large-text build reached the account once, as typed (5 x 60), in an open workout. */
export function checkLargeText({ sessions, sets }) {
  const { session, problems } = oneSession(sessions, { status: 'in_progress' });
  problems.push(...setProblems(sets, session, ['5x60']));
  return problems;
}
