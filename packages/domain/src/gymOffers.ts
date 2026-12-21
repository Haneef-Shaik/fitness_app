import { z } from 'zod';
import { id, planDaySchema, timestamp } from './models.ts';

// The wire shapes and the pure rules of G21.api: owner and manager programme offers and member-owned copies (PRD 6, 16.1, 16.2; AC09, AC26).
// The server (supabase/migrations/20261225090000 and 20261225090100) is the authority; these schemas and rules let the app refuse before a
// round trip what the RPCs would refuse, and share one table of offer transitions (packages/domain/fixtures/offer-transitions.v1.json).
//
// A gym template has numbered, immutable versions. An offer names one version. Accepting deep-copies exactly that version into the
// member's own programmes, once, with provenance. The gym sees an offer's STATUS and its times, never anything the member does with the
// copy. No schema here carries a trainer, an assignment, a measurement or a health field: those are retired (GT01 to GT04).

const gymId = id;
const memberId = id;
const templateId = id;
const offerId = id;
const programmeId = id;
const count = z.number().int().min(0);
const text = (max: number) => z.string().trim().min(1).max(max);

export const OFFER_RULES = Object.freeze({
  maxTemplatesPerGym: 100,
  maxDays: 14,
  maxExercisesPerDay: 30,
  nameMax: 100,
  descriptionMax: 2000,
  staffNoteMax: 500,
});

export const OFFER_STATUSES = ['pending', 'accepted', 'declined', 'withdrawn'] as const;
export const offerStatusSchema = z.enum(OFFER_STATUSES);
export type OfferStatus = z.infer<typeof offerStatusSchema>;

/** The commands of gym_programme_command_v1 and who may run them. Front desk may do none of them (PRD 16.2). */
export const OFFER_COMMAND_KINDS = [
  'template.save',
  'template.archive',
  'template.restore',
  'template.move',
  'offer.send',
  'offer.withdraw',
] as const;
export const offerCommandKindSchema = z.enum(OFFER_COMMAND_KINDS);
export type OfferCommandKind = z.infer<typeof offerCommandKindSchema>;
export const OFFER_STAFF_ROLES = ['owner', 'manager'] as const;
/** Role access, published with the contract (SP3): every command and every staff read is owner and manager only. */
export const gymOfferPermissions = Object.freeze({
  commands: Object.freeze(
    Object.fromEntries(OFFER_COMMAND_KINDS.map((kind) => [kind, OFFER_STAFF_ROLES])),
  ) as Readonly<Record<OfferCommandKind, readonly ['owner', 'manager']>>,
  staffReads: Object.freeze({
    gym_programme_templates_v1: OFFER_STAFF_ROLES,
    gym_programme_template_v1: OFFER_STAFF_ROLES,
    gym_offers_v1: OFFER_STAFF_ROLES,
    gym_offer_preview_staff_v1: OFFER_STAFF_ROLES,
  }),
  /** Routes for the linked member (the addressee only); no staff role is needed or enough. */
  memberRoutes: Object.freeze([
    'my_gym_offers_v1',
    'my_gym_offer_v1',
    'gym_offer_accept_v1',
    'gym_offer_decline_v1',
    'my_programme_sources_v1',
  ]),
});
/** True when `role` may run `kind` (a retired role such as trainer is never in the list). */
export const offerCanRun = (role: string, kind: OfferCommandKind): boolean =>
  (gymOfferPermissions.commands[kind] as readonly string[]).includes(role);

/** Why a register row cannot be offered a template now (named, in the order the server lists them). */
export const OFFER_BLOCKERS = [
  'gym_offboarded',
  'template_archived',
  'member_archived',
  'not_linked',
  'not_adult',
  'offer_pending',
] as const;
export const offerBlockerSchema = z.enum(OFFER_BLOCKERS);
export type OfferBlocker = z.infer<typeof offerBlockerSchema>;

/** The machine-readable hints a refusal carries (the `hint` of the error body). */
export const OFFER_HINTS = [
  ...OFFER_BLOCKERS,
  'version_changed',
  'offer_id_used',
  'already_accepted',
  'already_declined',
  'offer_withdrawn',
  'exercise_unavailable',
] as const;
export const offerHintSchema = z.enum(OFFER_HINTS);

