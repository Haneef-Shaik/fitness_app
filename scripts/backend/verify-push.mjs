import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { dispatchPush } from '../../supabase/functions/_shared/push/dispatch.ts';
import { serviceRpc as serviceRpcPort } from '../../supabase/functions/_shared/push/handler.ts';
import { PUSH_COPY } from '../../supabase/functions/_shared/push/payload.ts';
import { invokedDirectly, REPO_ROOT, spawnRunner } from './local-stack.mjs';
import { foodMeal, grams, logMeal, saveFood } from './food-harness.mjs';
import { createGym, grantRole } from './gym-fixtures.mjs';
import { memberCommand } from './member-writes.mjs';
import { activeMember, localDate, runPlanSuite } from './plans-harness.mjs';
import {
  database,
  exec,
  execError,
  okData,
  refused,
  rows,
  scalar,
  serviceRpc,
} from './account-harness.mjs';
import { captureTransport, leaks } from './push-test-transport.mjs';

// PL-6, push (PRD 19.3, 22.1): the device tokens, the delivery queue and the server adapter over the real RPCs, the TEST
// transport only, and the deployed push-dispatch-v1 function without credentials. Runs on a disposable replay; every account is
// synthetic and removed afterwards. Times are moved with SQL, never waited for.

const newToken = () => `ExponentPushToken[${randomUUID()}]`;
const sessionOf = (jwt) => JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url')).session_id;

