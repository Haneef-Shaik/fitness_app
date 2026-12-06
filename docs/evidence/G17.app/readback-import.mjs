// G17.app evidence: read back what a file import saved into one of the upload gyms (service role, G17.app replay only) and
// compare it with the sample file the owner picked.
//   REPLAY_DIR=<replay directory> node docs/evidence/G17.app/readback-import.mjs <credentials file> <gym letter A|B|C> [skipped row number...]
// Checks, for the members saved in that gym: how many, that every id is a valid UUID, that name, phone (+91), email and joined
// date match the file row by row, that each plan_code row has a membership on the right plan with the file's dates, and that
// each opening_due row has a charge of that amount. Rows named after the gym letter are rows the owner deselected before saving.
// EXPECTED_CSV=<file> compares with that file instead of sample-150-members.csv (for example the expected file written by
// make-attempt4-fixtures.mjs for the Devanagari file with spaced phones). DATES=1 prints what was saved for each member
// (joined date and membership dates), for a file whose dates are not text (an .xlsx in the 1904 date system).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const [credsFile, letter, ...skipped] = process.argv.slice(2);
assert.ok(
  credsFile && letter && process.env.REPLAY_DIR,
  'usage: REPLAY_DIR=<dir> node readback-import.mjs <credentials file> <A|B|C> [skipped row...]',
);
const creds = JSON.parse(readFileSync(credsFile, 'utf8'));
const gym = creds.importGyms.find((g) => g.letter === letter)?.id;
assert.ok(gym, `no upload gym ${letter}`);
const config = JSON.parse(
  execFileSync(
    'pnpm',
    ['exec', 'supabase', 'status', '-o', 'json', '--workdir', process.env.REPLAY_DIR],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
  ),
);
assert.equal(config.API_URL, 'http://127.0.0.1:59021', 'The G17.app replay only');
const get = async (path) => {
  const response = await fetch(config.API_URL + path, {
    headers: { apikey: config.SECRET_KEY, Authorization: `Bearer ${config.SECRET_KEY}` },
  });
  assert.ok(response.ok, `${path}: ${response.status}`);
  return response.json();
};

const here = dirname(fileURLToPath(import.meta.url));
const [head, ...lines] = readFileSync(
  process.env.EXPECTED_CSV ?? join(here, 'sample-150-members.csv'),
  'utf8',
)
  .trimEnd()
  .split('\n');
const columns = head.split(',');
const rows = lines.map((line, index) => ({
  row: index + 2,
  ...Object.fromEntries(line.split(',').map((cell, i) => [columns[i], cell])),
}));
const expected = rows.filter((r) => !skipped.includes(String(r.row)));

const members = await get(
  `/rest/v1/gym_members?gym_id=eq.${gym}&select=id,number,name,phone,email,joined_on&order=number`,
);
const plans = await get(`/rest/v1/gym_plans?gym_id=eq.${gym}&select=id,code`);
const memberships = await get(
  `/rest/v1/gym_memberships?gym_id=eq.${gym}&select=member_id,plan_id,starts_on,ends_on`,
);
const charges = await get(
  `/rest/v1/gym_charges?gym_id=eq.${gym}&select=member_id,amount_paise,label`,
);

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const byName = new Map(members.map((m) => [m.name, m]));
const planCode = new Map(plans.map((p) => [p.id, p.code]));
let mismatches = 0;
const wrong = (row, what) => {
  mismatches += 1;
  console.log(`MISMATCH row ${row.row} (${row.name}): ${what}`);
};
let withPlan = 0;
let withDue = 0;
for (const row of expected) {
  const member = byName.get(row.name);
  if (!member) {
    wrong(row, 'not in the database');
    continue;
  }
  if (member.phone !== `+91${row.phone}`) wrong(row, `phone ${member.phone}`);
  if ((member.email ?? '') !== row.email) wrong(row, `email ${member.email}`);
  if (member.joined_on !== row.joined_on) wrong(row, `joined ${member.joined_on}`);
  const membership = memberships.find((m) => m.member_id === member.id);
  if (row.plan_code) {
    withPlan += 1;
    if (!membership) wrong(row, 'no membership');
    else if (
      planCode.get(membership.plan_id) !== row.plan_code ||
      membership.starts_on !== row.starts_on ||
      membership.ends_on !== row.ends_on
    ) {
      wrong(
        row,
        `membership ${planCode.get(membership.plan_id)} ${membership.starts_on}..${membership.ends_on}`,
      );
    }
  } else if (membership) wrong(row, 'unexpected membership');
  if (row.opening_due) {
    withDue += 1;
    const due = charges.filter((c) => c.member_id === member.id);
    if (due.length !== 1 || due[0].amount_paise !== Number(row.opening_due) * 100) {
      wrong(row, `opening due ${JSON.stringify(due)}`);
    }
  }
}
for (const row of rows.filter((r) => skipped.includes(String(r.row)))) {
  if (byName.has(row.name)) wrong(row, 'was deselected but is in the database');
}
console.log(`gym ${letter} ${gym}`);
console.log(
  `members saved: ${members.length} (expected ${expected.length} of ${rows.length} rows in the file)`,
);
console.log(`ids that are not valid UUIDs: ${members.filter((m) => !uuid.test(m.id)).length}`);
console.log(`rows with a plan: ${withPlan}, memberships saved: ${memberships.length}`);
console.log(`rows with an opening due: ${withDue}, charges saved: ${charges.length}`);
console.log(`rows deselected by the owner: ${skipped.length ? skipped.join(', ') : 'none'}`);
console.log(`mismatches against the file: ${mismatches}`);
if (process.env.DATES) {
  for (const m of members) {
    const ms = memberships.filter((x) => x.member_id === m.id);
    console.log(
      `  ${m.name}: joined ${m.joined_on}, phone ${m.phone}, ` +
        (ms.map((x) => `${planCode.get(x.plan_id)} ${x.starts_on}..${x.ends_on}`).join('; ') ||
          'no membership'),
    );
  }
}
if (process.env.MEMBER) {
  // One member after the owner changed something on the device (for example a renewal): what is stored for them now.
  const member = members.find((m) => String(m.number) === process.env.MEMBER);
  assert.ok(member, `no member number ${process.env.MEMBER}`);
  console.log(`member ${member.number} ${member.name}:`);
  for (const m of memberships.filter((x) => x.member_id === member.id)) {
    console.log(`  membership ${planCode.get(m.plan_id)} ${m.starts_on}..${m.ends_on}`);
  }
  for (const c of charges.filter((x) => x.member_id === member.id)) {
    console.log(`  charge ${c.amount_paise / 100} (${c.label})`);
  }
}
process.exitCode = mismatches === 0 && members.length === expected.length ? 0 : 1;
