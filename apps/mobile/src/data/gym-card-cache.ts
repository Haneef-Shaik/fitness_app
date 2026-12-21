import { z } from 'zod';
import type { MyGymCard } from './gym-link-api';
import type { MemberStore } from './member-store';

// G19.app, NF-04: the member's gym card kept in the signed-in member's own encrypted store, so a cold start can draw the card and
// its Check in button before the network answers. The view model holds named fields only (no staff-only note, tag or external ID:
// H1), and what is read back is parsed as strictly as it was saved, so a field added later is never shown by accident.

const text = z.string();
const card = z
  .object({
    gym: z.object({ id: text, name: text, timezone: text }).strict(),
    memberNumber: z.number().int(),
    memberName: text,
    permissions: z
      .object({ linkedSince: text.nullable(), utilityMessages: z.boolean() })
      .strict(),
    memberships: z.array(
      z
        .object({
          id: text,
          startsOn: text,
          endsOn: text,
          cancelledOn: text.nullable(),
          planName: text.nullable(),
        })
        .strict(),
    ),
    receipts: z.array(
      z
        .object({
          id: text,
          number: text,
          kind: text,
          issuedAt: text,
          amountPaise: z.number().int().nullable(),
        })
        .strict(),
    ),
    visits: z.array(z.object({ id: text, localDate: text, verification: text }).strict()),
    freezes: z.array(
      z.object({ id: text, status: text, startsOn: text, endsOn: text }).strict(),
    ),
    balance: z
      .object({ duePaise: z.number().int(), creditPaise: z.number().int() })
      .strict(),
  })
  .strict();
const stored = z.object({ card, cachedAt: z.iso.datetime() }).strict();

const keyFor = (gymId: string) => `gym-card:v1:${gymId.toLowerCase()}`;

export interface CachedCard {
  readonly card: MyGymCard;
  readonly cachedAt: string;
}

export async function saveCachedCard(
  store: MemberStore,
  value: MyGymCard,
  now: () => number = Date.now,
): Promise<void> {
  const next = stored.parse({ card: value, cachedAt: new Date(now()).toISOString() });
  await store.saveDraft(keyFor(value.gym.id), next);
}

/** The card kept for this gym, or null when none was kept, it is unreadable, or it is for another gym. */
export function loadCachedCard(store: MemberStore, gymId: string): CachedCard | null {
  const raw = store.getSnapshot().drafts[keyFor(gymId)];
  if (raw == null) return null;
  const parsed = stored.safeParse(raw);
  if (!parsed.success) return null;
  if (parsed.data.card.gym.id.toLowerCase() !== gymId.toLowerCase()) return null;
  return parsed.data as CachedCard;
}

export async function clearCachedCard(store: MemberStore, gymId: string): Promise<void> {
  if (store.getSnapshot().drafts[keyFor(gymId)] == null) return;
  await store.mutateDraft(keyFor(gymId), () => null);
}
