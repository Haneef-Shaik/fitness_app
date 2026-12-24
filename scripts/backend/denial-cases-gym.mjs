import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { today } from './gym-fixtures.mjs';
import { importRows } from './g17-fixtures.mjs';

// One cross-user denial case per gym RPC (verify-denials.mjs; the fields are described in denial-cases-member.mjs). oA owns gym A
// and dA works its desk; oB owns another gym; X belongs to none; M is linked to a gym A register row; J asks to join it.

const STAFF = ['oB', 'X'];
const command = (w, kind, payload, extra = {}) => ({
  p_command: { id: randomUUID(), gymId: w.ids.gym, kind, payload, ...extra },
});

/** A staff read of gym A, refused to another gym's owner and to an outsider; `under` also aims gym A's object id at gym B. */
const staffRead = (rpc, args = () => ({}), more = {}) => ({
  rpc,
  as: 'oA',
  deny: STAFF,
  args: (w) => ({ p_gym: w.ids.gym, ...args(w) }),
  refuses: 'PT404',
  ...more,
});
const foreign = (args) => ({
  attack: (w, user) => [
    { p_gym: w.ids.gym, ...args(w) },
    ...(user.id === w.users.oB.id ? [{ p_gym: w.ids.otherGym, ...args(w) }] : []),
  ],
});
/** A member-of-the-gym read: M is served, an outsider is not. */
const memberRead = (rpc, args, shows) => ({
  rpc,
  as: 'M',
  deny: ['X'],
  args: (w) => ({ p_gym: w.ids.gym, ...args(w) }),
  refuses: 'PT404',
  ...(shows ? { shows } : {}),
});
/** A staff command on gym A. */
const staffCommand = (rpc, kind, payload, more = {}) => ({
  rpc,
  as: 'oA',
  deny: STAFF,
  args: (w, user) =>
    command(w, kind, payload(w), rpc === 'gym_command_v1' ? { ownerId: user.id } : {}),
  refuses: 'PT404',
  changes: true,
  ...more,
});

/** Another gym's owner also sends the command for their own gym, naming gym A's object: the role passes, the object must not. */
const aimedFromOwnGym = (build) => ({
  attack: (w, user) => [
    build(w, user),
    ...(user.id === w.users.oB.id
      ? [build({ ...w, ids: { ...w.ids, gym: w.ids.otherGym } }, user)]
      : []),
  ],
});
/** A staff command that names a gym A object. */
const childCommand = (rpc, kind, payload, more = {}) => {
  const built = staffCommand(rpc, kind, payload, more);
  return { ...built, ...aimedFromOwnGym(built.args) };
};

const account = (w) => ({ p_member: w.ids.member });

