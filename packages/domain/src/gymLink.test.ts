import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  GYM_CLAIM_REASONS,
  GYM_INVITE_CODE_ALPHABET,
  STAFF_ONLY_MEMBER_FIELDS,
  claimReasonSchema,
  formatInviteCode,
  gymMessagesSchema,
  gymUnlinkResultSchema,
  gymUtilitySetResultSchema,
  inviteClaimInputSchema,
  inviteClaimResultSchema,
  inviteCodeForm,
  inviteCodeShapeOk,
  inviteCommandSchema,
  inviteListItemSchema,
  inviteLookupResultSchema,
  invitePreviewSchema,
  inviteRevokeResultSchema,
  inviteSendResultSchema,
  messagePurposeDecision,
  myGymCardMemberSchema,
  myGymCardSchema,
} from './gymLink.ts';

const u = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const at = '2026-12-22T09:00:00.000Z';
const ok = (schema: { safeParse(v: unknown): { success: boolean } }, value: unknown) =>
  schema.safeParse(value).success;

interface PurposeRow {
  name: string;
  purpose: string | null;
  templateClass: string | null;
  source: string | null;
  allowed: boolean;
  hint?: string;
}
const fixture = JSON.parse(
  readFileSync(new URL('../fixtures/message-purpose.v1.json', import.meta.url), 'utf8'),
) as { rows: PurposeRow[] };

test('the purpose guard reference answers every fixture row as the SQL guard does', () => {
  assert.ok(fixture.rows.length >= 15);
  for (const row of fixture.rows) {
    const out = messagePurposeDecision(row.purpose, row.templateClass, row.source);
    assert.equal(out.allowed, row.allowed, row.name);
    if (!row.allowed) assert.equal((out as { hint: string }).hint, row.hint, row.name);
  }
});

test('the purpose guard never lets marketing reach a gym-supplied number and fails closed on anything unknown', () => {
  for (const purpose of ['invite', 'receipt', 'renewal', 'exit_followup', 'marketing'])
    for (const templateClass of ['utility', 'marketing'])
      if (purpose === 'marketing' || templateClass === 'marketing')
        assert.equal(messagePurposeDecision(purpose, templateClass, 'gym_supplied').allowed, false);
  const unknown: [string | null, string | null, string | null][] = [
    [null, 'utility', 'member_verified'],
    ['invite', null, 'member_verified'],
    ['invite', 'utility', null],
    ['promo', 'utility', 'member_verified'],
    ['invite', 'bulk', 'member_verified'],
    ['invite', 'utility', 'scraped'],
  ];
  for (const args of unknown)
    assert.deepEqual(messagePurposeDecision(...args), {
      allowed: false,
      hint: 'message_purpose_unknown',
    });
});

test('invite codes: the form drops separators, case and spaces, and the shape check needs 12 letters from the alphabet', () => {
  assert.equal(inviteCodeForm(' abcd-efgh jklm '), 'ABCDEFGHJKLM');
  assert.equal(formatInviteCode('abcdefghjklm'), 'ABCD-EFGH-JKLM');
  assert.equal(formatInviteCode('abcde'), 'ABCD-E');
  assert.equal(formatInviteCode(''), '');
  assert.ok(inviteCodeShapeOk('abcd-efgh-jklm'));
  assert.ok(inviteCodeShapeOk('2345-6789-ABCD'));
  assert.equal(inviteCodeShapeOk('ABCD-EFGH-JKL'), false);
  assert.equal(inviteCodeShapeOk('ABCD-EFGH-JKLMN'), false);
  assert.equal(inviteCodeShapeOk('ABCD-EFGH-JKL0'), false);
  assert.equal(inviteCodeShapeOk('ABCD-EFGH-JKLI'), false);
  assert.equal(new Set(GYM_INVITE_CODE_ALPHABET).size, 32);
  assert.ok(!/[01OI]/.test(GYM_INVITE_CODE_ALPHABET));
});

