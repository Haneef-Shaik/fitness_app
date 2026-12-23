import {
  myOfferDetailSchema,
  myOffersSchema,
  offerAcceptResultSchema,
  offerCommandSchema,
  offerDeclineResultSchema,
  offerListSchema,
  offerPreviewSchema,
  programmeSourcesSchema,
  templateDetailSchema,
  templateListSchema,
  type OfferCommand,
} from '@fitlog/domain';
import { z } from 'zod';
import { requireBackend } from '@/lib/supabase';

/**
 * G21.app: the G21.api routes, every answer parsed against the contract (0.18.0). Staff reads and commands are for the owner and
 * managers; the member routes answer only for the offers addressed to the signed-in account. Nothing here reads anything a member
 * does with a copied programme: there is no route for it. Commands are online only and are never queued.
 */

const memberNamesSchema = z.array(z.object({ id: z.string(), name: z.string() }));

type Answer = { readonly data: unknown; readonly error: unknown };

async function ask<S extends z.ZodType>(
  schema: S,
  name: string,
  args?: Record<string, unknown>,
): Promise<z.infer<S>> {
  const { data, error } = (await (
    requireBackend().rpc as unknown as (n: string, a?: object) => PromiseLike<Answer>
  )(name, args)) as Answer;
  if (error) throw error;
  return schema.parse(data);
}

// ---------------------------------------------------------------- staff
export const listTemplates = (gymId: string) =>
  ask(templateListSchema, 'gym_programme_templates_v1', { p_gym: gymId, p_archived: 'include' });

export const getTemplate = (gymId: string, templateId: string, version?: number) =>
  ask(templateDetailSchema, 'gym_programme_template_v1', {
    p_gym: gymId,
    p_template: templateId,
    ...(version === undefined ? {} : { p_version: version }),
  });

export const listOffers = (gymId: string) =>
  ask(offerListSchema, 'gym_offers_v1', { p_gym: gymId });

export const previewOffer = (
  gymId: string,
  memberId: string,
  templateId: string,
  version: number,
) =>
  ask(offerPreviewSchema, 'gym_offer_preview_staff_v1', {
    p_gym: gymId,
    p_member: memberId,
    p_template: templateId,
    p_version: version,
  });

/** One staff command; the envelope is checked first, so a wrong payload never leaves the phone. */
export async function sendOfferCommand(command: OfferCommand): Promise<unknown> {
  const checked = offerCommandSchema.parse(command);
  const { data, error } = (await (
    requireBackend().rpc as unknown as (n: string, a: object) => PromiseLike<Answer>
  )('gym_programme_command_v1', { p_command: checked })) as Answer;
  if (error) throw error;
  return data;
}

/** Ids per register read, so a long offer list never makes a request the server refuses. */
const MEMBERS_PER_READ = 100;

/** The names of the members on an offer list: a name and nothing else from the register. */
export async function listMemberNames(gymId: string, ids: readonly string[]) {
  const names = new Map<string, string>();
  const unique = [...new Set(ids)];
  for (let start = 0; start < unique.length; start += MEMBERS_PER_READ) {
    const { data, error } = await requireBackend()
      .from('gym_members')
      .select('id,name')
      .eq('gym_id', gymId)
      .in('id', unique.slice(start, start + MEMBERS_PER_READ));
    if (error) throw error;
    for (const row of memberNamesSchema.parse(data)) names.set(row.id, row.name);
  }
  return names;
}

// ---------------------------------------------------------------- the linked member
export const listMyOffers = (gymId?: string) =>
  ask(myOffersSchema, 'my_gym_offers_v1', gymId ? { p_gym: gymId } : undefined);

export const getMyOffer = (offerId: string) =>
  ask(myOfferDetailSchema, 'my_gym_offer_v1', { p_offer: offerId });

export const acceptOffer = (offerId: string) =>
  ask(offerAcceptResultSchema, 'gym_offer_accept_v1', { p_offer: offerId });

export const declineOffer = (offerId: string) =>
  ask(offerDeclineResultSchema, 'gym_offer_decline_v1', { p_offer: offerId });

export const listProgrammeSources = () => ask(programmeSourcesSchema, 'my_programme_sources_v1');