export const gymReads = [
  { ...staffRead('gym_account_v1', account), ...foreign(account), refuses: 'PT404' },
  staffRead('gym_dashboard_v1'),
  staffRead('gym_staff_list_v1'),
  staffRead('gym_register_v1', () => ({ p_query: {} })),
  staffRead('gym_jobs_v1', () => ({ p_limit: 20 })),
  {
    ...staffRead('gym_job_get_v1'),
    args: (w) => ({ p_gym: w.ids.gym, p_job: w.ids.job }),
    ...foreign((w) => ({ p_job: w.ids.job })),
  },
  {
    ...staffRead('gym_import_get_v1'),
    args: (w) => ({ p_gym: w.ids.gym, p_batch: w.ids.batch }),
    ...foreign((w) => ({ p_batch: w.ids.batch })),
  },
  staffRead('gym_export_list_v1'),
  {
    ...staffRead('gym_export_get_v1'),
    args: (w) => ({ p_gym: w.ids.gym, p_export: w.ids.gymExport }),
    ...foreign((w) => ({ p_export: w.ids.gymExport })),
  },
  staffRead('gym_offboard_preview_v1'),
  staffRead('gym_poster_v1'),
  staffRead('gym_join_requests_v1'),
  {
    ...staffRead('gym_request_preview_v1'),
    args: (w) => ({ p_gym: w.ids.gym, p_request: w.ids.request }),
    ...foreign((w) => ({ p_request: w.ids.request })),
  },
  staffRead('gym_visits_v1', () => ({
    p_member: null,
    p_status: null,
    p_from: null,
    p_to: null,
    p_limit: 50,
  })),
  staffRead('gym_visit_import_preview_v1', () => ({
    p_device: 'door',
    p_rows: [{ externalEventId: 'qa12-1', memberNumber: 1, occurredAt: new Date().toISOString() }],
  })),
  staffRead('gym_alert_precision_v1', () => ({ p_from: null, p_to: null })),
  staffRead('gym_calls_v1'),
  staffRead('gym_coverage_v1', () => ({ p_days: 14 })),
  { ...staffRead('gym_renewal_reminders_v1', () => ({ p_member: null })) },
  staffRead('gym_programme_templates_v1', () => ({ p_archived: 'include' })),
  {
    ...staffRead('gym_programme_template_v1'),
    args: (w) => ({ p_gym: w.ids.gym, p_template: w.ids.template, p_version: 1 }),
    ...foreign((w) => ({ p_template: w.ids.template, p_version: 1 })),
  },
  staffRead('gym_offers_v1', () => ({ p_member: null, p_status: null })),
  {
    ...staffRead('gym_offer_preview_staff_v1'),
    args: (w) => ({
      p_gym: w.ids.gym,
      p_member: w.ids.member,
      p_template: w.ids.template,
      p_version: 1,
    }),
    ...foreign((w) => ({ p_member: w.ids.member, p_template: w.ids.template, p_version: 1 })),
  },
  {
    ...staffRead('gym_invite_preview_staff_v1'),
    args: (w) => ({ p_gym: w.ids.gym, p_member: w.ids.joinable }),
    ...foreign((w) => ({ p_member: w.ids.joinable })),
  },
  {
    ...staffRead('gym_invites_v1', (w) => ({ p_member: w.ids.invited })),
    label:
      "refused on gym A (PT404); another gym's owner aiming their own gym at this register row gets an empty list",
    ...foreign((w) => ({ p_member: w.ids.invited })),
    refuses: undefined,
    answers: (res) => (res.ok ? JSON.stringify(res.data) === '[]' : res.data?.code === 'PT404'),
  },
  staffRead('gym_messages_v1', () => ({ p_limit: 50 })),
  staffRead('gym_referrals_v1'),
  {
    rpc: 'gym_workspaces_v1',
    as: 'oA',
    deny: ['oB', 'X'],
    args: () => ({}),
    shows: (w) => w.ids.gym,
  },
  {
    rpc: 'gym_my_invites_v1',
    label: 'a staff invitation is listed only to the account it was addressed to',
    as: 'J',
    deny: ['X'],
    args: () => ({}),
    shows: (w) => w.ids.staffInvite,
  },
  {
    rpc: 'gym_join_status_v1',
    as: 'J',
    deny: ['X'],
    args: () => ({}),
    shows: (w) => w.ids.joinRequest,
  },
  memberRead(
    'gym_challenges_v1',
    () => ({}),
    (w) => w.ids.challenge,
  ),
  memberRead('gym_challenge_standings_v1', (w) => ({ p_challenge: w.ids.challenge })),
  memberRead(
    'gym_my_visits_v1',
    () => ({ p_limit: 20 }),
    (w) => w.ids.visitId,
  ),
  memberRead('gym_my_streak_v1', () => ({})),
  memberRead('gym_my_referrals_v1', () => ({})),
  memberRead(
    'my_gym_card_v1',
    () => ({}),
    (w) => w.gymMarker,
  ),
  {
    ...memberRead(
      'my_gym_offers_v1',
      () => ({}),
      (w) => w.ids.offer,
    ),
    refuses: undefined,
    answers: (res) => res.ok && JSON.stringify(res.data) === '[]',
  },
  {
    rpc: 'my_gym_offer_v1',
    as: 'M',
    deny: ['X'],
    args: (w) => ({ p_offer: w.ids.offer }),
    refuses: 'PT404',
  },
];

