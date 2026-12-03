// TS-vs-SQL local-day sweep (MB-1 box 4). Read-only. Usage: node --import tsx docs/evidence/MB-1/local-day-sweep.mjs <repo> <db container>
// Finds every UTC-offset transition 1900-2030 in every zone both ICU and Postgres know, takes the local dates on each side
// of it and their neighbours, and compares localDayRange (TS) with private.local_day_bounds (SQL) for each. A mismatch is
// classed as tz-database skew when ICU and Postgres disagree on the zone's offset at either side of the day.
import { execFileSync } from 'node:child_process';
const [repo, container] = process.argv.slice(2);
const { localDayRange } = await import(`${repo}/packages/domain/src/dates.ts`);
const { localDateAt, addDays } = await import(`${repo}/packages/domain/src/calculations.ts`);
const psql = (sql) =>
  execFileSync(
    'docker',
    [
      'exec',
      '-i',
      container,
      'psql',
      '-U',
      'postgres',
      '-X',
      '-q',
      '-At',
      '-F',
      '|',
      '-v',
      'ON_ERROR_STOP=1',
    ],
    { input: sql, maxBuffer: 1 << 30 },
  ).toString();

const pgZones = new Set(psql('select name from pg_timezone_names;').split('\n').filter(Boolean));
const zones = Intl.supportedValuesOf('timeZone').filter((z) => pgZones.has(z));
const fmt = new Map();
const offsetAt = (t, zone) => {
  let f = fmt.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-CA', {
      timeZone: zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
    fmt.set(zone, f);
  }
  const p = Object.fromEntries(f.formatToParts(t).map((v) => [v.type, v.value]));
  return (
    Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}Z`) -
    Math.floor(t / 1000) * 1000
  );
};
const FROM = Date.UTC(1900, 0, 1),
  TO = Date.UTC(2031, 0, 1),
  STEP = 2 * 86_400_000;
const pairs = new Map();
let transitions = 0;
for (const zone of zones) {
  let prev = offsetAt(FROM, zone);
  for (let t = FROM + STEP; t <= TO; t += STEP) {
    const now = offsetAt(t, zone);
    if (now === prev) continue;
    let lo = t - STEP,
      hi = t; // offset(lo) = prev, offset(hi) = now
    while (hi - lo > 1000) {
      const mid = lo + Math.floor((hi - lo) / 2000) * 1000;
      if (offsetAt(mid, zone) === prev) lo = mid;
      else hi = mid;
    }
    transitions++;
    for (const d of new Set([
      localDateAt(new Date(hi - 1000), zone),
      localDateAt(new Date(hi), zone),
    ]))
      for (const k of [-1, 0, 1]) {
        const day = addDays(d, k);
        if (day >= '1900-01-02' && day <= '2030-12-30') pairs.set(`${zone}|${day}`, [zone, day]);
      }
    prev = now;
  }
}
// Postgres-side transitions: a grid step where Postgres's offset changes and ICU's does not change the same way (a rule
// only one tz database has) adds the dates around that step, so transitions either side knows are compared.
const steps = Math.floor((TO - FROM) / STEP);
let pgOnly = 0;
const pgChanges = psql(
  `select z, i, prev, now from (select z, i, off as now, lag(off) over (partition by z order by i) as prev from (values ${zones.map((z) => `('${z}')`).join(',')}) zs(z), generate_series(0, ${steps}) i, lateral (select to_timestamp(${FROM / 1000} + i * ${STEP / 1000}::bigint) as t) g, lateral (select extract(epoch from ((t at time zone z) - (t at time zone 'UTC')))::bigint as off) o) x where prev is not null and prev <> now;`,
)
  .split('\n')
  .filter(Boolean)
  .map((l) => l.split('|'));
for (const [zone, i, prev, now] of pgChanges) {
  const t1 = FROM + Number(i) * STEP,
    t0 = t1 - STEP;
  if (offsetAt(t0, zone) / 1000 === Number(prev) && offsetAt(t1, zone) / 1000 === Number(now))
    continue;
  pgOnly++;
  const first = new Date(t0).toISOString().slice(0, 10),
    last = new Date(t1).toISOString().slice(0, 10);
  for (let day = addDays(first, -2); day <= addDays(last, 2); day = addDays(day, 1))
    if (day >= '1900-01-02' && day <= '2030-12-30') pairs.set(`${zone}|${day}`, [zone, day]);
}
const list = [...pairs.values()];
const ts = list.map(([zone, day]) => {
  try {
    const r = localDayRange(day, zone);
    return `${Date.parse(r.start) / 1000}|${Date.parse(r.end) / 1000}`;
  } catch (e) {
    return /never happened/.test(e.message) ? 'refused' : `error ${e.message}`;
  }
});
const values = list.map(([z, d], i) => `(${i},'${z}','${d}')`).join(',\n');
const sqlOut =
  psql(`create function pg_temp.b(d date, z text) returns text language plpgsql as $$ declare r tstzrange; begin r := private.local_day_bounds(d, z); return extract(epoch from lower(r))::bigint || '|' || extract(epoch from upper(r))::bigint; exception when sqlstate '22023' then return 'refused'; end $$;
select i, pg_temp.b(d::date, z) from (values ${values}) v(i, z, d) order by i;`);
const sql = new Map(
  sqlOut
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const parts = line.split('|');
      return [Number(parts[0]), parts.slice(1).join('|')];
    }),
);
// Postgres offsets for skew classification: offset at the TS and SQL bounds, in seconds.
const mismatches = [];
list.forEach(([zone, day], i) => {
  if (ts[i] !== sql.get(i)) mismatches.push({ zone, day, ts: ts[i], sql: sql.get(i) });
});
let skew = [],
  real = [];
if (mismatches.length) {
  const probes = mismatches.flatMap((m, j) =>
    [m.ts, m.sql]
      .flatMap((b) => (b.includes('|') ? b.split('|') : []))
      .map((s) => `(${j},'${m.zone}',${s})`),
  );
  const pgOff = psql(
    `select j, s, extract(epoch from ((to_timestamp(s) at time zone z) - (to_timestamp(s) at time zone 'UTC')))::bigint from (values ${probes.join(',')}) v(j, z, s);`,
  )
    .split('\n')
    .filter(Boolean)
    .map((l) => l.split('|').map(Number));
  const disagree = new Set(
    pgOff
      .filter(([j, s, off]) => offsetAt(s * 1000, mismatches[j].zone) / 1000 !== off)
      .map(([j]) => j),
  );
  mismatches.forEach((m, j) => (disagree.has(j) ? skew : real).push(m));
}
const show = (m) => `${m.zone} ${m.day}: TS ${m.ts} SQL ${m.sql}`;
console.log(
  `zones ${zones.length} (ICU ∩ Postgres), transitions ${transitions} (ICU) + ${pgOnly} grid steps where only Postgres changes offset, days compared ${list.length} (each non-24-hour day, the days either side of each transition, and their neighbours), 1900-2030`,
);
console.log(
  `ICU (Node ${process.versions.node}, ICU ${process.versions.icu}, tz ${process.versions.tz}); Postgres: ${psql('show server_version;').trim()}`,
);
console.log(
  `mismatches: ${mismatches.length}; tz-database skew (ICU and Postgres disagree on the offset): ${skew.length}; other: ${real.length}`,
);
for (const m of skew) console.log(`skew  ${show(m)}`);
for (const m of real) console.log(`REAL  ${show(m)}`);
process.exitCode = real.length ? 1 : 0;
