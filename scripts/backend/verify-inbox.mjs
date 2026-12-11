import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { invokedDirectly } from './local-stack.mjs';
import { activeMember, runPlanSuite } from './plans-harness.mjs';
import { database, exec, execError, okData, refused, rows, scalar } from './account-harness.mjs';

// MB-7, the notification inbox and reminder preferences (PRD 5.3, 19.3, 22.1; AC31 notification part). Notices here are
// seeded through private.notify, the function the export and erasure jobs call (verify-account and verify-erasure check
// those notices end to end). Runs on a disposable replay; every account is synthetic and removed afterwards.

const notify = (db, owner, kind, destination, dedupe, params = '{}') =>
  scalar(
    db,
    `select private.notify('${owner}', '${kind}', '${destination}', '${params}'::jsonb, '${dedupe}')`,
  );

async function suite({ h, check, ids, options, target }) {
  const db = database(options, target);
  const a = await activeMember(h, 'inbox-a', ids);
  const b = await activeMember(h, 'inbox-b', ids);
  const exportId = randomUUID();
  const failedId = randomUUID();

  await check(
    'the inbox lists notices newest first with their direct destination and the unread count',
    async () => {
      notify(db, a.id, 'export_ready', `account/export/${exportId}`, `export:${exportId}`);
      exec(db, 'select pg_sleep(0.01)');
      notify(db, a.id, 'export_failed', 'account/exports', `failed:${failedId}`);
      // The same logical notice twice is one notice.
      assert.equal(
        notify(db, a.id, 'export_ready', `account/export/${exportId}`, `export:${exportId}`),
        null,
      );
      const inbox = okData(await h.rpc('notifications_v1', {}, a.token), 'inbox');
      assert.equal(inbox.unread, 2);
      assert.deepEqual(
        inbox.items.map((item) => [item.kind, item.destination, item.read]),
        [
          ['export_failed', 'account/exports', false],
          ['export_ready', `account/export/${exportId}`, false],
        ],
      );
      const paged = okData(
        await h.rpc('notifications_v1', { p_limit: 1 }, a.token),
        'first page',
      );
      assert.equal(paged.items.length, 1);
      const next = okData(
        await h.rpc(
          'notifications_v1',
          { p_limit: 1, p_before: paged.items[0].createdAt },
          a.token,
        ),
        'second page',
      );
      assert.equal(next.items[0].kind, 'export_ready');
    },
  );

  await check(
    'read and unread state persists: mark read, mark unread, repeat reads keep the first read time, mark all read',
    async () => {
      const [first] = okData(await h.rpc('notifications_v1', {}, a.token), 'inbox').items;
      const read = okData(
        await h.rpc('notification_mark_v1', { p_id: first.id, p_read: true }, a.token),
        'mark read',
      );
      assert.equal(read.read, true);
      assert.equal(read.revision, first.revision + 1);
      const again = okData(
        await h.rpc('notification_mark_v1', { p_id: first.id, p_read: true }, a.token),
        'mark read again',
      );
      assert.equal(again.readAt, read.readAt, 'a repeat keeps the first read time');
      assert.equal(again.revision, read.revision, 'a repeat changes nothing');
      assert.equal(okData(await h.rpc('notifications_v1', {}, a.token), 'inbox').unread, 1);
      const unread = okData(
        await h.rpc('notification_mark_v1', { p_id: first.id, p_read: false }, a.token),
        'mark unread',
      );
      assert.equal(unread.read, false);
      assert.equal(unread.readAt, null);
      assert.equal(okData(await h.rpc('notifications_v1', {}, a.token), 'inbox').unread, 2);
      // Another member's unread notice is neither counted nor marked by a's mark-all.
      const theirs = randomUUID();
      notify(db, b.id, 'export_ready', `account/export/${theirs}`, `export:${theirs}`);
      assert.equal(
        okData(await h.rpc('notifications_mark_all_read_v1', {}, a.token), 'mark all'),
        2,
      );
      const after = okData(await h.rpc('notifications_v1', {}, a.token), 'inbox');
      assert.equal(after.unread, 0);
      assert.ok(after.items.every((item) => item.read));
      const bInbox = okData(await h.rpc('notifications_v1', {}, b.token), 'b inbox');
      assert.deepEqual([bInbox.unread, bInbox.items.map((n) => n.read)], [1, [false]]);
      exec(db, `delete from public.notifications where owner_id = '${b.id}'`);
      refused(
        await h.rpc('notification_mark_v1', { p_id: first.id, p_read: null }, a.token),
        400,
        '22023',
        'no state',
      );
    },
  );

  await check(
    "another member neither sees nor marks a member's notices; members cannot write the table; anon has no inbox",
    async () => {
      const [item] = okData(await h.rpc('notifications_v1', {}, a.token), 'inbox').items;
      assert.equal(okData(await h.rpc('notifications_v1', {}, b.token), 'b inbox').items.length, 0);
      refused(
        await h.rpc('notification_mark_v1', { p_id: item.id, p_read: false }, b.token),
        404,
        'PT404',
        "b marks a's notice",
      );
      const direct = await h.call(`/rest/v1/notifications?id=eq.${item.id}`, { token: b.token });
      assert.deepEqual(direct.data, []);
      const patch = await h.call(`/rest/v1/notifications?id=eq.${item.id}`, {
        method: 'PATCH',
        token: a.token,
        body: { kind: 'export_failed' },
      });
      assert.equal(patch.ok, false, 'no update grant');
      const insert = await h.call('/rest/v1/notifications', {
        method: 'POST',
        token: a.token,
        body: {
          owner_id: a.id,
          kind: 'export_ready',
          destination: `account/export/${randomUUID()}`,
          dedupe_key: 'forged',
        },
      });
      assert.equal(insert.ok, false, 'no insert grant');
      assert.equal((await h.rpc('notifications_v1', {})).ok, false, 'anon');
    },
  );

  await check(
    'a destination must be a known screen with an id, and no notice kind can be a missed-workout push',
    async () => {
      assert.match(
        execError(
          db,
          `select private.notify('${a.id}', 'export_ready', 'https://evil.example/x', '{}', 'bad-dest')`,
        ) ?? 'accepted',
        /notifications_destination_check/,
      );
      assert.match(
        execError(
          db,
          `select private.notify('${a.id}', 'export_ready', 'account/export/not-an-id', '{}', 'bad-id')`,
        ) ?? 'accepted',
        /notifications_destination_check/,
      );
      assert.match(
        execError(db, `select private.notify('${a.id}', 'export_failed', 'account/exports/x', '{}', 'bad-list')`) ?? 'accepted',
        /notifications_destination_check/,
      );
      for (const kind of ['missed_workout', 'workout_missed', 'reminder'])
        assert.match(
          execError(
            db,
            `select private.notify('${a.id}', '${kind}', 'account/export/${randomUUID()}', '{}', 'k-${kind}')`,
          ) ?? 'accepted',
          /notifications_kind_check/,
          kind,
        );
      const constraint = scalar(
        db,
        `select pg_get_constraintdef(oid) from pg_constraint where conname = 'notifications_kind_check'`,
      );
      assert.doesNotMatch(constraint, /miss|remind|streak|inactiv/i);
    },
  );

  await check(
    'each notice captures one push with generic copy and its destination only, and nothing is sent',
    async () => {
      const pushes = rows(
        db,
        `select p.copy_key, p.destination, p.provider, n.destination as notice_destination from private.push_outbox p
          join public.notifications n on n.id = p.notification_id where p.owner_id = '${a.id}' order by p.created_at`,
      );
      assert.equal(pushes.length, 2);
      for (const push of pushes) {
        assert.equal(push.copy_key, 'push.generic');
        assert.equal(push.provider, 'capture');
        assert.equal(push.destination, push.notice_destination);
      }
      const columns = rows(
        db,
        `select column_name from information_schema.columns where table_schema = 'private' and table_name = 'push_outbox' order by ordinal_position`,
      ).map((row) => row.column_name);
      assert.deepEqual(columns, [
        'id',
        'notification_id',
        'owner_id',
        'copy_key',
        'destination',
        'provider',
        'created_at',
      ]);
    },
  );

  await check(
    'reminder days, time and opt-out are kept as preferences and validated',
    async () => {
      const saved = okData(
        await h.rpc(
          'update_preferences_v1',
          {
            p: {
              reminderDays: [1, 3, 5],
              reminderTime: '06:30',
              notifications: { workoutReminders: true },
            },
          },
          a.token,
        ),
        'save reminders',
      );
      assert.deepEqual(saved.preferences.reminderDays, [1, 3, 5]);
      assert.equal(saved.preferences.reminderTime, '06:30');
      assert.equal(saved.preferences.notifications.workoutReminders, true);
      const off = okData(
        await h.rpc(
          'update_preferences_v1',
          { p: { notifications: { workoutReminders: false } } },
          a.token,
        ),
        'opt out',
      );
      assert.equal(off.preferences.notifications.workoutReminders, false);
      assert.deepEqual(off.preferences.reminderDays, [1, 3, 5], 'opting out keeps the schedule');
      for (const p of [
        { reminderDays: [8] },
        { reminderDays: [0] },
        { reminderDays: [1, 1] },
        { reminderDays: ['1'] },
        { reminderDays: [1.5] },
        { reminderDays: 1 },
        { reminderTime: '24:00' },
        { reminderTime: '7:00' },
        { reminderTime: '07:60' },
        { reminderTime: null },
      ])
        refused(
          await h.rpc('update_preferences_v1', { p }, a.token),
          400,
          '22023',
          JSON.stringify(p),
        );
      const empty = okData(
        await h.rpc('update_preferences_v1', { p: { reminderDays: [] } }, a.token),
        'no days',
      );
      assert.deepEqual(empty.preferences.reminderDays, []);
    },
  );
}

export const main = (options) => runPlanSuite('inbox', suite, options);
if (invokedDirectly(import.meta.url)) {
  const [projectDir, expectedApiUrl] = process.argv.slice(2);
  process.exitCode = await main(projectDir ? { projectDir, expectedApiUrl } : {});
}