export interface OfferEligibilityInput {
  readonly gymOffboarded: boolean;
  readonly templateArchived: boolean;
  readonly memberArchived: boolean;
  readonly linked: boolean;
  readonly adult: boolean;
  readonly pendingOffer: boolean;
}
/** The blockers of one offer, the reference of the server's gym_offer_preview_staff_v1 (an empty list means eligible). */
export function offerBlockers(input: OfferEligibilityInput): OfferBlocker[] {
  const out: OfferBlocker[] = [];
  if (input.gymOffboarded) out.push('gym_offboarded');
  if (input.templateArchived) out.push('template_archived');
  if (input.memberArchived) out.push('member_archived');
  if (!input.linked) out.push('not_linked');
  if (!input.adult) out.push('not_adult');
  if (input.pendingOffer) out.push('offer_pending');
  return out;
}

export type OfferAction = 'accept' | 'decline' | 'withdraw';
export type OfferTransition =
  | { ok: true; status: OfferStatus; duplicate: boolean }
  | { ok: false; hint: 'already_accepted' | 'already_declined' | 'offer_withdrawn' };
/**
 * What an action does to an offer in a given state: a decision is final, a repeat of the same decision is a harmless duplicate, a
 * withdrawal cancels only a pending offer, and the gym can never withdraw (so never revoke) an accepted copy.
 */
export function offerTransition(status: OfferStatus, action: OfferAction): OfferTransition {
  if (status === 'pending')
    return {
      ok: true,
      status: action === 'accept' ? 'accepted' : action === 'decline' ? 'declined' : 'withdrawn',
      duplicate: false,
    };
  const target = action === 'accept' ? 'accepted' : action === 'decline' ? 'declined' : 'withdrawn';
  // A member action repeated on its own outcome, or a withdrawal repeated on a withdrawn offer, answers the same again.
  if (status === target && (action !== 'withdraw' || status === 'withdrawn'))
    return { ok: true, status, duplicate: true };
  return {
    ok: false,
    hint:
      status === 'accepted'
        ? 'already_accepted'
        : status === 'declined'
          ? 'already_declined'
          : 'offer_withdrawn',
  };
}

// ---------------------------------------------------------------- command payloads
const prescriptionDraft = z
  .object({
    id,
    exerciseId: id,
    exerciseVersion: z.number().int().min(1),
    sets: z.number().int().min(1).max(50),
    repsMin: z.number().int().min(1).max(1000),
    repsMax: z.number().int().min(1).max(1000),
    loadKg: z.number().min(0).max(2000).nullable(),
    durationSeconds: z.number().int().min(1).max(86400).nullable(),
    distanceMetres: z.number().positive().max(1_000_000).nullable(),
    restSeconds: z.number().int().min(0).max(3600),
    supersetId: id.nullable(),
  })
  .strict()
  .refine((p) => p.repsMin <= p.repsMax, { message: 'Minimum reps must not exceed maximum' });
const dayDraft = z
  .object({
    id,
    name: text(OFFER_RULES.nameMax),
    notes: z.string().max(OFFER_RULES.descriptionMax),
    weekdays: z.array(z.number().int().min(0).max(6)).max(7),
    exercises: z.array(prescriptionDraft).max(OFFER_RULES.maxExercisesPerDay),
  })
  .strict();
export const templateSavePayloadSchema = z
  .object({
    templateId,
    baseVersion: count,
    name: text(OFFER_RULES.nameMax),
    description: z.string().max(OFFER_RULES.descriptionMax).optional(),
    staffNote: z.string().max(OFFER_RULES.staffNoteMax).optional(),
    days: z.array(dayDraft).min(1).max(OFFER_RULES.maxDays),
  })
  .strict()
  .refine((t) => t.days.some((d) => d.exercises.length > 0), {
    message: 'A template needs at least one exercise',
    path: ['days'],
  });
export const templateTargetPayloadSchema = z.object({ templateId }).strict();
export const templateMovePayloadSchema = z.object({ templateId, position: count }).strict();
export const offerSendPayloadSchema = z
  .object({ offerId, memberId, templateId, version: z.number().int().min(1) })
  .strict();
export const offerWithdrawPayloadSchema = z.object({ offerId }).strict();

const envelope = <K extends OfferCommandKind, P extends z.ZodType>(kind: K, payload: P) =>
  z.object({ id, gymId, kind: z.literal(kind), payload }).strict();
/** gym_programme_command_v1: one envelope per kind, so a payload that belongs to another kind is refused. */
export const offerCommandSchema = z.discriminatedUnion('kind', [
  envelope('template.save', templateSavePayloadSchema),
  envelope('template.archive', templateTargetPayloadSchema),
  envelope('template.restore', templateTargetPayloadSchema),
  envelope('template.move', templateMovePayloadSchema),
  envelope('offer.send', offerSendPayloadSchema),
  envelope('offer.withdraw', offerWithdrawPayloadSchema),
]);
export type OfferCommand = z.infer<typeof offerCommandSchema>;