export const gymWrites = [
  staffCommand('gym_command_v1', 'member.save', () => ({
    memberId: randomUUID(),
    name: 'Fixture adult',
    ageStatus: 'adult',
    joinedOn: today(-3),
    noticeVersion: 'dev',
  })),
  staffCommand(
    'gym_admin_command_v1',
    'gym.update',
    (w) => ({ expectedRevision: w.ids.gymRevision, name: `${w.gymMarker} renamed` }),
    { deny: ['oB', 'X', 'dA'], refuses: ['PT404', '42501'] },
  ),
  staffCommand('gym_import_command_v1', 'import.preview', () => ({
    batchId: randomUUID(),
    mode: 'create',
    fileName: 'denial.csv',
    rows: importRows(1, { prefix: 'Denial import' }),
  })),
  staffCommand('gym_lifecycle_command_v1', 'export.request', () => ({}), {
    deny: ['oB', 'X', 'dA'],
    refuses: ['PT404', '42501'],
  }),
  staffCommand('gym_job_enqueue_v1', 'gym.retention', () => ({ dedupeKey: randomUUID() })),
  staffCommand('gym_poster_command_v1', 'poster.issue', () => ({ revokePrevious: false })),
  childCommand('gym_programme_command_v1', 'template.archive', (w) => ({
    templateId: w.ids.spareTemplate,
  })),
  childCommand('gym_challenge_command_v1', 'challenge.close', (w) => ({
    challengeId: w.ids.spareChallenge,
  })),
  childCommand('gym_alert_command_v1', 'alert.snooze', (w) => ({ alertId: w.ids.alert, days: 7 })),
  childCommand('gym_invite_command_v1', 'invite.revoke', (w) => ({ inviteId: w.ids.spareInvite })),
  childCommand('gym_referral_command_v1', 'referral.record', (w) => ({
    referralId: randomUUID(),
    memberId: w.ids.invited,
    code: w.ids.referralCode,
  })),
  {
    rpc: 'freeze_preview_v1',
    as: 'oA',
    deny: STAFF,
    args: (w) => command(w, 'approve', { memberId: w.ids.member, freezeId: w.ids.freezeId }),
    ...aimedFromOwnGym((w) =>
      command(w, 'approve', { memberId: w.ids.member, freezeId: w.ids.freezeId }),
    ),
    refuses: 'PT404',
  },
  childCommand('freeze_command_v1', 'reject', (w) => ({
    memberId: w.ids.member,
    freezeId: w.ids.freezeId,
    requestRevision: w.ids.freezeRevision,
    reason: 'Fixture rejection',
  })),
  {
    rpc: 'gym_challenge_member_v1',
    as: 'M',
    deny: ['X'],
    args: (w) =>
      command(w, 'challenge.join', { challengeId: w.ids.challenge, noticeVersion: 'dev' }),
    refuses: 'PT404',
    changes: true,
  },
  {
    rpc: 'gym_checkin_v1',
    as: 'M',
    deny: ['X'],
    args: (w) =>
      command(w, 'visit.checkin', {
        visitId: randomUUID(),
        occurredAt: new Date().toISOString(),
        clientNow: new Date().toISOString(),
        poster: w.ids.poster,
        locationBand: 'inside',
      }),
    refuses: 'PT404',
    changes: true,
  },
  {
    rpc: 'gym_utility_set_v1',
    as: 'M',
    deny: ['X'],
    args: (w) => ({ p_gym: w.ids.gym, p_enabled: false }),
    refuses: 'PT404',
    changes: true,
  },
  {
    rpc: 'gym_offer_accept_v1',
    as: 'M',
    deny: ['X'],
    args: (w) => ({ p_offer: w.ids.offer }),
    refuses: 'PT404',
    changes: true,
  },
  {
    rpc: 'my_programme_sources_v1',
    as: 'M',
    deny: ['X'],
    args: () => ({}),
    shows: (w) => w.ids.offer,
  },
  {
    rpc: 'gym_offer_decline_v1',
    as: 'M',
    deny: ['X'],
    args: (w) => ({ p_offer: w.ids.spareOffer }),
    refuses: 'PT404',
    changes: true,
  },
  {
    rpc: 'gym_join_withdraw_v1',
    as: 'J',
    deny: ['X'],
    args: (w) => ({ p_request: w.ids.joinRequest }),
    refuses: 'PT404',
    changes: true,
  },
  {
    rpc: 'gym_join_request_v1',
    label: 'a wrong code joins nothing',
    as: 'J',
    deny: ['X'],
    args: (w) => ({ p_token: w.ids.joinCode, p_notice: 'dev', p_share_email: false }),
    attack: () => [{ p_token: 'AAAA-BBBB-CCCC', p_notice: 'dev', p_share_email: false }],
    answers: (res) => res.ok && res.data?.status === 'rejected',
    proof: (data, w) => {
      w.ids.pendingJoin = data.requestId;
    },
  },
  childCommand('gym_join_command_v1', 'join.decline', (w) => ({ requestId: w.ids.pendingJoin })),
  {
    rpc: 'gym_invite_lookup_v1',
    // The code is the secret: whoever holds it is told the gym's name and the expiry, and nothing about any person.
    label: 'a wrong code tells nothing; a valid one tells the gym name and expiry only',
    as: 'P',
    deny: ['X'],
    args: (w) => ({ p_token: w.ids.inviteCode }),
    attack: () => [{ p_token: 'AAAA-BBBB-CCCC' }],
    answers: (res) => res.ok && res.data?.status === 'invalid',
    proof: (data) => assert.deepEqual(Object.keys(data).sort(), ['expiresAt', 'gymName', 'status']),
  },
  {
    rpc: 'gym_invite_claim_v1',
    label: "another account cannot claim an invitation addressed to someone else's phone",
    as: 'P',
    deny: ['X'],
    args: (w) => ({ p_token: w.ids.inviteCode, p_notice: 'dev' }),
    answers: (res) => res.ok && res.data?.status !== 'linked',
    changes: true,
  },
  {
    rpc: 'gym_staff_claim_v1',
    label: 'a staff invitation is claimed only by the address it names',
    as: 'J',
    deny: ['X'],
    args: (w) => ({ p_invite: w.ids.staffInvite }),
    refuses: 'PT404',
    changes: true,
  },
];

export const gymEndings = [
  {
    rpc: 'gym_unlink_v1',
    label: "an outsider cannot end another member's gym link",
    as: 'M',
    deny: ['X'],
    args: (w) => ({ p_gym: w.ids.gym }),
    refuses: 'PT404',
    changes: true,
  },
  {
    rpc: 'gym_export_file_v1',
    as: 'oA',
    deny: STAFF,
    args: (w) => ({ p_gym: w.ids.gym, p_export: w.ids.gymExport, p_file: w.ids.gymExportFile }),
    attack: (w, user) => [
      { p_gym: w.ids.gym, p_export: w.ids.gymExport, p_file: w.ids.gymExportFile },
      ...(user.id === w.users.oB.id
        ? [{ p_gym: w.ids.otherGym, p_export: w.ids.gymExport, p_file: w.ids.gymExportFile }]
        : []),
    ],
    refuses: 'PT404',
  },
];
