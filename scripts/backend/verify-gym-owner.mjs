import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { LOCAL_API_URL, REPO_ROOT, invokedDirectly, localDatabase } from './local-stack.mjs';
import { brief, runSuite } from './identity-harness.mjs';
import {
  activeAccount,
  addMember,
  createGym,
  grantRole,
  noticeVersions,
  purgeGyms,
} from './gym-fixtures.mjs';
import { ok, revision, today } from './g17-fixtures.mjs';

// G17.owner (decision D16): gym_command_v1 carries the id of the account that queued the command, and the server refuses a command
// whose owner id is not the signed-in account, so a sign-out and a new sign-in between the app's account check and the network send
// can never record a payment under another staff member's name. One fixture, packages/domain/fixtures/gym-command-owner.v1.json,
// drives these checks and the domain test of the envelope schema. Every account, gym and amount is synthetic; no amount here is money.

export const FIXTURE = JSON.parse(
  readFileSync(
    new URL('../../packages/domain/fixtures/gym-command-owner.v1.json', import.meta.url),
    'utf8',
  ),
);

export async function suite({ h, check, options }) {
  const notices = await noticeVersions(h);
  const gyms = [];
  const db = localDatabase({
    projectDir: options.projectDir ?? REPO_ROOT,
    expectedApiUrl: options.expectedApiUrl ?? LOCAL_API_URL,
  });
  const sql = (text) => {
    const out = db.psql(['-At', '-c', text]);
    assert.equal(out.status, 0, out.stderr);
    return (out.stdout ?? '').trim();
  };
  try {
    const make = (label) => activeAccount(h, label, notices);
    // The account the request is made as (a manager) and a different account that really holds a role in the same gym (front desk):
    // the one whose name a payment would wrongly carry if the request left under the wrong session.
    const [owner, caller, other, stranger] = await Promise.all(
      ['owner', 'caller', 'other', 'stranger'].map(make),
    );
    const gym = await createGym(h, owner, gyms);
    await grantRole(h, gym, caller, 'manager');
    await grantRole(h, gym, other, 'front_desk');
    const memberId = await addMember(h, gym, owner, 'Owner id fixture member');

    const ownerValue = (token) =>
      ({
        signedIn: { value: caller.id },
        signedInUpper: { value: caller.id.toUpperCase() },
        otherAccount: { value: other.id },
        nilId: { value: '00000000-0000-0000-0000-000000000000' },
        absent: { absent: true },
        null: { value: null },
        number: { value: 7 },
        notAnId: { value: 'not-an-id' },
        empty: { value: '' },
        object: { value: { id: caller.id } },
        braced: { value: `{${caller.id}}` },
        noDashes: { value: caller.id.replaceAll('-', '') },
        trailingSpace: { value: `${caller.id} ` },
        trailingNewline: { value: `${caller.id}\n` },
        array: { value: [caller.id] },
        boolean: { value: true },
      })[token];
    const paymentCommand = async (
      token,
      { id = randomUUID(), paymentId = randomUUID(), amountPaise = 4500 } = {},
    ) => {
      const o = ownerValue(token);
      return {
        paymentId,
        command: {
          id,
          gymId: gym,
          ...('absent' in o ? {} : { ownerId: o.value }),
          kind: 'payment.record',
          payload: {
            memberId,
            expectedRevision: await revision(h, memberId),
            paymentId,
            amountPaise,
            method: 'cash',
            receivedAt: new Date().toISOString(),
            reference: '',
            note: 'Disposable fixture, not actual money',
          },
        },
      };
    };
    const send = (command, user = caller) =>
      h.rpc('gym_command_v1', { p_command: command }, user.token);
    const rows = (paymentId, commandId) => ({
      payments: Number(sql(`select count(*) from public.gym_payments where id='${paymentId}'`)),
      receipts: Number(
        sql(`select count(*) from public.gym_receipts where payment_id='${paymentId}'`),
      ),
      commands: Number(sql(`select count(*) from public.gym_commands where id='${commandId}'`)),
      audit: Number(sql(`select count(*) from public.gym_audit where operation_id='${commandId}'`)),
    });
    const nothingWritten = { payments: 0, receipts: 0, commands: 0, audit: 0 };
    const expectRefusal = (result, expect, what) => {
      const error = FIXTURE.errors[expect];
      assert.equal(result.status, error.httpStatus, `${what}: ${brief(result)}`);
      assert.equal(result.data.code, error.code, `${what}: ${brief(result)}`);
      assert.equal(result.data.hint, error.hint, `${what}: hint is ${result.data.hint}`);
      // The refusal names no account.
      const text = JSON.stringify(result.data);
      for (const id of [caller.id, other.id, owner.id, stranger.id])
        assert.equal(text.includes(id), false, `${what}: the refusal leaks an account id`);
    };
    // A command as it was queued before this change: no owner id, run straight through the core as the caller.
    const sendLegacy = (command) => {
      const claims = Buffer.from(caller.token.split('.')[1], 'base64url').toString('utf8');
      const out = db.psql(
        ['-q', '-At'],
        `begin;\nselect set_config('request.jwt.claims', $c$${claims}$c$, true);\nselect private.gym_command_core($j$${JSON.stringify(command)}$j$::jsonb);\ncommit;\n`,
      );
      assert.equal(out.status, 0, out.stderr);
    };

    for (const vector of FIXTURE.vectors) {
      await check(`owner id vector: ${vector.name}`, async () => {
        const { command, paymentId } = await paymentCommand(vector.owner);
        const result = await send(command);
        if (vector.expect === 'applied') {
          const done = ok(result, 'payment.record');
          assert.match(done.receipt, /^[A-Z0-9]+\/\d{4}\/\d{6}$/);
          assert.deepEqual(rows(paymentId, command.id), {
            payments: 1,
            receipts: 1,
            commands: 1,
            audit: 1,
          });
          // Recorded under the account that sent it, and only that account.
          assert.equal(
            sql(`select actor_id from public.gym_payments where id='${paymentId}'`),
            caller.id,
          );
          assert.equal(
            sql(`select actor_id from public.gym_commands where id='${command.id}'`),
            caller.id,
          );
        } else {
          expectRefusal(result, vector.expect, vector.name);
          assert.deepEqual(rows(paymentId, command.id), nothingWritten, 'nothing was applied');
        }
      });
    }

    await check(
      'a payment queued by one staff member and sent as another who holds a role in the same gym is refused and never applied',
      async () => {
        // The desk account queued this; the request is made as the manager. Without the owner id the manager's name would be on it.
        const { command, paymentId } = await paymentCommand('otherAccount');
        expectRefusal(await send(command), 'mismatch', 'queued by front desk, sent as manager');
        assert.deepEqual(rows(paymentId, command.id), nothingWritten);
        // The same command, sent as the account that queued it, goes through once, under that account's name.
        const asOther = await send(command, other);
        ok(asOther, 'the same command as its own account');
        assert.equal(
          sql(`select actor_id from public.gym_payments where id='${paymentId}'`),
          other.id,
        );
        assert.deepEqual(rows(paymentId, command.id), {
          payments: 1,
          receipts: 1,
          commands: 1,
          audit: 1,
        });
      },
    );

    await check(
      'a mismatch is refused before anything else is looked at: a foreign gym, an unknown kind, a bad payload',
      async () => {
        const foreign = {
          id: randomUUID(),
          gymId: randomUUID(),
          ownerId: other.id,
          kind: 'payment.record',
          payload: {},
        };
        expectRefusal(await send(foreign), 'mismatch', 'a gym that does not exist');
        const unknownKind = {
          id: randomUUID(),
          gymId: gym,
          ownerId: other.id,
          kind: 'no.such.kind',
          payload: {},
        };
        expectRefusal(await send(unknownKind), 'mismatch', 'an unknown kind');
        const strangerCommand = {
          id: randomUUID(),
          gymId: gym,
          ownerId: caller.id,
          kind: 'member.archive',
          payload: {},
        };
        expectRefusal(
          await send(strangerCommand, stranger),
          'mismatch',
          'an account with no role in the gym',
        );
        // With the right owner id the same requests reach the checks that were always there.
        const a = await send({ ...foreign, ownerId: caller.id });
        assert.equal(a.status, 404, brief(a));
        const b = await send({ ...unknownKind, ownerId: caller.id });
        assert.notEqual(b.status, 412, brief(b));
        assert.equal(b.ok, false, brief(b));
      },
    );

    await check(
      'the owner id covers every kind: gym.create under another account creates nothing',
      async () => {
        const newGym = randomUUID();
        gyms.push(newGym);
        const command = {
          id: randomUUID(),
          gymId: newGym,
          ownerId: other.id,
          kind: 'gym.create',
          payload: {
            code: `O${randomUUID().replaceAll('-', '').slice(0, 10).toUpperCase()}`,
            name: 'Owner id gym',
            timezone: 'Asia/Kolkata',
          },
        };
        expectRefusal(await send(command), 'mismatch', 'gym.create as the wrong account');
        assert.equal(sql(`select count(*) from public.gyms where id='${newGym}'`), '0');
        ok(await send({ ...command, ownerId: caller.id }), 'gym.create as its own account');
        assert.equal(sql(`select count(*) from public.gyms where id='${newGym}'`), '1');
      },
    );

    await check('a visit and a member save carry the same rule', async () => {
      const visit = {
        id: randomUUID(),
        gymId: gym,
        ownerId: other.id,
        kind: 'visit.record',
        payload: { memberId, visitId: randomUUID(), occurredAt: new Date().toISOString() },
      };
      expectRefusal(await send(visit), 'mismatch', 'visit.record');
      assert.equal(sql(`select count(*) from public.gym_visits where gym_id='${gym}'`), '0');
      ok(await send({ ...visit, ownerId: caller.id }), 'visit.record as its own account');
      assert.equal(sql(`select count(*) from public.gym_visits where gym_id='${gym}'`), '1');
      const save = {
        id: randomUUID(),
        gymId: gym,
        ownerId: other.id,
        kind: 'member.save',
        payload: {
          memberId: randomUUID(),
          name: 'Never saved',
          ageStatus: 'adult',
          joinedOn: today(),
          noticeVersion: 'dev',
        },
      };
      expectRefusal(await send(save), 'mismatch', 'member.save');
      assert.equal(
        sql(`select count(*) from public.gym_members where gym_id='${gym}' and name='Never saved'`),
        '0',
      );
      ok(await send({ ...save, ownerId: caller.id }), 'member.save as its own account');
      assert.equal(
        sql(`select count(*) from public.gym_members where gym_id='${gym}' and name='Never saved'`),
        '1',
      );
    });

    for (const replay of FIXTURE.replay.cases) {
      await check(`replay: ${replay.name}`, async () => {
        const first = await paymentCommand(replay.firstSentWith);
        let firstResult;
        if (replay.firstSentWith === 'absent') {
          // Sent before this change: it ran through the core with no owner id and its answer was stored.
          sendLegacy(first.command);
          firstResult = JSON.parse(
            sql(`select result from public.gym_commands where id='${first.command.id}'`),
          );
        } else {
          firstResult = ok(await send(first.command), 'first send');
        }
        assert.deepEqual(rows(first.paymentId, first.command.id), {
          payments: 1,
          receipts: 1,
          commands: 1,
          audit: 1,
        });
        const again = (
          await paymentCommand(replay.resentWith, {
            id: first.command.id,
            paymentId: first.paymentId,
          })
        ).command;
        const as = replay.resentAs === 'otherAccount' ? other : caller;
        const result = await send({ ...again, payload: first.command.payload }, as);
        if (replay.expect === 'replayed') {
          assert.deepEqual(
            ok(result, 'the resend'),
            firstResult,
            'the stored result comes back unchanged',
          );
        } else {
          expectRefusal(result, replay.expect, replay.name);
          assert.notDeepEqual(result.data, firstResult);
        }
        // Whatever the answer, still one payment and one receipt.
        assert.deepEqual(rows(first.paymentId, first.command.id), {
          payments: 1,
          receipts: 1,
          commands: 1,
          audit: 1,
        });
      });
    }

    await check(
      'a command that is not a JSON object is refused as missing, whatever it contains',
      async () => {
        for (const value of FIXTURE.nonObjectCommands.values) {
          const result = await h.rpc('gym_command_v1', { p_command: value }, caller.token);
          expectRefusal(result, FIXTURE.nonObjectCommands.expect, JSON.stringify(value));
        }
      },
    );

    await check(
      'no signed-in account at all is refused as a mismatch, and writes nothing',
      async () => {
        const { command, paymentId } = await paymentCommand('signedIn');
        // A session with no subject: auth.uid() is null. The refusal must be the owner refusal, not whatever the core does next.
        for (const ownerId of [caller.id, '00000000-0000-0000-0000-000000000000']) {
          const call = JSON.stringify({ ...command, ownerId });
          const out = db.psql(
            ['-q', '-At'],
            [
              'begin;',
              `select set_config('request.jwt.claims', '{"role":"authenticated"}', true);`,
              'do $t$ declare h text; begin',
              `  perform private.gym_command($j$${call}$j$::jsonb);`,
              "  raise exception 'no refusal';",
              "exception when sqlstate 'PT412' then",
              '  get stacked diagnostics h = pg_exception_hint;',
              "  if h is distinct from 'owner_mismatch' then raise exception 'wrong hint %', h; end if;",
              'end $t$;',
              'rollback;',
              '',
            ].join('\n'),
          );
          assert.equal(out.status, 0, `${out.stderr}`);
        }
        assert.deepEqual(rows(paymentId, command.id), nothingWritten);
        const anonymous = await h.rpc('gym_command_v1', { p_command: command });
        assert.equal(anonymous.ok, false, brief(anonymous));
        assert.deepEqual(rows(paymentId, command.id), nothingWritten);
      },
    );

    await check(
      'only the top-level owner id is the identity: one nested in the payload is neither read nor removed',
      async () => {
        const first = await paymentCommand('signedIn');
        const nested = {
          ...first.command,
          payload: { ...first.command.payload, ownerId: other.id },
        };
        const done = await send(nested);
        if (done.ok) {
          assert.deepEqual(rows(first.paymentId, first.command.id), {
            payments: 1,
            receipts: 1,
            commands: 1,
            audit: 1,
          });
          assert.equal(
            sql(`select actor_id from public.gym_payments where id='${first.paymentId}'`),
            caller.id,
          );
          // The nested key is part of the command's fingerprint, so the same command without it is not the same command.
          const without = await send(first.command);
          assert.equal(without.data.code, '22023', brief(without));
        } else {
          // The core may refuse an unknown payload key; then nothing was applied and the refusal is not an owner refusal.
          assert.notEqual(done.status, 412, brief(done));
          assert.deepEqual(rows(first.paymentId, first.command.id), nothingWritten);
        }
      },
    );

    await check(
      'the owner id is not part of the replay fingerprint, but the rest of the command still is',
      async () => {
        const first = await paymentCommand('signedIn');
        ok(await send(first.command), 'first send');
        const changed = {
          ...first.command,
          payload: { ...first.command.payload, amountPaise: 9900 },
        };
        const result = await send(changed);
        assert.equal(result.ok, false, brief(result));
        assert.equal(
          result.data.code,
          '22023',
          `a reused command id with other input is still refused: ${brief(result)}`,
        );
        assert.deepEqual(rows(first.paymentId, first.command.id), {
          payments: 1,
          receipts: 1,
          commands: 1,
          audit: 1,
        });
        assert.equal(
          sql(`select amount_paise from public.gym_payments where id='${first.paymentId}'`),
          '4500',
        );
      },
    );

    await check(
      'the other command surfaces are unchanged: they still take a command with no owner id',
      async () => {
        const preview = await h.rpc(
          'gym_import_command_v1',
          {
            p_command: {
              id: randomUUID(),
              gymId: gym,
              kind: 'import.preview',
              payload: { batchId: randomUUID(), mode: 'create', fileName: 'x.csv', rows: [] },
            },
          },
          owner.token,
        );
        assert.notEqual(preview.status, 412, brief(preview));
      },
    );
  } finally {
    const problems = await purgeGyms(h, gyms, options);
    if (problems.length) throw new Error(`Fixture cleanup needs attention: ${problems.join('; ')}`);
  }
}

export const main = (options) => runSuite('gym owner id', suite, options);
if (invokedDirectly(import.meta.url)) {
  const [projectDir, expectedApiUrl] = process.argv.slice(2);
  process.exitCode = await main(projectDir ? { projectDir, expectedApiUrl } : {});
}
