// SC-6 evidence: the backend side of the settings journeys, on the disposable SC-6 replay only (replay.mjs). It makes the
// synthetic member the app signs in as, plays the account worker (scripts/backend/account-worker.mjs, unchanged) that a
// deployed worker would be, moves the replay's clock for the erasure wait the way verify-erasure.mjs does, and prints the
// server-side state the journeys assert on. Every account is synthetic (example.invalid). Nothing leaves the machine.
//   node fixture.mjs member <replay dir> <out json>         create, activate and seed a member; write {id,email,password}
//   node fixture.mjs jobs <replay dir> export|erase <register dir>   run queued account jobs once; print the results
//   node fixture.mjs age-session <replay dir> <user id>     make the member's sign-ins older than 10 minutes
//   node fixture.mjs age-erasure <replay dir> <user id>     move the erasure's 7,500 s object wait into the past
//   node fixture.mjs state <replay dir> <user id>           print the server-side state as JSON
import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { database, exec, rows, seedMember } from '../../../../scripts/backend/account-harness.mjs';
import { fileRegister, runAccountJobs } from '../../../../scripts/backend/account-worker.mjs';
import { brief, harness, resolveTarget } from '../../../../scripts/backend/identity-harness.mjs';

const API = 'http://127.0.0.1:59321';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const [command, dir, ...rest] = process.argv.slice(2);
const options = { projectDir: dir, expectedApiUrl: API };
const target = await resolveTarget(options);
const h = harness(target);
const db = () => database(options, target);
const userId = (value) => {
  if (!UUID.test(value ?? '')) throw new Error('a user id (UUID) is required');
  return value;
};

async function member(out) {
  const email = `sc6-${randomBytes(4).toString('hex')}@example.invalid`;
  const password = `Sc6-${randomBytes(8).toString('hex')}!`;
  const created = await h.call('/auth/v1/admin/users', {
    method: 'POST',
    admin: true,
    body: { email, password, email_confirm: true },
  });
  assert.equal(created.ok, true, brief(created));
  const token = await h.token({ email, password });
  const notices = await h.call(
    '/rest/v1/notice_versions?select=notice,version,published_at&order=published_at.desc,version.desc',
  );
  const version = (notice) => notices.data.find((row) => row.notice === notice).version;
  const done = await h.rpc(
    'complete_onboarding_v1',
    {
      p_name: 'Asha Rao',
      p_dob: '1990-05-01',
      p_timezone: 'Asia/Kolkata',
      p_locale: 'en',
      p_terms: version('terms'),
      p_privacy: version('privacy'),
    },
    token,
  );
  assert.equal(done.ok, true, brief(done));
  const account = { id: created.data.id, email, password, token, timezone: 'Asia/Kolkata' };
  // A row in every entity a member writes, so the export has something in each file.
  await seedMember(h, account, target);
  // The personal setup steps (SC-5) are not what these journeys test: mark them done, as a finished setup leaves them.
  exec(db(), `update public.profiles set setup_step = 'done' where id = '${account.id}'`);
  writeFileSync(out, JSON.stringify({ id: account.id, email, password }, null, 2));
  process.stdout.write(`member ${account.id} written to ${out}\n`);
}

const commands = {
  member: () => member(rest[0]),
  async jobs() {
    const kind = { export: 'account.export', erase: 'account.erase' }[rest[0]];
    if (!kind || !rest[1]) throw new Error('jobs <dir> export|erase <register dir>');
    const results = await runAccountJobs(h.call, {
      worker: 'sc6-journey-worker',
      kinds: [kind],
      register: fileRegister(rest[1]),
    });
    process.stdout.write(`${JSON.stringify(results)}\n`);
  },
  'age-session': () => {
    exec(
      db(),
      `update auth.sessions set created_at = now() - interval '11 minutes' where user_id = '${userId(rest[0])}'`,
    );
    process.stdout.write('sessions aged 11 minutes\n');
  },
  'age-erasure': () => {
    const id = userId(rest[0]);
    exec(
      db(),
      `update private.account_erasures set revoked_at = revoked_at - interval '7600 seconds', objects_after = objects_after - interval '7600 seconds' where actor_id = '${id}';
       update private.jobs set run_after = now() where id = (select job_id from private.account_erasures where actor_id = '${id}')`,
    );
    process.stdout.write('erasure wait moved 7,600 s into the past\n');
  },
  state: () => {
    const id = userId(rest[0]);
    const one = (query) => rows(db(), query)[0] ?? null;
    process.stdout.write(
      `${JSON.stringify({
        profile: one(`select status from public.profiles where id = '${id}'`),
        authUser: one(
          `select banned_until is not null as banned from auth.users where id = '${id}'`,
        ),
        sessions: one(`select count(*)::int as n from auth.sessions where user_id = '${id}'`),
        exports: rows(
          db(),
          `select status from private.jobs where kind = 'account.export' and user_id = '${id}' order by created_at`,
        ).map((r) => r.status),
        downloads: rows(
          db(),
          `select file from private.account_export_downloads where owner_id = '${id}' order by created_at, file`,
        ).map((r) => r.file),
        erasure: one(
          `select id, source, tombstoned_at is not null as tombstoned, objects_cleared_at is not null as objects_cleared,
                  rows_purged_at is not null as rows_purged, auth_deleted_at is not null as auth_deleted,
                  completed_at is not null as completed from private.account_erasures where actor_id = '${id}'`,
        ),
        actorErased: one(
          `select erased_at is not null as erased from private.actors where id = '${id}'`,
        ),
      })}\n`,
    );
  },
};
if (!commands[command] || !dir) {
  process.stderr.write(
    'usage: node fixture.mjs member|jobs|age-session|age-erasure|state <replay dir> ...\n',
  );
  process.exitCode = 2;
} else await commands[command]();
