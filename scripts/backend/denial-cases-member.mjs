import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { addDays, operation } from './plans-harness.mjs';
import { exercise } from './logging-harness.mjs';

// One cross-user denial case per member RPC (verify-denials.mjs). M is the member whose data is at stake and X the outsider.
//   rpc      the function;  label  the test name (default: what the attack is)
//   as       who makes the same call successfully (the positive control: the arguments are valid, so a refusal is the guard)
//   deny     who must get nothing
//   args     (w, user) => the arguments;  attack  (w, user) => argument sets for the denied callers (default [args])
//   refuses  the SQLSTATE every denied call gets;  answers (res) => assert, for a function that answers instead of raising;
//            neither: the function has no id to aim at, so the denied caller is served their own data and only that
//   shows    (w) => a string the positive control's answer holds and no denied answer may
//   differs  the two answers are not equal (for a function whose answer names nothing)
//   changes  the positive control changes M's (or the gym's) rows, and the denied calls did not
// Order matters: reads first, then writes, then the calls that end something.

const zone = 'Asia/Kolkata';
const op = (w, user, kind, entityId, base, payload) => ({
  p_operation: operation(user, kind, entityId, base, payload),
});

export const memberReads = [
  { rpc: 'account_deletion_preview_v1', as: 'M', deny: ['X'], args: () => ({}), differs: true },
  { rpc: 'account_exports_v1', as: 'M', deny: ['X'], args: () => ({}), shows: (w) => w.ids.export },
  {
    rpc: 'account_export_get_v1',
    as: 'M',
    deny: ['X'],
    args: (w) => ({ p_export: w.ids.export }),
    refuses: 'PT404',
  },
  {
    rpc: 'ai_analyses_v1',
    as: 'M',
    deny: ['X'],
    args: () => ({ p_limit: 30 }),
    shows: (w) => w.ids.analysis,
  },
  {
    rpc: 'ai_analysis_v1',
    as: 'M',
    deny: ['X'],
    args: (w) => ({ p_id: w.ids.analysis }),
    refuses: 'PT404',
  },
  { rpc: 'ai_food_status_v1', as: 'M', deny: ['X'], args: () => ({}), differs: true },
  { rpc: 'pro_status_v1', as: 'M', deny: ['X'], args: () => ({}), differs: true },
  { rpc: 'goal_progress_v1', as: 'M', deny: ['X'], args: () => ({}), shows: (w) => w.ids.goal },
  { rpc: 'list_favourites_v1', as: 'M', deny: ['X'], args: () => ({}), shows: (w) => w.ids.food },
  {
    rpc: 'list_programmes_v1',
    as: 'M',
    deny: ['X'],
    args: () => ({ p_archived: 'include' }),
    shows: (w) => w.marker,
  },
  {
    rpc: 'my_sessions_v1',
    as: 'M',
    deny: ['X'],
    args: () => ({}),
    shows: (w) => w.ids.authSession,
  },
  {
    rpc: 'notifications_v1',
    as: 'M',
    deny: ['X'],
    args: () => ({ p_limit: 20, p_before: null }),
    shows: (w) => w.ids.notification,
  },
  { rpc: 'recent_items_v1', as: 'M', deny: ['X'], args: () => ({ p_limit: 20 }), differs: true },
  {
    rpc: 'schedule_v1',
    as: 'M',
    deny: ['X'],
    args: (w) => ({ p_from: w.date, p_to: addDays(w.date, 7) }),
    shows: (w) => w.ids.programme,
  },
  {
    rpc: 'occurrence_options_v1',
    as: 'M',
    deny: ['X'],
    args: () => ({ p_at: new Date().toISOString() }),
    shows: (w) => w.ids.programme,
  },
  {
    rpc: 'previous_session_v1',
    as: 'M',
    deny: ['X'],
    args: (w) => ({
      p_before: new Date().toISOString(),
      p_exclude_session: null,
      p_day_id: null,
      p_exercise_id: exercise.id,
      p_muscle: null,
    }),
    shows: (w) => w.ids.session,
  },
  {
    rpc: 'training_summary_v1',
    as: 'M',
    deny: ['X'],
    args: (w) => ({ p_from: addDays(w.date, -7), p_to: w.date }),
    differs: true,
  },
  {
    rpc: 'training_records_v1',
    as: 'M',
    deny: ['X'],
    args: () => ({ p_exercise_id: exercise.id }),
    shows: (w) => w.ids.session,
  },
  {
    rpc: 'diary_summary_v1',
    as: 'M',
    deny: ['X'],
    args: (w) => ({ p_from: w.date, p_to: w.date }),
    differs: true,
  },
  {
    rpc: 'body_trend_v1',
    as: 'M',
    deny: ['X'],
    args: (w) => ({ p_metric: 'weight', p_date: w.date }),
    differs: true,
  },
  {
    rpc: 'target_preview_v1',
    as: 'M',
    deny: ['X'],
    args: (w) => ({ p_effective: w.date }),
    differs: true,
  },
  {
    rpc: 'copy_preview_v1',
    as: 'M',
    deny: ['X'],
    args: (w) => ({
      p_source_date: w.date,
      p_source_category: 'lunch',
      p_destination_date: addDays(w.date, 1),
      p_destination_category: 'lunch',
      p_timezone: zone,
    }),
    shows: (w) => w.ids.meal,
  },
  { rpc: 'image_usage_v1', as: 'M', deny: ['X'], args: () => ({}), differs: true },
  {
    rpc: 'search_exercises_v1',
    as: 'M',
    deny: ['X'],
    args: (w) => ({
      p_query: w.marker,
      p_archived: 'include',
      p_equipment: null,
      p_muscle: null,
      p_scope: 'all',
      p_limit: 20,
    }),
    shows: (w) => w.ids.customExercise,
  },
  {
    rpc: 'search_foods_v1',
    as: 'M',
    deny: ['X'],
    args: (w) => ({
      p_query: w.marker,
      p_kind: 'food',
      p_scope: 'all',
      p_archived: 'include',
      p_limit: 20,
    }),
    shows: (w) => w.ids.food,
  },
  {
    rpc: 'search_catalogue_v1',
    label: "the shared catalogue never answers with a member's own food",
    as: 'M',
    deny: ['X'],
    args: (w) => ({ p_query: w.marker, p_limit: 20 }),
  },
];