test('claim reasons are the closed set the SQL claim returns, and the claim result has no way to name another person', () => {
  assert.deepEqual([...GYM_CLAIM_REASONS].sort(), [
    'contact_gym',
    'duplicate_identity',
    'expired',
    'invalid',
    'not_adult',
    'phone_mismatch',
    'phone_unverified',
  ]);
  assert.ok(ok(claimReasonSchema, 'not_adult'));
  assert.equal(ok(claimReasonSchema, 'linked_to_someone_else'), false);
  assert.ok(ok(inviteClaimResultSchema, { status: 'rejected', reason: 'contact_gym' }));
  assert.equal(
    ok(inviteClaimResultSchema, { status: 'rejected', reason: 'contact_gym', memberId: u(1) }),
    false,
  );
  assert.ok(
    ok(inviteClaimResultSchema, { status: 'linked', gymId: u(1), memberId: u(2), gymName: 'G' }),
  );
  assert.ok(
    ok(inviteClaimResultSchema, {
      status: 'already_linked',
      gymId: u(1),
      memberId: u(2),
      gymName: 'G',
    }),
  );
  assert.equal(ok(inviteClaimResultSchema, { status: 'linked' }), false);
  assert.ok(ok(inviteClaimInputSchema, { token: 'ABCD-EFGH-JKLM', noticeVersion: 'v1' }));
  assert.equal(ok(inviteClaimInputSchema, { token: '', noticeVersion: 'v1' }), false);
  assert.equal(
    ok(inviteClaimInputSchema, { token: 'x', noticeVersion: 'v1', phone: '+91' }),
    false,
  );
});

test('invite lookup answers valid, invalid or expired, and a valid one carries only the gym name and the end time', () => {
  assert.ok(ok(inviteLookupResultSchema, { status: 'valid', gymName: 'G', expiresAt: at }));
  assert.ok(ok(inviteLookupResultSchema, { status: 'invalid' }));
  assert.ok(ok(inviteLookupResultSchema, { status: 'expired' }));
  assert.equal(
    ok(inviteLookupResultSchema, { status: 'valid', gymName: 'G', expiresAt: at, memberName: 'A' }),
    false,
  );
  assert.equal(ok(inviteLookupResultSchema, { status: 'revoked' }), false);
});

test('invite commands: send and revoke are strict envelopes, and the revision, preview hash and notice are required to send', () => {
  const send = {
    id: u(1),
    gymId: u(2),
    kind: 'invite.send',
    payload: {
      memberId: u(3),
      inviteId: u(4),
      expectedRevision: 1,
      previewHash: 'abc',
      noticeVersion: 'v1',
    },
  };
  assert.ok(ok(inviteCommandSchema, send));
  assert.ok(
    ok(inviteCommandSchema, { ...send, kind: 'invite.revoke', payload: { inviteId: u(4) } }),
  );
  for (const key of ['memberId', 'inviteId', 'expectedRevision', 'previewHash', 'noticeVersion'])
    assert.equal(
      ok(inviteCommandSchema, {
        ...send,
        payload: { ...send.payload, [key]: undefined },
      }),
      false,
      key,
    );
  assert.equal(
    ok(inviteCommandSchema, { ...send, payload: { ...send.payload, phone: '+91' } }),
    false,
  );
  assert.equal(ok(inviteCommandSchema, { ...send, kind: 'invite.resend' }), false);
  assert.equal(
    ok(inviteCommandSchema, { ...send, payload: { ...send.payload, expectedRevision: 0 } }),
    false,
  );
  assert.ok(
    ok(inviteSendResultSchema, {
      inviteId: u(4),
      memberId: u(3),
      status: 'queued',
      expiresAt: at,
      messageId: u(5),
    }),
  );
  assert.ok(ok(inviteRevokeResultSchema, { inviteId: u(4), status: 'revoked' }));
  assert.ok(ok(inviteRevokeResultSchema, { inviteId: u(4), status: 'expired' }));
  assert.equal(ok(inviteRevokeResultSchema, { inviteId: u(4), status: 'claimed' }), false);
});