async function suite({ h, check, ids, gyms, options, target }) {
  const db = database(options, target);
  const member = (label) => activeMember(h, `push-${label}`, ids);
  const register = (who, token, platform = 'android') =>
    h.rpc('push_device_register_v1', { p_token: token, p_platform: platform }, who.token);
  const registered = async (who, token = newToken()) => {
    assert.equal(okData(await register(who, token), 'register'), true);
    return token;
  };
  const tokensOf = (who) =>
    rows(
      db,
      `select token from private.push_tokens where owner_id = '${who.id}' order by token`,
    ).map((row) => row.token);
  const deliveries = (who) =>
    rows(
      db,
      `select d.id, d.status, d.attempts, d.reason, d.claim_id, d.ticket_id, t.token,
        round(extract(epoch from d.run_after - d.updated_at))::int as wait
        from private.push_deliveries d join private.push_tokens t on t.id = d.token_id
        where d.owner_id = '${who.id}' order by d.created_at, d.id`,
    );
  const notify = (who, params = '{}') => {
    const id = randomUUID();
    scalar(
      db,
      `select private.notify('${who.id}', 'export_ready', 'account/export/${id}', '${params}'::jsonb, 'export:${id}')`,
    );
    return `account/export/${id}`;
  };
  const service = async (name, args) => okData(await serviceRpc(h, name, args), name);
  const claim = async () => (await service('push_claim_v1', { p_limit: 100 })).messages;
  const report = (message, outcome) =>
    service('push_report_v1', {
      p_delivery: message.deliveryId,
      p_claim: message.claimId,
      p_outcome: outcome,
    });
  const due = (who) =>
    exec(db, `update private.push_deliveries set run_after = now() where owner_id = '${who.id}'`);
  const again = async (account) => ({ ...account, token: await h.token(account) });
  const logout = async (who, scope) => {
    const out = await h.call(`/auth/v1/logout?scope=${scope}`, {
      method: 'POST',
      token: who.token,
    });
    assert.equal(out.ok, true, `logout ${scope}: ${out.status}`);
  };
  let canaryMember = null;
  const stack = async () =>
    JSON.parse(
      (
        await spawnRunner(
          'pnpm',
          [
            'exec',
            'supabase',
            'status',
            '-o',
            'json',
            '--workdir',
            options.projectDir ?? REPO_ROOT,
          ],
          { cwd: REPO_ROOT },
        )
      ).stdout,
    );
  /** The function's own service-role port, pointed at this stack (the key is never printed). */
  const ownRpc = async () => {
    const { API_URL, SERVICE_ROLE_KEY } = await stack();
    const vars = { SUPABASE_URL: API_URL, SUPABASE_SERVICE_ROLE_KEY: SERVICE_ROLE_KEY };
    return serviceRpcPort((key) => vars[key]);
  };
  // Nothing queued by one check is left for the next one's claim.
  const settle = () =>
    exec(db, `delete from private.push_tokens where owner_id in ('${ids.join("','")}')`);

  // A failed check leaves nothing queued for the next one.
  const rawCheck = check;
  check = (name, run) =>
    rawCheck(name, async () => {
      try {
        await run();
      } finally {
        settle();
      }
    });

  await check(
    'a member registers this phone once, and only a valid token on a known platform is accepted',
    async () => {
      const a = await member('register');
      const first = await registered(a);
      await registered(a, first);
      const stored = rows(
        db,
        `select token, platform, session_id from private.push_tokens where owner_id = '${a.id}'`,
      );
      assert.deepEqual(stored, [
        { token: first, platform: 'android', session_id: sessionOf(a.token) },
      ]);
      // The phone's token changed: one row per sign-in.
      const second = await registered(a);
      assert.deepEqual(tokensOf(a), [second]);
      for (const [token, platform] of [
        ['not-a-token', 'android'],
        ['ExponentPushToken[]', 'android'],
        ['ExponentPushToken[with space inside]', 'android'],
        [`${newToken()}x`, 'android'],
        [null, 'android'],
        [newToken(), 'web'],
        [newToken(), null],
      ])
        refused(await register(a, token, platform), 400, '22023', `${token} ${platform}`);
      const anonymous = await h.rpc('push_device_register_v1', {
        p_token: newToken(),
        p_platform: 'ios',
      });
      refused(anonymous, 401, '42501', 'anon registers');
      assert.deepEqual(tokensOf(a), [second]);
    },
  );

  await check('an account keeps at most its ten newest phones', async () => {
    const a = await member('cap');
    exec(
      db,
      `with s as (insert into auth.sessions (id, user_id, created_at, updated_at)
         select gen_random_uuid(), '${a.id}', now(), now() from generate_series(1, 10) returning id),
       n as (select id, row_number() over () as n from s)
       insert into private.push_tokens (owner_id, session_id, token, platform, updated_at)
       select '${a.id}', id, 'ExponentPushToken[cap-phone-' || lpad(n::text, 8, '0') || ']', 'android',
         now() - make_interval(days => 20 - n::int) from n`,
    );
    const newest = await registered(a);
    const kept = tokensOf(a);
    assert.equal(kept.length, 10);
    assert.ok(kept.includes(newest));
    assert.ok(!kept.includes('ExponentPushToken[cap-phone-00000001]'), 'the oldest goes');
  });

  await check(
    'the token is readable by no other account, no gym staff and no anonymous caller: only the server worker receives it',
    async () => {
      const [a, owner, desk, other] = [
        await member('private-a'),
        await member('private-owner'),
        await member('private-desk'),
        await member('private-other'),
      ];
      const gym = await createGym(h, owner, gyms);
      await grantRole(h, gym, desk, 'front_desk');
      const token = await registered(a);
      const destination = notify(a);
      for (const [label, who] of [
        ['gym owner', owner],
        ['front desk', desk],
        ['another member', other],
        ['the member', a],
        ['anonymous', {}],
      ]) {
        for (const table of ['push_tokens', 'push_deliveries']) {
          const direct = await h.call(`/rest/v1/${table}`, { token: who.token });
          assert.equal(direct.status, 404, `${label} reads ${table}: ${direct.status}`);
        }
        const status = who.token ? 403 : 401;
        for (const [name, args] of [
          ['push_claim_v1', { p_limit: 10 }],
          ['push_receipts_claim_v1', { p_limit: 10 }],
          ['push_report_v1', { p_delivery: randomUUID(), p_claim: randomUUID(), p_outcome: {} }],
        ])
          refused(await h.rpc(name, args, who.token), status, '42501', `${label} calls ${name}`);
      }
      for (const table of ['push_tokens', 'push_deliveries'])
        assert.match(
          execError(
            db,
            `begin; set local role authenticated; select * from private.${table}; rollback;`,
          ) ?? 'read it',
          new RegExp(`permission denied for table ${table}`),
        );
      // Every function that touches the two tables, so a new reader (a staff view, say) cannot appear unnoticed.
      const readers = rows(
        db,
        `select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
          where n.nspname in ('public', 'private') and p.prosrc ~ 'push_(tokens|deliveries)' order by 1`,
      ).map((row) => row.proname);
      assert.deepEqual(
        rows(
          db,
          `select viewname from pg_views where definition ~ 'push_(tokens|deliveries)'
            union all select matviewname from pg_matviews where definition ~ 'push_(tokens|deliveries)'`,
        ),
        [],
      );
      assert.deepEqual(readers, [
        // The operator's own view of one message: platform and state, never a token.
        'member_message_status',
        // PL-9: the monitoring signal reads only the age of the oldest queued delivery, never a token or an account.
        'ops_signals',
        'push_claim',
        'push_fan_out',
        'push_receipts_claim',
        'push_report',
        'push_settle',
        'push_tick',
        'push_token_register',
        'push_token_unregister',
      ]);
      // Positive control: the server worker does receive it.
      const mine = (await claim()).filter((m) => m.token === token);
      assert.deepEqual(
        mine.map((m) => m.destination),
        [destination],
      );
    },
  );

  await check(
    'signing out removes the token, on this phone or on the others, and an ended sign-in cannot register',
    async () => {
      const one = await member('signout');
      const two = await again(one);
      const first = await registered(one);
      const second = await registered(two);
      assert.equal(tokensOf(one).length, 2);
      await logout(one, 'local');
      assert.deepEqual(tokensOf(one), [second], `${first} went with its sign-in`);
      const ended = await register(one, newToken());
      refused(ended, 403, '42501', 'an ended sign-in registers');
      assert.match(ended.data.message, /Active account required/);
      const three = await again(one);
      await logout(three, 'others');
      assert.deepEqual(tokensOf(one), []);
      await registered(three);
      assert.equal(
        okData(await h.rpc('push_device_unregister_v1', {}, three.token), 'unregister'),
        true,
      );
      assert.deepEqual(tokensOf(one), []);
      assert.equal(
        okData(await h.rpc('push_device_unregister_v1', {}, three.token), 'unregister again'),
        false,
      );
      // Only this phone: the account's other phone stays registered.
      const four = await again(one);
      const staying = await registered(four);
      await registered(three);
      assert.equal(tokensOf(one).length, 2);
      okData(await h.rpc('push_device_unregister_v1', {}, three.token), 'unregister one of two');
      assert.deepEqual(tokensOf(one), [staying]);
      // The same phone signed in again keeps its registration when the earlier sign-in ends.
      const five = await again(one);
      await registered(five, staying);
      await logout(four, 'local');
      assert.deepEqual(tokensOf(one), [staying]);
    },
  );

  await check(
    'asking to delete the account removes its tokens and pending pushes at once',
    async () => {
      const [a, control] = [await member('erase'), await member('erase-control')];
      await registered(a);
      const kept = await registered(control);
      notify(a);
      notify(control);
      assert.equal(deliveries(a).length, 1);
      okData(
        await h.rpc(
          'account_deletion_request_v1',
          { p_operation_id: randomUUID(), p_confirmed: true },
          a.token,
        ),
        'deletion request',
      );
      assert.deepEqual(tokensOf(a), []);
      assert.equal(
        scalar(db, `select count(*) from private.push_deliveries where owner_id = '${a.id}'`),
        0,
      );
      assert.deepEqual(tokensOf(control), [kept]);
      assert.equal(deliveries(control).length, 1);
    },
  );

  await check(
    "a phone that changes account takes nothing with it: the old account's queued pushes are not sent to it",
    async () => {
      const [a, b] = [await member('switch-a'), await member('switch-b')];
      const token = await registered(a);
      const theirs = notify(a);
      await registered(b, token);
      assert.deepEqual(tokensOf(a), []);
      assert.deepEqual(tokensOf(b), [token]);
      const own = notify(b);
      const sent = (await claim()).filter((m) => m.token === token).map((m) => m.destination);
      assert.deepEqual(sent, [own], `${theirs} is not sent`);
    },
  );

  await check(
    'one delivery per registered phone is queued with a notice, and none without a phone: the inbox still lists and marks it',
    async () => {
      const a = await member('two-phones');
      await registered(a);
      await registered(await again(a));
      const destination = notify(a);
      assert.deepEqual(
        deliveries(a).map((d) => d.status),
        ['queued', 'queued'],
      );
      const id = destination.split('/').at(-1);
      scalar(
        db,
        `select private.notify('${a.id}', 'export_ready', '${destination}', '{}', 'export:${id}')`,
      );
      assert.equal(deliveries(a).length, 2, 'the same notice twice is one push per phone');
      // A notice written before a phone registers is never sent to it.
      const late = await member('late');
      notify(late);
      await registered(late);
      assert.equal(deliveries(late).length, 0);
      // Notifications denied: no phone ever registered. The notice is still there.
      const denied = await member('denied');
      const notice = notify(denied);
      assert.equal(
        scalar(db, `select count(*) from private.push_deliveries where owner_id = '${denied.id}'`),
        0,
      );
      const inbox = okData(await h.rpc('notifications_v1', {}, denied.token), 'inbox');
      assert.deepEqual([inbox.unread, inbox.items.map((n) => n.destination)], [1, [notice]]);
      const read = okData(
        await h.rpc(
          'notification_mark_v1',
          { p_id: inbox.items[0].id, p_read: true },
          denied.token,
        ),
        'mark read',
      );
      assert.equal(read.read, true);
    },
  );

  await check(
    'no push carries a name, meal text, body value or note: the real claim and adapter build generic copy and a destination only',
    async () => {
      const canaries = [
        'Zebulon Quackenbush',
        'paneer-canary-bhurji',
        '87.35',
        'private-note-canary',
      ];
      const [name, meal, weight, note] = canaries;
      const a = await member('canary');
      canaryMember = a.id;
      exec(db, `update public.profiles set display_name = '${name}' where id = '${a.id}'`);
      const foodId = await saveFood(h, a, { name: meal });
      await logMeal(h, a, foodMeal(localDate(a.timezone), foodId, grams(150)));
      const saved = await h.call('/rest/v1/rpc/apply_operation_v1', {
        method: 'POST',
        token: a.token,
        body: memberCommand('body_entries', {
          id: randomUUID(),
          owner_id: a.id,
          measured_at: new Date().toISOString(),
          timezone: a.timezone,
          weight_kg: Number(weight),
          notes: note,
        }),
      });
      assert.equal(saved.ok, true, `body entry: ${saved.status}`);
      const token = await registered(a);
      const params = JSON.stringify({ name, meal, weightKg: Number(weight), note });
      const destination = notify(a, params);
      // Positive control: the canaries are really stored for this member, the notice's own params included.
      const inbox = okData(await h.rpc('notifications_v1', {}, a.token), 'inbox');
      assert.deepEqual(leaks(inbox, canaries), canaries);
      const transport = captureTransport();
      await dispatchPush({ rpc: await ownRpc(), transport });
      const sent = transport.sent.filter((m) => m.to === token);
      assert.deepEqual(sent, [
        {
          to: token,
          title: PUSH_COPY['push.generic'].title,
          body: PUSH_COPY['push.generic'].body,
          data: { destination },
          ttl: 86400,
          channelId: 'fitlog-messages',
          priority: 'high',
        },
      ]);
      assert.deepEqual(leaks(transport.sent, canaries), []);
      notify(a, params);
      const raw = (await claim()).filter((m) => m.token === token);
      assert.deepEqual(Object.keys(raw[0]).sort(), [
        'claimId',
        'copyKey',
        'deliveryId',
        'destination',
        'token',
      ]);
      assert.deepEqual(leaks(raw, canaries), []);
    },
  );

  // The canary's custom food has versions that plain cleanup cannot delete: purge its rows as an erasure would.
  if (canaryMember) exec(db, `select private.erasure_purge_rows('${canaryMember}')`);

  await check(
    'a dead token is removed, from the ticket or from the receipt, and no other answer removes one',
    async () => {
      const one = await member('dead');
      const atTicket = await registered(one);
      const atReceipt = await registered(await again(one));
      const kept = await registered(await again(one));
      notify(one);
      const first = captureTransport({
        [atTicket]: { kind: 'device_gone' },
        [atReceipt]: { kind: 'ticket', ticketId: 'R-dead' },
        [kept]: { kind: 'rejected', code: 'MESSAGE_TOO_BIG' },
      });
      await dispatchPush({ rpc: service, transport: first });
      assert.deepEqual(tokensOf(one), [atReceipt, kept].sort());
      const [refusal] = deliveries(one).filter((d) => d.token === kept);
      assert.deepEqual([refusal.status, refusal.reason], ['failed', 'MESSAGE_TOO_BIG']);
      // The receipt is asked for later: not before it is due.
      const early = captureTransport({}, { 'R-dead': { kind: 'device_gone' } });
      await dispatchPush({ rpc: service, transport: early });
      assert.ok(!early.asked.includes('R-dead'));
      due(one);
      const later = captureTransport({}, { 'R-dead': { kind: 'device_gone' } });
      await dispatchPush({ rpc: service, transport: later });
      assert.ok(later.asked.includes('R-dead'));
      assert.deepEqual(tokensOf(one), [kept]);
    },
  );

  await check(
    'a receipt marks a push delivered or sends it again, and one that is not ready is asked for later',
    async () => {
      const a = await member('receipt');
      const token = await registered(a);
      const send = async (ticketId) => {
        notify(a);
        const sending = captureTransport({ [token]: { kind: 'ticket', ticketId } });
        await dispatchPush({ rpc: service, transport: sending });
        // The same run checks receipts: this one is not due for fifteen minutes.
        assert.ok(!sending.asked.includes(ticketId), 'the receipt is not asked for at once');
        due(a);
      };
      const state = () =>
        deliveries(a).map((d) => [d.status, d.reason, d.ticket_id, d.attempts, d.wait]);
      await send('R-slow');
      const none = captureTransport();
      await dispatchPush({ rpc: service, transport: none });
      assert.ok(none.asked.includes('R-slow'));
      assert.deepEqual(state(), [['ticketed', null, 'R-slow', 1, 900]]);
      due(a);
      await dispatchPush({
        rpc: service,
        transport: captureTransport({}, { 'R-slow': { kind: 'delivered' } }),
      });
      assert.deepEqual(
        state().map((row) => row[0]),
        ['delivered'],
      );
      exec(db, `delete from private.push_deliveries where owner_id = '${a.id}'`);
      await send('R-busy');
      await dispatchPush({
        rpc: service,
        transport: captureTransport(
          {},
          { 'R-busy': { kind: 'retry', code: 'MESSAGE_RATE_EXCEEDED' } },
        ),
      });
      assert.deepEqual(state(), [['queued', 'MESSAGE_RATE_EXCEEDED', null, 1, 60]]);
    },
  );

  await check(
    'a failed send is retried after 1, 5 and 30 minutes and given up after four attempts, keeping the token',
    async () => {
      const a = await member('retry');
      const token = await registered(a);
      notify(a);
      const mine = async () => (await claim()).filter((m) => m.token === token);
      let previous;
      for (const [attempt, wait] of [
        [1, 60],
        [2, 300],
        [3, 1800],
      ]) {
        const [message] = await mine();
        assert.ok(message, `attempt ${attempt} is claimed`);
        if (previous)
          assert.deepEqual(await report(previous, { outcome: 'device_gone' }), {
            applied: false,
          });
        assert.deepEqual(await report(message, { outcome: 'retry', code: 'HTTP_503' }), {
          applied: true,
        });
        const [state] = deliveries(a);
        assert.deepEqual(
          [state.status, state.attempts, state.reason, state.wait],
          ['queued', attempt, 'HTTP_503', wait],
        );
        assert.deepEqual(await mine(), [], 'not before it is due');
        // A report for a delivery nobody holds changes nothing.
        assert.deepEqual(await report(message, { outcome: 'device_gone' }), { applied: false });
        previous = message;
        due(a);
      }
      const [last] = await mine();
      assert.deepEqual(await report(last, { outcome: 'delivered' }), { applied: false });
      await report(last, { outcome: 'retry', code: 'HTTP_503' });
      const [state] = deliveries(a);
      assert.deepEqual(
        [state.status, state.attempts, state.reason],
        ['failed', 4, 'RETRIES_EXHAUSTED'],
      );
      due(a);
      assert.deepEqual(await mine(), []);
      assert.deepEqual(tokensOf(a), [token]);
    },
  );

  await check(
    'a lost worker loses its claim after five minutes, an old push expires unsent and an inactive account gets none',
    async () => {
      const a = await member('lost');
      const token = await registered(a);
      const mine = async () => (await claim()).filter((m) => m.token === token);
      const set = (sql) =>
        exec(db, `update private.push_deliveries set ${sql} where owner_id = '${a.id}'`);
      notify(a);
      const [held] = await mine();
      set(`claimed_at = now() - interval '4 minutes'`);
      assert.deepEqual(await mine(), []);
      set(`claimed_at = now() - interval '6 minutes'`);
      const [retaken] = await mine();
      assert.equal(retaken?.deliveryId, held.deliveryId);
      assert.notEqual(retaken.claimId, held.claimId);
      assert.deepEqual(await report(held, { outcome: 'ticket', ticketId: 'stale' }), {
        applied: false,
      });
      set(`attempts = 4, claimed_at = now() - interval '6 minutes'`);
      assert.deepEqual(await mine(), []);
      assert.deepEqual(
        deliveries(a).map((d) => [d.status, d.reason]),
        [['failed', 'WORKER_LOST']],
      );
      exec(db, `delete from private.push_deliveries where owner_id = '${a.id}'`);
      notify(a);
      const [fresh] = await mine();
      for (const outcome of [
        {},
        { outcome: 'sent' },
        { outcome: 'ticket' },
        { outcome: 'retry' },
        { outcome: 'rejected', code: 'lower case' },
      ])
        refused(
          await serviceRpc(h, 'push_report_v1', {
            p_delivery: fresh.deliveryId,
            p_claim: fresh.claimId,
            p_outcome: outcome,
          }),
          400,
          '22023',
          JSON.stringify(outcome),
        );
      for (const [name, over] of [
        ['push_claim_v1', 101],
        ['push_claim_v1', 0],
        ['push_receipts_claim_v1', 1001],
      ])
        refused(await serviceRpc(h, name, { p_limit: over }), 400, '22023', `${name} ${over}`);
      // A ticket whose receipt never comes is closed after a day.
      await report(fresh, { outcome: 'ticket', ticketId: 'R-lost' });
      set(`claimed_at = now() - interval '25 hours', run_after = now()`);
      const receipts = (await service('push_receipts_claim_v1', { p_limit: 1000 })).receipts;
      assert.ok(!receipts.some((r) => r.ticketId === 'R-lost'));
      assert.deepEqual(
        deliveries(a).map((d) => [d.status, d.reason]),
        [['expired', 'RECEIPT_UNAVAILABLE']],
      );
      exec(db, `delete from private.push_deliveries where owner_id = '${a.id}'`);
      notify(a);
      set(`expires_at = now() - interval '1 second'`);
      assert.deepEqual(await mine(), []);
      assert.deepEqual(
        deliveries(a).map((d) => [d.status, d.reason, d.attempts]),
        [['expired', 'EXPIRED', 0]],
      );
      exec(db, `delete from private.push_deliveries where owner_id = '${a.id}'`);
      notify(a);
      exec(db, `update public.profiles set status = 'deletion_pending' where id = '${a.id}'`);
      assert.deepEqual(await mine(), []);
      assert.deepEqual(
        deliveries(a).map((d) => [d.status, d.reason]),
        [['failed', 'ACCOUNT_INACTIVE']],
      );
    },
  );

  const send = (who, title, body, operation = randomUUID()) =>
    serviceRpc(h, 'member_message_send_v1', {
      p_operation_id: operation,
      p_email: who.email,
      p_title: title,
      p_body: body,
    });

  await check(
    'an operator message reaches the inbox and every phone of that one member, in its own words',
    async () => {
      const [a, other] = [await member('message'), await member('message-other')];
      const token = await registered(a);
      await registered(other);
      const words = {
        title: 'जिम सोमवार को बंद है 💪',
        body: 'We open again on Tuesday.\nSee you then.',
      };
      const operation = randomUUID();
      const sent = okData(
        await send(
          { email: ` ${a.email.toUpperCase()} ` },
          ` ${words.title} `,
          words.body,
          operation,
        ),
        'send',
      );
      assert.deepEqual(
        [sent.read, sent.phones],
        [false, [{ platform: 'android', status: 'queued', reason: null }]],
      );
      // The same call again is the same message; other words under its id are refused.
      const again = okData(await send(a, words.title, words.body, operation), 'send again');
      assert.equal(again.noticeId, sent.noticeId);
      refused(await send(a, 'Other words', words.body, operation), 409, 'PT409', 'reused id');
      const inbox = okData(await h.rpc('notifications_v1', {}, a.token), 'inbox');
      assert.deepEqual(
        [inbox.unread, inbox.items.map((n) => [n.kind, n.destination, n.params])],
        [1, [['message', 'notifications', words]]],
      );
      const transport = captureTransport({ [token]: { kind: 'ticket', ticketId: 'R-message' } });
      await dispatchPush({ rpc: await ownRpc(), transport });
      assert.deepEqual(transport.sent, [
        {
          to: token,
          ...words,
          data: { destination: 'notifications' },
          ttl: 86400,
          channelId: 'fitlog-messages',
          priority: 'high',
        },
      ]);
      await h.rpc('notification_mark_v1', { p_id: sent.noticeId, p_read: true }, a.token);
      const after = okData(
        await serviceRpc(h, 'member_message_status_v1', { p_notice: sent.noticeId }),
        'status',
      );
      assert.deepEqual(after, {
        noticeId: sent.noticeId,
        read: true,
        phones: [{ platform: 'android', status: 'ticketed', reason: null }],
        sending: { on: true, automatic: after.sending.automatic },
      });
      assert.equal(typeof after.sending.automatic, 'boolean');
      assert.equal(deliveries(other).length, 0);
      assert.equal(okData(await h.rpc('notifications_v1', {}, other.token), 'other').unread, 0);
      // The longest message the limits allow is stored, whatever the script.
      okData(await send(a, '💪'.repeat(80), '💪'.repeat(500)), 'longest');
    },
  );

  await check(
    'only the operator sends messages, within the limits, to one active account',
    async () => {
      const a = await member('message-guard');
      for (const [label, who, status] of [
        ['a member', a.token, 403],
        ['anonymous', undefined, 401],
      ])
        for (const [name, args] of [
          [
            'member_message_send_v1',
            { p_operation_id: randomUUID(), p_email: a.email, p_title: 'x', p_body: 'x' },
          ],
          ['member_message_status_v1', { p_notice: randomUUID() }],
        ])
          refused(await h.rpc(name, args, who), status, '42501', `${label} calls ${name}`);
      for (const [title, body] of [
        [' ', 'x'],
        [null, 'x'],
        ['x'.repeat(81), 'x'],
        ['two\nlines', 'x'],
        ['x', ' \n '],
        ['x', null],
        ['x', 'x'.repeat(501)],
        ['x', 'a\u0007b'],
      ])
        refused(
          await send(a, title, body),
          400,
          '22023',
          JSON.stringify([title, body]).slice(0, 40),
        );
      refused(await send(a, 'x', 'x', null), 400, '22023', 'no operation id');
      for (const email of ['nobody@fitlog.invalid', '', null, '%'])
        refused(await send({ email }, 'x', 'x'), 404, 'PT404', `email ${email}`);
      // Another notice's status is not readable as a message.
      notify(a);
      const [notice] = okData(await h.rpc('notifications_v1', {}, a.token), 'inbox').items;
      refused(
        await serviceRpc(h, 'member_message_status_v1', { p_notice: notice.id }),
        404,
        'PT404',
        'status of an export notice',
      );
      exec(db, `update public.profiles set status = 'deletion_pending' where id = '${a.id}'`);
      refused(await send(a, 'x', 'x'), 404, 'PT404', 'an inactive account');
      assert.equal(
        scalar(
          db,
          `select count(*) from public.notifications where owner_id = '${a.id}' and kind = 'message'`,
        ),
        0,
      );
    },
  );

  await check(
    'a queued push wakes the sender at once and each minute while one is due, and an old one is closed',
    async () => {
      const a = await member('wake');
      await registered(a);
      const mine = `from private.push_deliveries where owner_id = '${a.id}'`;
      // Rolled back, so nothing is sent: pg_net sends on commit.
      const posts = (label, sql) =>
        `${sql};
         select '${label} ' || (select count(*) from net.http_request_queue) - n from seen;
         update seen set n = (select count(*) from net.http_request_queue);`;
      const set = (sql) => `update private.push_deliveries set ${sql} where owner_id = '${a.id}'`;
      const tick = 'do $t$ begin perform private.push_tick(); end $t$';
      const out = db.psql([
        '-q',
        '-t',
        '-A',
        '-c',
        `begin;
         delete from private.push_deliveries;
         delete from vault.secrets where name in ('ai_worker_url', 'ai_worker_key');
         create temporary table seen on commit drop as select count(*) as n from net.http_request_queue;
         ${posts('no-secrets', `do $t$ begin perform private.notify('${a.id}', 'export_failed', 'account/exports', '{}', 'wake-0'); end $t$`)}
         select 'sending ' || (private.member_message_send(gen_random_uuid(), '${a.email}', 'x', 'x') ->> 'sending');
         do $t$ begin
          perform vault.create_secret('http://127.0.0.1:9/functions/v1/worker-v1', 'ai_worker_url');
          perform vault.create_secret('wake-key', 'ai_worker_key');
         end $t$;
         ${posts('queued', `do $t$ begin perform private.notify('${a.id}', 'export_failed', 'account/exports', '{}', 'wake-1'); end $t$`)}
         select 'url ' || (select url from net.http_request_queue order by id desc limit 1);
         ${posts('due', tick)}
         ${posts('waiting', `${set("run_after = now() + interval '5 minutes'")}; ${tick}`)}
         ${posts('claimed', `${set("status = 'sending', claimed_at = now()")}; ${tick}`)}
         ${posts('lost', `${set("claimed_at = now() - interval '6 minutes', run_after = now()")}; ${tick}`)}
         ${posts('receipt', `${set("status = 'ticketed', run_after = now()")}; ${tick}`)}
         ${posts('messaging-off', `${set("status = 'queued'")}; update private.feature_flags set enabled = false where flag = 'messaging'; ${tick}`)}
         ${posts('off-lost', `${set("status = 'sending', claimed_at = now() - interval '6 minutes'")}; ${tick}`)}
         select 'sending ' || (private.member_message_send(gen_random_uuid(), '${a.email}', 'x', 'x') ->> 'sending');
         ${posts('off-queued', `do $t$ begin perform private.notify('${a.id}', 'export_failed', 'account/exports', '{}', 'wake-off'); end $t$`)}
         ${posts('off-receipt', `${set("status = 'ticketed', claimed_at = now() - interval '25 hours'")}; ${tick}`)}
         select 'no-receipt ' || string_agg(distinct status || ':' || reason, ',') ${mine};
         update private.feature_flags set enabled = true where flag = 'messaging';
         ${set("status = 'queued', claimed_at = null")};
         ${posts('old', `${set('expires_at = now()')}; ${tick}`)}
         select 'closed ' || string_agg(distinct status || ':' || reason, ',') ${mine};
         ${posts('no-phone', `delete from private.push_tokens where owner_id = '${a.id}'; do $t$ begin perform private.notify('${a.id}', 'export_failed', 'account/exports', '{}', 'wake-2'); end $t$`)}
         rollback;`,
      ]);
      assert.equal(out.status, 0, out.stderr);
      assert.deepEqual(out.stdout.trim().split('\n').filter(Boolean), [
        'no-secrets 0',
        'sending {"on": true, "automatic": false}',
        'queued 1',
        'url http://127.0.0.1:9/functions/v1/push-dispatch-v1',
        'due 1',
        'waiting 0',
        'claimed 0',
        'lost 1',
        'receipt 1',
        'messaging-off 0',
        'off-lost 0',
        'sending {"on": false, "automatic": true}',
        'off-queued 0',
        'off-receipt 0',
        'no-receipt expired:RECEIPT_UNAVAILABLE',
        'old 0',
        'closed expired:EXPIRED',
        'no-phone 0',
      ]);
      assert.equal(
        scalar(db, `select schedule || ' ' || command from cron.job where jobname = 'push-tick'`),
        '* * * * * select private.push_tick()',
      );
    },
  );

  await check(
    'the deployed function refuses members and, without push credentials, claims nothing and says so',
    async () => {
      const a = await member('function');
      await registered(a);
      notify(a);
      const call = (extra) =>
        h.call('/functions/v1/push-dispatch-v1', { method: 'POST', body: {}, ...extra });
      assert.equal((await call({ token: a.token })).status, 401, 'a member');
      assert.equal((await call({})).status, 401, 'the public key');
      // A token that only claims to be the service role is refused by the gateway's signature check.
      const forged = `x.${Buffer.from('{"role":"service_role"}').toString('base64url')}.y`;
      assert.equal((await call({ token: forged })).status, 401, 'a forged token');
      // The gateway verifies a JWT, so the operator's call carries the local stack's service-role token (never printed).
      const out = await call({ admin: true, token: (await stack()).SERVICE_ROLE_KEY });
      assert.deepEqual([out.status, out.data?.code], [503, 'PUSH_NOT_CONFIGURED']);
      assert.match(out.data.message, /nothing was claimed/i);
      assert.deepEqual(
        deliveries(a).map((d) => [d.status, d.attempts]),
        [['queued', 0]],
      );
    },
  );
}

export const main = (options) => runPlanSuite('push', suite, options);
if (invokedDirectly(import.meta.url)) {
  const [projectDir, expectedApiUrl] = process.argv.slice(2);
  process.exitCode = await main(projectDir ? { projectDir, expectedApiUrl } : {});
}