export const memberWrites = [
  {
    rpc: 'image_access_v1',
    as: 'M',
    deny: ['X'],
    args: (w) => ({ p_asset_id: w.ids.photoAsset, p_purpose: 'download' }),
    refuses: 'PT404',
  },
  {
    rpc: 'finalize_upload_v1',
    label:
      "another member's reserved upload does not exist; its owner is told it needs the content check",
    as: 'M',
    deny: ['X'],
    args: (w) => ({ p_asset_id: w.ids.asset }),
    refuses: 'PT404',
    ownerRefused: '22023',
  },
  {
    rpc: 'upload_intent_v1',
    label: "reusing another member's operation id reserves nothing of theirs",
    as: 'M',
    deny: ['X'],
    args: (w) => ({
      p_operation_id: w.ids.uploadOperation,
      p_bytes: 1000,
      p_content_type: 'image/jpeg',
      p_purpose: 'progress_photo',
      p_variant: 'original',
    }),
    // The same answer as the first time: nothing new is reserved, and the denied caller never saw the asset.
    proof: (data, w) => assert.equal(data.assetId, w.ids.uploadAsset),
  },
  {
    rpc: 'ai_submit_v1',
    label: "another member's photo and analysis id cannot be submitted",
    as: 'M',
    deny: ['X'],
    args: (w) => ({
      p_request: {
        id: w.ids.submitted,
        operationId: randomUUID(),
        kind: 'text',
        text: 'two rotis',
        date: w.date,
        category: 'lunch',
        timezone: zone,
      },
    }),
    attack: (w) =>
      [
        { id: w.ids.analysis, operationId: randomUUID(), kind: 'text', text: 'x' },
        { id: randomUUID(), operationId: randomUUID(), kind: 'photo', assetId: w.ids.photoAsset },
      ].map((extra) => ({
        p_request: { date: w.date, category: 'lunch', timezone: zone, ...extra },
      })),
    // "Analysis already exists" and "Upload the photo first"; M's own call below shows the arguments are good.
    refuses: '22023',
    changes: true,
  },
  {
    rpc: 'ai_confirm_v1',
    as: 'M',
    deny: ['X'],
    args: (w) => ({
      p_command: { operationId: randomUUID(), analysisId: w.ids.ready, items: w.ids.readyItems },
    }),
    refuses: 'PT404',
    changes: true,
  },
  {
    rpc: 'ai_cancel_v1',
    as: 'M',
    deny: ['X'],
    args: (w) => ({ p_id: w.ids.submitted }),
    refuses: 'PT404',
    changes: true,
  },
  {
    rpc: 'ai_retry_v1',
    as: 'M',
    deny: ['X'],
    args: (w) => ({ p_id: w.ids.failed, p_new_id: randomUUID(), p_operation_id: randomUUID() }),
    refuses: 'PT404',
    changes: true,
  },
  {
    rpc: 'ai_dismiss_v1',
    as: 'M',
    deny: ['X'],
    args: (w) => ({ p_id: w.ids.dismissable }),
    refuses: 'PT404',
    changes: true,
  },
  {
    rpc: 'ai_delete_v1',
    as: 'M',
    deny: ['X'],
    args: (w) => ({ p_id: w.ids.analysis }),
    refuses: 'PT404',
    changes: true,
  },
  {
    rpc: 'ai_consent_set_v1',
    label: "one member's withdrawal leaves another's permission and jobs alone",
    as: 'M',
    deny: ['X'],
    args: () => ({ p_decision: 'withdrawn' }),
    changes: true,
  },
  {
    rpc: 'account_export_file_v1',
    as: 'M',
    deny: ['X'],
    args: (w) => ({ p_export: w.ids.export, p_file: w.ids.exportFile }),
    refuses: 'PT404',
  },
  {
    rpc: 'account_export_request_v1',
    label: "reusing another member's operation id returns nothing of theirs",
    as: 'M',
    deny: ['X'],
    args: (w) => ({ p_operation_id: w.ids.exportOperation }),
    proof: (data, w) => assert.equal(data.jobId, w.ids.exportJob),
  },
  {
    rpc: 'apply_operation_v1',
    label: "no operation acts as another member or on another member's record",
    as: 'M',
    deny: ['X'],
    args: (w, user) => op(w, user, 'body.delete', w.ids.body, 2, {}),
    attack: (w, user) => [
      {
        p_operation: {
          ...op(w, user, 'body.delete', w.ids.body, 2, {}).p_operation,
          ownerId: w.users.M.id,
        },
      },
      op(w, user, 'body.delete', w.ids.body, 2, {}),
      op(w, user, 'session.delete', w.ids.session, w.ids.sessionRevision + 1, {}),
      op(w, user, 'programme.archive', w.ids.programme, w.ids.revision, {}),
      op(w, user, 'meal.delete', w.ids.meal, 1, {}),
    ],
    refuses: ['42501', '40001', 'PT404', 'P0002', '22023'],
    changes: true,
  },
  {
    rpc: 'reschedule_occurrence_v1',
    as: 'M',
    deny: ['X'],
    args: (w) => ({
      p_id: w.ids.moved.id,
      p_revision: w.ids.moved.revision,
      p_date: w.ids.moved.to,
    }),
    refuses: ['42501', 'P0002', 'PT404'],
    changes: true,
  },
  {
    rpc: 'schedule_programme_v1',
    as: 'M',
    deny: ['X'],
    args: (w) => ({
      p_id: w.ids.programme,
      p_version: w.ids.revision,
      p_effective: addDays(w.date, 2),
      p_timezone: zone,
    }),
    refuses: ['42501', 'P0002', 'PT404'],
    changes: true,
  },
  { rpc: 'refresh_schedules_v1', as: 'M', deny: ['X'], args: () => ({}) },
  {
    rpc: 'account_password_set_v1',
    label: "takes no argument: a caller learns only about their own account's password",
    as: 'M',
    deny: ['X'],
    args: () => ({}),
  },
  {
    rpc: 'import_history_v1',
    label: "an import cannot take another member's exercise or record ids",
    as: 'M',
    deny: ['X'],
    args: (w) => ({ p_import: w.ids.history, p_apply: true }),
    attack: (w) => [{ p_import: w.ids.stolenHistory, p_apply: true }],
    refuses: '42501',
    changes: true,
  },
  {
    rpc: 'notifications_mark_all_read_v1',
    as: 'M',
    deny: ['X'],
    args: () => ({}),
    changes: true,
  },
  {
    rpc: 'notification_mark_v1',
    as: 'M',
    deny: ['X'],
    args: (w) => ({ p_id: w.ids.notification, p_read: false }),
    refuses: 'PT404',
    changes: true,
  },
  {
    rpc: 'push_device_register_v1',
    label: "registering a device changes only the caller's own",
    as: 'M',
    deny: ['X'],
    args: (w, user) => ({
      p_token: `ExponentPushToken[${user.id.slice(0, 18)}]`,
      p_platform: 'android',
    }),
    changes: true,
  },
  { rpc: 'push_device_unregister_v1', as: 'M', deny: ['X'], args: () => ({}), changes: true },
  {
    rpc: 'update_preferences_v1',
    as: 'M',
    deny: ['X'],
    args: () => ({ p: { weightUnit: 'lb', theme: 'dark' } }),
    changes: true,
  },
  {
    rpc: 'save_setup_step_v1',
    as: 'M',
    deny: ['X'],
    args: () => ({
      p_step: 'units',
      p_answers: { weightUnit: 'kg', lengthUnit: 'in', timezone: zone },
    }),
    changes: true,
  },
  ...['complete_onboarding', 'complete_onboarding_v1'].map((rpc) => ({
    rpc,
    label: "activation writes only the caller's own profile",
    as: 'M',
    deny: ['X'],
    args: (w) => ({
      p_name: 'Fixture adult',
      p_dob: '1990-05-01',
      p_timezone: zone,
      p_locale: 'en',
      p_terms: w.notices.terms,
      p_privacy: w.notices.privacy,
    }),
  })),
  {
    rpc: 'begin_identity_link_v1',
    label: "a link intent is filed under the caller's own account",
    as: 'M',
    deny: ['X'],
    args: () => ({ p_provider: 'google', p_subject: 'qa12-subject' }),
    changes: true,
  },
  {
    rpc: 'analytics_record_v1',
    label: 'an event naming another member is recorded for nobody',
    as: 'M',
    deny: ['X'],
    args: (w) => ({
      p_event: 'paywall_opened',
      p_operation_id: randomUUID(),
      p_user: w.users.M.id,
    }),
    answers: (res) => res.ok && res.data === false,
  },
  {
    rpc: 'asset_purge_target_v1',
    as: 'M',
    deny: ['X'],
    args: (w) => ({ p_asset_id: w.ids.asset }),
    refuses: 'PT404',
    changes: true,
  },
  {
    rpc: 'asset_purged_v1',
    as: 'M',
    deny: ['X'],
    args: (w) => ({ p_asset_id: w.ids.asset }),
    refuses: 'PT404',
    changes: true,
  },
];

