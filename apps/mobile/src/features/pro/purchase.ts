import type { ProStatus } from '@fitlog/domain';
import { asProError, type ProClient, type ProErrorCode } from '@/data/pro';
import type { BillingStore } from './store';

// What the phone does with a purchase the store reports (PRD 18). The server's answer is the only thing that entitles. If the
// store succeeds but the server cannot confirm it, the purchase is kept "verifying" and reconciled; the member is never
// offered a second charge. The store is finished (acknowledged) only after the server has recorded the purchase.

export type PurchaseMark =
  | 'none'
  | 'verifying'
  | 'pending'
  /** The purchase belongs to another account. */
  | 'conflict'
  /** This account cannot take a purchase. */
  | 'refused';

export interface Settled {
  readonly mark: PurchaseMark;
  /** The newest server answer, or null when none came. */
  readonly status: ProStatus | null;
  /** How many purchases the store held; null when it could not be asked. */
  readonly found: number | null;
}

/** Which mark wins when the store holds several purchases: the most helpful answer first. */
const RANK: readonly PurchaseMark[] = ['none', 'pending', 'conflict', 'refused', 'verifying'];
const DEFINITE: Partial<Record<ProErrorCode, PurchaseMark>> = {
  in_use: 'conflict',
  account: 'refused',
};

async function one(
  client: ProClient,
  store: BillingStore,
  token: string,
  fresh: boolean,
): Promise<{ mark: PurchaseMark; status: ProStatus | null }> {
  let status: ProStatus;
  try {
    ({ status } = await client.verify(store.provider, token));
  } catch (error) {
    const { code } = asProError(error);
    // A store's read can trail a purchase just made; an old one it no longer knows is simply gone.
    if (code === 'not_found' && !fresh) return { mark: 'none', status: null };
    return { mark: DEFINITE[code] ?? 'verifying', status: null };
  }
  const { entitled, pending } = status.entitlement;
  if (pending) return { mark: 'pending', status };
  if (!entitled) return { mark: 'none', status };
  try {
    await store.finish(token);
  } catch {
    return { mark: 'verifying', status };
  }
  return { mark: 'none', status };
}

/** `fresh`: a purchase this phone just made (or is still checking), not an old one found by Restore. */
export async function settle(
  client: ProClient,
  store: BillingStore,
  tokens: readonly string[],
  fresh: boolean,
): Promise<Settled> {
  const answers: { mark: PurchaseMark; status: ProStatus | null }[] = [];
  // One at a time: each server answer already counts every purchase the account holds.
  for (const token of tokens) answers.push(await one(client, store, token, fresh));
  const entitled = answers.find((a) => a.status?.entitlement.entitled);
  const best =
    entitled ?? [...answers].sort((a, b) => RANK.indexOf(a.mark) - RANK.indexOf(b.mark))[0];
  return {
    mark: best?.mark ?? 'none',
    status: entitled?.status ?? answers.findLast((a) => a.status)?.status ?? null,
    found: tokens.length,
  };
}

/** Asks the store what it holds and confirms it. A store that cannot be asked leaves things unconfirmed, never cleared. */
export async function reconcile(
  client: ProClient,
  store: BillingStore,
  fresh: boolean,
): Promise<Settled> {
  let tokens: readonly string[];
  try {
    tokens = await store.owned();
  } catch {
    return { mark: 'verifying', status: null, found: null };
  }
  return settle(client, store, tokens, fresh);
}
