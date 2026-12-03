// DS-1 box 3 only: a synthetic member on the DISPOSABLE capture stack (hard-wired to 127.0.0.1:56321,
// project fitlog_ds1_capture_20261202). Never point it at the shared 55321 stack. Keys are arguments, never committed.
// usage: node capture-seed.mjs <publishable> <secret> <out.json>   (values from `supabase status -o json --workdir <copy>`)
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const API = 'http://127.0.0.1:56321';
const CONTAINER = 'supabase_db_fitlog_ds1_capture_20261202';
const [publishable, secret, outFile] = process.argv.slice(2);
if (!publishable || !secret || !outFile)
  throw new Error('usage: ds1-seed.mjs <publishable> <secret> <out.json>');

const email = `ds1-capture-${randomUUID()}@example.invalid`;
const password = 'Ds1' + randomUUID().replaceAll('-', ''); // alphanumeric: adb input text mangles punctuation
const created = await fetch(`${API}/auth/v1/admin/users`, {
  method: 'POST',
  headers: {
    apikey: secret,
    Authorization: `Bearer ${secret}`,
    'Content-Type': 'application/json',
  },
  body: JSON.stringify({ email, password, email_confirm: true }),
});
if (!created.ok) throw new Error('create user: ' + created.status + ' ' + (await created.text()));
const user = await created.json();
const login = await (
  await fetch(`${API}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: publishable, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  })
).json();
const onboard = await fetch(`${API}/rest/v1/rpc/complete_onboarding`, {
  method: 'POST',
  headers: {
    apikey: publishable,
    Authorization: `Bearer ${login.access_token}`,
    'Content-Type': 'application/json',
  },
  body: JSON.stringify({
    p_name: 'Arjun',
    p_dob: '1995-01-01',
    p_timezone: 'Asia/Kolkata',
    p_locale: 'en',
    p_terms: 'test-notice',
    p_privacy: 'test-notice',
  }),
});
if (!onboard.ok) throw new Error('onboarding: ' + onboard.status + ' ' + (await onboard.text()));

const psql = (sql) =>
  execFileSync(
    'docker',
    [
      'exec',
      '-i',
      CONTAINER,
      'psql',
      '-U',
      'postgres',
      '-d',
      'postgres',
      '-v',
      'ON_ERROR_STOP=1',
      '-At',
    ],
    { input: sql, encoding: 'utf8' },
  );
const rows = JSON.parse(
  psql(
    `select coalesce(json_agg(e order by e.name),'[]') from public.exercises e where e.owner_id is null and e.name in ('Barbell bench press','Overhead press','Dumbbell bench press','Dumbbell shoulder press','Cable triceps pressdown','Push-up');`,
  ).trim(),
);
if (rows.length !== 6) throw new Error('expected 6 catalogue exercises, got ' + rows.length);
const exercise = (e) => ({
  id: e.id,
  version: e.version,
  name: e.name,
  type: e.logging_type,
  loadBasis: e.load_basis,
  multiplier: e.multiplier,
  equipment: e.equipment,
  primaryMuscles: e.primary_muscles,
  secondaryMuscles: e.secondary_muscles,
  instructions: e.instructions,
  aliases: e.aliases,
  ownerId: e.owner_id,
  archived: e.archived,
});
const prescriptions = rows.map((e) => ({
  id: randomUUID(),
  exercise: exercise(e),
  sets: e.name === 'Push-up' ? 2 : 4,
  repsMin: 6,
  repsMax: 10,
  loadKg: null,
  durationSeconds: null,
  distanceMetres: null,
  restSeconds: 120,
  supersetId: null,
}));
const dayId = randomUUID();
const programmeId = randomUUID();
const days = [{ id: dayId, name: 'Push day', notes: '', exercises: prescriptions, weekdays: [3] }];
const q = (v) => `'${String(v).replaceAll("'", "''")}'`;
const uid = q(user.id);
// Week of Mon 30 Nov 2026 (capture date Wed 2 Dec 2026, Asia/Kolkata): two completed sessions, 96 g of a 140 g protein target today.
const sessions = ['2026-11-30', '2026-12-01']
  .map(
    (d) =>
      `insert into public.workout_sessions(id,owner_id,name,programme_id,day_id,started_at,ended_at,local_date,timezone,status,instances) values(${q(randomUUID())},${uid},'Push day',${q(programmeId)},${q(dayId)},'${d}T12:30:00Z','${d}T13:22:00Z','${d}','Asia/Kolkata','completed','[]');`,
  )
  .join('\n');
const meals = [
  ['Breakfast eggs', 'breakfast', 28],
  ['Chicken rice', 'lunch', 42],
  ['Paneer', 'snack', 26],
]
  .map(
    ([label, category, protein]) =>
      `insert into public.meal_items(id,owner_id,label,quantity,unit,kcal,protein,category,consumed_at,local_date,timezone,source) values(${q(randomUUID())},${uid},${q(label)},1,'serving',400,${protein},${q(category)},'2026-12-02T04:00:00Z','2026-12-02','Asia/Kolkata','manual');`,
  )
  .join('\n');
psql(`begin;
update public.profiles set weekly_goal=4 where id=${uid};
insert into public.programmes(id,owner_id,name,days,current) values(${q(programmeId)},${uid},'Push, pull, legs',${q(JSON.stringify(days))}::jsonb,true);
${sessions}
${meals}
insert into public.nutrition_targets(id,owner_id,effective_date,kcal,protein) values(${q(randomUUID())},${uid},'2026-11-01',2400,140);
insert into public.body_entries(id,owner_id,measured_at,local_date,timezone,weight_kg) values(${q(randomUUID())},${uid},'2026-12-02T02:00:00Z','2026-12-02','Asia/Kolkata',78.4);
commit;`);
writeFileSync(outFile, JSON.stringify({ email, password, id: user.id }), { mode: 0o600 });
console.log('Seeded a synthetic member on the disposable capture stack.');