export const memberEndings = [
  {
    rpc: 'revoke_session_v1',
    as: 'M',
    deny: ['X'],
    args: (w) => ({ p_session: w.ids.secondSession }),
    refuses: 'PT404',
    changes: true,
  },
  {
    rpc: 'account_deletion_request_v1',
    label: "a deletion request deletes only the caller's own account",
    as: 'M',
    // An account of its own: its call is not refused, it deletes that account and no other.
    deny: ['D'],
    prepare: async (w) => {
      w.users.D = await w.account('qa12-deleter');
    },
    args: (w) => ({ p_operation_id: w.ids.deletionOperation, p_confirmed: true, p_source: 'app' }),
    attack: () => [{ p_operation_id: randomUUID(), p_confirmed: true, p_source: 'app' }],
    changes: true,
  },
  {
    rpc: 'account_status_v1',
    label: 'a disabled account shows in its own status only',
    // A disabled account of its own, so that its answer is not the outsider's.
    as: 'S',
    deny: ['X'],
    args: () => ({}),
    differs: true,
    prepare: async (w) => {
      w.users.S = await w.account('qa12-disabled');
      w.sql(
        `update auth.users set banned_until = now() + interval '1 day' where id = '${w.users.S.id}'`,
      );
    },
  },
];

/** Public by design: no session, and nothing about the account but whether it was erased (PL-11). */
export const publicRpcs = [
  {
    rpc: 'account_erasure_status_v1',
    label: 'anyone may ask whether an id was erased and learns nothing else',
    args: (w) => ({ p_user: w.users.M.id }),
    answers: { status: 'unknown' },
  },
];