// ---------------------------------------------------------------- results
/** Result of template.save, template.archive, template.restore and template.move. */
export const templateResultSchema = z
  .object({
    templateId,
    version: z.number().int().min(1),
    name: text(OFFER_RULES.nameMax),
    position: count,
    archived: z.boolean(),
  })
  .strict();
export const offerSendResultSchema = z
  .object({
    offerId,
    memberId,
    templateId,
    templateVersion: z.number().int().min(1),
    status: z.literal('pending'),
  })
  .strict();
export const offerWithdrawResultSchema = z
  .object({ offerId, status: z.literal('withdrawn') })
  .strict();
export const offerAcceptResultSchema = z
  .object({ offerId, status: z.literal('accepted'), programmeId, duplicate: z.boolean() })
  .strict();
export const offerDeclineResultSchema = z
  .object({ offerId, status: z.literal('declined'), duplicate: z.boolean() })
  .strict();

// ---------------------------------------------------------------- staff reads (owner and manager)
/** gym_programme_templates_v1. */
export const templateListSchema = z.array(
  z
    .object({
      id: templateId,
      name: text(OFFER_RULES.nameMax),
      description: z.string(),
      version: z.number().int().min(1),
      position: count,
      archived: z.boolean(),
      dayCount: count,
      exerciseCount: count,
      updatedAt: timestamp,
      versions: z.array(
        z
          .object({
            version: z.number().int().min(1),
            name: text(OFFER_RULES.nameMax),
            createdAt: timestamp,
          })
          .strict(),
      ),
    })
    .strict(),
);
/** gym_programme_template_v1: one version of a template (the latest unless one is asked for), with the staff-only note. */
export const templateDetailSchema = z
  .object({
    id: templateId,
    name: text(OFFER_RULES.nameMax),
    description: z.string(),
    version: z.number().int().min(1),
    latestVersion: z.number().int().min(1),
    archived: z.boolean(),
    position: count,
    staffNote: z.string(),
    days: z.array(planDaySchema),
    savedAt: timestamp,
  })
  .strict();
/** gym_offers_v1: the offer's state and times only. Nothing the member does with the copy is here, and no copy id. */
export const offerListSchema = z.array(
  z
    .object({
      id: offerId,
      memberId,
      templateId,
      templateVersion: z.number().int().min(1),
      templateName: text(OFFER_RULES.nameMax),
      status: offerStatusSchema,
      sentAt: timestamp,
      decidedAt: timestamp.nullable(),
    })
    .strict(),
);
/** gym_offer_preview_staff_v1. */
export const offerPreviewSchema = z
  .object({
    eligible: z.boolean(),
    blockers: z.array(offerBlockerSchema),
    gymName: z.string(),
    memberName: z.string(),
    template: z
      .object({
        id: templateId,
        name: text(OFFER_RULES.nameMax),
        description: z.string(),
        version: z.number().int().min(1),
        dayCount: count,
        exerciseCount: count,
      })
      .strict(),
  })
  .strict();

// ---------------------------------------------------------------- member reads (the addressee only)
const memberOffer = {
  id: offerId,
  gymId,
  gymName: z.string(),
  templateName: text(OFFER_RULES.nameMax),
  templateVersion: z.number().int().min(1),
  status: offerStatusSchema,
  /** True while the offer can still be accepted: pending, still linked to that gym, gym not offboarded. */
  available: z.boolean(),
  sentAt: timestamp,
  decidedAt: timestamp.nullable(),
};
/** my_gym_offers_v1. */
export const myOffersSchema = z.array(z.object(memberOffer).strict());
/** my_gym_offer_v1: the offered version's content, or null once the offer was withdrawn or can no longer be accepted. */
export const myOfferDetailSchema = z
  .object({
    ...memberOffer,
    description: z.string().nullable(),
    days: z.array(planDaySchema).nullable(),
  })
  .strict();
/** my_programme_sources_v1: where each copy the member owns came from. Kept after unlinking and after the template is archived. */
export const programmeSourcesSchema = z.array(
  z
    .object({
      programmeId,
      offerId,
      gymId,
      gymName: z.string(),
      templateName: text(OFFER_RULES.nameMax),
      templateVersion: z.number().int().min(1),
      acceptedAt: timestamp,
    })
    .strict(),
);
