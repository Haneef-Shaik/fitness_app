import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { brief } from './identity-harness.mjs';
import { ok } from './gym-fixtures.mjs';
import { GLOBAL_BENCH, GLOBAL_SQUAT, operation } from './plans-harness.mjs';
import { linkedAdult } from './g19-fixtures.mjs';

// Helpers for the G21.api suites (verify-gym-offers, verify-gym-offer-privacy). Everything is synthetic: example.invalid accounts, made-up
// names and the catalogue exercises every database ships with. Nothing here prints a token or a code.

export { GLOBAL_BENCH, GLOBAL_SQUAT, linkedAdult };

/** Every key a staff member sees on one entry of gym_offers_v1 (decided and pinned: status and times, never anything the member does). */
export const STAFF_OFFER_KEYS = [
  'decidedAt',
  'id',
  'memberId',
  'sentAt',
  'status',
  'templateId',
  'templateName',
  'templateVersion',
];
/** Every key a member sees on one entry of my_gym_offers_v1. */
export const MEMBER_OFFER_KEYS = [
  'available',
  'decidedAt',
  'gymId',
  'gymName',
  'id',
  'sentAt',
  'status',
  'templateName',
  'templateVersion',
];
/** The member's detail of one offer: the list keys plus the offered version's content. */
export const MEMBER_OFFER_DETAIL_KEYS = [...MEMBER_OFFER_KEYS, 'days', 'description'].sort();
/** Every key of one entry of my_programme_sources_v1. */
export const SOURCE_KEYS = [
  'acceptedAt',
  'gymId',
  'gymName',
  'offerId',
  'programmeId',
  'templateName',
  'templateVersion',
];

export const rxDraft = (exerciseId = GLOBAL_BENCH, over = {}) => ({
  id: randomUUID(),
  exerciseId,
  exerciseVersion: 1,
  sets: 3,
  repsMin: 8,
  repsMax: 12,
  loadKg: null,
  durationSeconds: null,
  distanceMetres: null,
  restSeconds: 90,
  supersetId: null,
  ...over,
});
export const dayDraft = (name, exercises = [rxDraft()], over = {}) => ({
  id: randomUUID(),
  name,
  notes: '',
  weekdays: [],
  exercises,
  ...over,
});
/** A template body: one day with one bench prescription unless told otherwise. */
export const templateBody = (over = {}) => ({
  templateId: randomUUID(),
  baseVersion: 0,
  name: 'Strength block',
  description: 'Three days a week.',
  days: [dayDraft('Push day'), dayDraft('Leg day', [rxDraft(GLOBAL_SQUAT)])],
  ...over,
});

export const progCmd = (h, user, gymId, kind, payload, id = randomUUID()) =>
  h.rpc('gym_programme_command_v1', { p_command: { id, gymId, kind, payload } }, user.token);
export const templates = (h, user, gymId, archived = 'exclude') =>
  h.rpc('gym_programme_templates_v1', { p_gym: gymId, p_archived: archived }, user.token);
export const templateOf = (h, user, gymId, templateId, version = null) =>
  h.rpc(
    'gym_programme_template_v1',
    { p_gym: gymId, p_template: templateId, p_version: version },
    user.token,
  );
export const offersOf = (h, user, gymId, member = null, status = null) =>
  h.rpc('gym_offers_v1', { p_gym: gymId, p_member: member, p_status: status }, user.token);
export const offerPreview = (h, user, gymId, member, template, version) =>
  h.rpc(
    'gym_offer_preview_staff_v1',
    { p_gym: gymId, p_member: member, p_template: template, p_version: version },
    user.token,
  );
export const myOffers = (h, user, gymId = null) =>
  h.rpc('my_gym_offers_v1', { p_gym: gymId }, user.token);
export const myOffer = (h, user, offerId) =>
  h.rpc('my_gym_offer_v1', { p_offer: offerId }, user.token);
export const accept = (h, user, offerId) =>
  h.rpc('gym_offer_accept_v1', { p_offer: offerId }, user.token);
export const decline = (h, user, offerId) =>
  h.rpc('gym_offer_decline_v1', { p_offer: offerId }, user.token);
export const sources = (h, user) => h.rpc('my_programme_sources_v1', {}, user.token);

/** Saves a template as `user` and returns { templateId, version, body }. */
export async function saveTemplate(h, user, gymId, over = {}) {
  const body = templateBody(over);
  const out = ok(await progCmd(h, user, gymId, 'template.save', body), 'template.save');
  return { templateId: body.templateId, version: out.version, body, out };
}
/** Sends an offer of one template version to a register row and returns the offer id. */
export async function sendOffer(h, user, gymId, memberId, templateId, version = 1) {
  const offerId = randomUUID();
  ok(
    await progCmd(h, user, gymId, 'offer.send', { offerId, memberId, templateId, version }),
    'offer.send',
  );
  return offerId;
}

/** A programme read by the member, from list_programmes_v1. */
export async function programmesOf(h, member, archived = 'include') {
  const out = await h.rpc('list_programmes_v1', { p_archived: archived }, member.token);
  assert.equal(out.ok, true, `list_programmes_v1: ${brief(out)}`);
  return out.data;
}

/** A programme operation (apply_operation_v1) as the member. */
export const memberOp = (h, member, kind, entityId, base, payload) =>
  h.rpc(
    'apply_operation_v1',
    { p_operation: operation({ id: member.id }, kind, entityId, base, payload) },
    member.token,
  );

export const refusal = (out) => ({ status: out.status, hint: out.data?.hint ?? null });

/** Reads of every table that holds a member's own training and body data, as one persona. Returns the names of tables that returned rows. */
export const PERSONAL_TABLES = [
  'programmes',
  'programme_revisions',
  'programme_schedules',
  'schedule_occurrences',
  'workout_sessions',
  'performed_sets',
  'workout_revisions',
  'body_entries',
  'body_entry_revisions',
  'goals',
  'goal_revisions',
  'progress_photos',
  'assets',
  'mutation_outcomes',
  'exercises',
  'profiles',
  'notifications',
];
export async function tablesWithRows(h, token, owner, tables = PERSONAL_TABLES) {
  const rows = [];
  for (const table of tables) {
    const col = table === 'profiles' ? 'id' : 'owner_id';
    const out = await h.call(`/rest/v1/${table}?${col}=eq.${owner}&select=*&limit=5`, { token });
    if (out.ok && Array.isArray(out.data) && out.data.length) rows.push(table);
    else if (!out.ok && out.status !== 404 && out.status !== 403 && out.status !== 401)
      throw new Error(`${table}: unexpected ${brief(out)}`);
  }
  return rows;
}
