import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  JOIN_MATCH_ATTEMPT_LIMIT,
  JOIN_MATCH_CODE_LENGTH,
  JOIN_REFUSAL_REASONS,
  joinCommandResultSchema,
  joinCommandSchema,
  joinMatchCodeForm,
  joinRequestListSchema,
  joinRequestResultSchema,
  joinStatusListSchema,
  joinWithdrawResultSchema,
} from './gymJoin.ts';

const u = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const at = '2026-12-23T09:00:00.000Z';
const accepts = (schema: { safeParse(v: unknown): { success: boolean } }, value: unknown) =>
  schema.safeParse(value).success;
const row = {
  requestId: u(1),
  memberId: u(2),
  memberNumber: 7,
  memberName: 'Asha Rao',
  phoneHint: '+91******1234',
  joinedOn: '2026-12-01',
  requestedAt: at,
  expiresAt: at,
  email: null,
  attemptsLeft: JOIN_MATCH_ATTEMPT_LIMIT,
};

test('a match code is six digits however it is typed', () => {
  assert.equal(JOIN_MATCH_CODE_LENGTH, 6);
  assert.equal(joinMatchCodeForm(' 123 456 '), '123456');
  assert.equal(joinMatchCodeForm('12-34-56x'), '123456');
});

test('every refusal reason is a result, and no refusal carries gym or member details', () => {
  for (const reason of JOIN_REFUSAL_REASONS)
    assert.ok(accepts(joinRequestResultSchema, { status: 'rejected', reason }), reason);
  assert.ok(!accepts(joinRequestResultSchema, { status: 'rejected', reason: 'phone_mismatch' }));
  assert.ok(
    !accepts(joinRequestResultSchema, { status: 'rejected', reason: 'invalid', gymName: 'x' }),
  );
});

test('a pending answer carries the six-digit code to show and nothing about the register', () => {
  const pending = {
    status: 'requested',
    requestId: u(1),
    gymName: 'Iron House',
    matchCode: '004211',
    expiresAt: at,
  };
  assert.ok(accepts(joinRequestResultSchema, pending));
  assert.ok(accepts(joinRequestResultSchema, { ...pending, status: 'pending' }));
  assert.ok(!accepts(joinRequestResultSchema, { ...pending, matchCode: '4211' }));
  assert.ok(!accepts(joinRequestResultSchema, { ...pending, memberName: 'Asha' }));
});

test('the staff list is strict: a match code, account id or invite code is refused', () => {
  assert.ok(accepts(joinRequestListSchema, [row]));
  assert.ok(accepts(joinRequestListSchema, [{ ...row, email: 'a@example.invalid' }]));
  for (const extra of ['matchCode', 'userId', 'inviteCode', 'displayName', 'dateOfBirth'])
    assert.ok(!accepts(joinRequestListSchema, [{ ...row, [extra]: 'x' }]), extra);
});

test('status answers hold the code only as a nullable field and a known status', () => {
  const item = {
    requestId: u(1),
    gymId: u(2),
    gymName: 'Iron House',
    status: 'pending',
    requestedAt: at,
    expiresAt: at,
    matchCode: '000001',
  };
  assert.ok(accepts(joinStatusListSchema, [item]));
  for (const status of ['confirmed', 'declined', 'expired', 'cancelled', 'withdrawn'])
    assert.ok(accepts(joinStatusListSchema, [{ ...item, status, matchCode: null }]), status);
  assert.ok(!accepts(joinStatusListSchema, [{ ...item, status: 'linked' }]));
});

test('staff commands are exactly confirm with a code, decline and unlink', () => {
  const command = (kind: string, payload: unknown) => ({ id: u(1), gymId: u(2), kind, payload });
  assert.ok(
    accepts(joinCommandSchema, command('join.confirm', { requestId: u(3), matchCode: '123456' })),
  );
  assert.ok(!accepts(joinCommandSchema, command('join.confirm', { requestId: u(3) })));
  assert.ok(accepts(joinCommandSchema, command('join.decline', { requestId: u(3) })));
  assert.ok(
    accepts(joinCommandSchema, command('member.unlink', { memberId: u(4), expectedRevision: 2 })),
  );
  assert.ok(!accepts(joinCommandSchema, command('member.unlink', { memberId: u(4) })));
  assert.ok(!accepts(joinCommandSchema, command('join.link', { requestId: u(3) })));
});

test('command answers and the withdraw answer are strict', () => {
  assert.ok(
    accepts(joinCommandResultSchema, { status: 'linked', requestId: u(1), memberId: u(2) }),
  );
  assert.ok(accepts(joinCommandResultSchema, { status: 'code_mismatch', attemptsLeft: 0 }));
  assert.ok(!accepts(joinCommandResultSchema, { status: 'code_mismatch', attemptsLeft: 9 }));
  assert.ok(accepts(joinCommandResultSchema, { status: 'declined', requestId: u(1) }));
  assert.ok(accepts(joinCommandResultSchema, { status: 'unlinked', memberId: u(2) }));
  assert.ok(accepts(joinWithdrawResultSchema, { requestId: u(1), status: 'withdrawn' }));
});

test('real server answers parse against the contract (captured from the join suite)', () => {
  const file = JSON.parse(
    readFileSync(new URL('../fixtures/gym-join-samples.v1.json', import.meta.url), 'utf8'),
  ) as { samples: { rpc: string; data: unknown }[] };
  const schemas = {
    gym_join_request_v1: joinRequestResultSchema,
    gym_join_status_v1: joinStatusListSchema,
    gym_join_withdraw_v1: joinWithdrawResultSchema,
    gym_join_requests_v1: joinRequestListSchema,
    gym_join_command_v1: joinCommandResultSchema,
  } as const;
  for (const sample of file.samples) {
    const schema = schemas[sample.rpc as keyof typeof schemas];
    assert.ok(schema, sample.rpc);
    const parsed = schema.safeParse(sample.data);
    assert.ok(parsed.success, `${sample.rpc}: ${JSON.stringify(parsed.error?.issues)}`);
  }
  assert.deepEqual(
    [...new Set(file.samples.map((s) => s.rpc))].sort(),
    Object.keys(schemas).sort(),
  );
});