const preview = {
  eligible: true,
  blockers: [],
  expectedRevision: 2,
  previewHash: 'abc',
  recipient: '+91******1234',
  nextAllowedAt: null,
  live: null,
  message: {
    purpose: 'invite',
    language: 'en',
    templateVersion: 1,
    authorizationBasis: 'utility_enrollment_notice',
    text: 'Hello',
    validDays: 7,
  },
};
test('the staff invite preview and list carry no token, claimant or full number', () => {
  assert.ok(ok(invitePreviewSchema, preview));
  assert.ok(
    ok(invitePreviewSchema, {
      ...preview,
      eligible: false,
      blockers: ['no_phone', 'resend_cooldown'],
      recipient: null,
      nextAllowedAt: at,
      live: { id: u(1), status: 'sent', createdAt: at, expiresAt: at },
    }),
  );
  assert.equal(ok(invitePreviewSchema, { ...preview, token: 'ABCD' }), false);
  assert.equal(ok(invitePreviewSchema, { ...preview, blockers: ['unknown'] }), false);
  const item = {
    id: u(1),
    memberId: u(2),
    status: 'delivered',
    createdAt: at,
    expiresAt: at,
    claimedAt: null,
    revokedAt: null,
    message: {
      status: 'delivered',
      reason: null,
      sentAt: at,
      deliveredAt: at,
      failedAt: null,
      costPaise: 0,
    },
    phoneMismatch: false,
  };
  assert.ok(ok(inviteListItemSchema, item));
  assert.ok(ok(inviteListItemSchema, { ...item, message: null }));
  assert.equal(ok(inviteListItemSchema, { ...item, claimedBy: u(9) }), false);
  assert.equal(ok(inviteListItemSchema, { ...item, status: 'sending' }), false);
});

test('the owner message list carries status, reason, times and cost, never the text or a number', () => {
  const message = {
    id: u(1),
    memberId: u(2),
    purpose: 'invite',
    status: 'sent',
    reason: null,
    channel: 'sms',
    provider: 'test',
    attempts: 1,
    recipientHint: '+91******1234',
    costPaise: 0,
    createdAt: at,
    sentAt: at,
    deliveredAt: null,
    failedAt: null,
  };
  assert.ok(ok(gymMessagesSchema, { messages: [message], spendPaise: 0 }));
  assert.ok(ok(gymMessagesSchema, { messages: [], spendPaise: 0 }));
  assert.equal(
    ok(gymMessagesSchema, { messages: [{ ...message, body: 'x' }], spendPaise: 0 }),
    false,
  );
  assert.equal(
    ok(gymMessagesSchema, { messages: [{ ...message, provider: 'twilio' }], spendPaise: 0 }),
    false,
  );
  assert.equal(
    ok(gymMessagesSchema, { messages: [{ ...message, status: 'unknown' }], spendPaise: 0 }),
    false,
  );
});

const cardMember = {
  id: u(1),
  gym_id: u(2),
  number: 7,
  name: 'A',
  phone: null,
  email: null,
  age_status: 'adult',
  joined_on: '2026-01-01',
  notice_version: 'v1',
  linked_user_id: u(3),
  archived: false,
  revision: 3,
  created_at: at,
  updated_at: at,
};
const card = {
  member: cardMember,
  gym: { id: u(2), name: 'G', code: 'G1', timezone: 'Asia/Kolkata' },
  permissions: { operationalLinkSince: at, noticeVersion: 'v1', utilityMessages: true },
  memberships: [],
  charges: [],
  adjustments: [],
  payments: [],
  receipts: [],
  principal: [],
  allocations: [],
  visits: [],
  balance: {},
};
test('H1: the linked member card has no staff-only field and refuses one if it appears', () => {
  assert.deepEqual([...STAFF_ONLY_MEMBER_FIELDS], ['notes', 'tags', 'external_id']);
  assert.ok(ok(myGymCardMemberSchema, cardMember));
  assert.ok(ok(myGymCardSchema, card));
  for (const field of STAFF_ONLY_MEMBER_FIELDS) {
    assert.equal(
      ok(myGymCardMemberSchema, { ...cardMember, [field]: field === 'tags' ? [] : 'x' }),
      false,
      field,
    );
    assert.equal(
      ok(myGymCardSchema, { ...card, member: { ...cardMember, [field]: 'x' } }),
      false,
      field,
    );
  }
  assert.equal(ok(myGymCardSchema, { ...card, requests: [] }), false);
  assert.equal(
    ok(myGymCardSchema, { ...card, permissions: { ...card.permissions, staffNote: 'x' } }),
    false,
  );
  assert.ok(
    ok(myGymCardSchema, {
      ...card,
      permissions: { operationalLinkSince: null, noticeVersion: null, utilityMessages: false },
    }),
  );
});

test('utility opt-out and unlink results are strict', () => {
  assert.ok(ok(gymUtilitySetResultSchema, { gymId: u(1), utilityMessages: false }));
  assert.equal(ok(gymUtilitySetResultSchema, { gymId: u(1) }), false);
  assert.ok(ok(gymUnlinkResultSchema, { gymId: u(1), status: 'unlinked' }));
  assert.equal(ok(gymUnlinkResultSchema, { gymId: u(1), status: 'linked' }), false);
});
