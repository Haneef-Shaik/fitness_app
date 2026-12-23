// One push dispatch (PL-6): claim what is due, send it through the given transport, report every answer with its claim, then
// check the receipts that are due. The database decides retries, expiry and dead phones (push_report_v1); this only carries the
// answers. A report that fails is left to the claim's lease, so one failure never stops the rest.

import type { PushResult, PushTransport } from './expo.ts';
import { buildPushMessage, type ClaimedPush, type PushMessage } from './payload.ts';

export type PushRpc = (name: string, args: Record<string, unknown>) => Promise<unknown>;

export interface DispatchSummary {
  claimed: number;
  ticketed: number;
  delivered: number;
  removed: number;
  retried: number;
  rejected: number;
  unreported: number;
  /** The distinct codes of the answers that were not accepted, for monitoring. */
  codes: string[];
}

interface Claim {
  deliveryId: string;
  claimId: string;
}
const SUMMARY_KEY = {
  ticket: 'ticketed',
  delivered: 'delivered',
  device_gone: 'removed',
  retry: 'retried',
  rejected: 'rejected',
} as const;

const asOutcome = (result: PushResult) => {
  const { kind, ...rest } = result;
  return { outcome: kind, ...rest };
};

async function report(
  rpc: PushRpc,
  claim: Claim,
  result: PushResult,
  summary: DispatchSummary,
): Promise<void> {
  if ('code' in result && !summary.codes.includes(result.code)) summary.codes.push(result.code);
  try {
    const answer = (await rpc('push_report_v1', {
      p_delivery: claim.deliveryId,
      p_claim: claim.claimId,
      p_outcome: asOutcome(result),
    })) as { applied?: boolean } | null;
    // A claim that was taken back, or a phone already removed, changes nothing and is not counted.
    if (answer?.applied !== false) summary[SUMMARY_KEY[result.kind]] += 1;
  } catch {
    summary.unreported += 1;
  }
}

async function sendDue(rpc: PushRpc, transport: PushTransport, summary: DispatchSummary) {
  const { messages } = (await rpc('push_claim_v1', { p_limit: 100 })) as {
    messages: ClaimedPush[];
  };
  summary.claimed = messages.length;
  const sendable: { claim: ClaimedPush; message: PushMessage }[] = [];
  for (const claim of messages) {
    try {
      sendable.push({ claim, message: buildPushMessage(claim) });
    } catch {
      await report(rpc, claim, { kind: 'rejected', code: 'PAYLOAD_REFUSED' }, summary);
    }
  }
  if (!sendable.length) return;
  let results: PushResult[];
  try {
    results = await transport.send(sendable.map((entry) => entry.message));
  } catch {
    results = [];
  }
  for (const [i, { claim }] of sendable.entries())
    await report(rpc, claim, results[i] ?? { kind: 'retry', code: 'TRANSPORT' }, summary);
}

async function checkReceipts(rpc: PushRpc, transport: PushTransport, summary: DispatchSummary) {
  const { receipts } = (await rpc('push_receipts_claim_v1', { p_limit: 1000 })) as {
    receipts: (Claim & { ticketId: string })[];
  };
  if (!receipts.length) return;
  const found = await transport.receipts(receipts.map((entry) => entry.ticketId));
  for (const entry of receipts) {
    const result = found.get(entry.ticketId);
    if (result) await report(rpc, entry, result, summary);
  }
}

export async function dispatchPush({
  rpc,
  transport,
}: {
  rpc: PushRpc;
  transport: PushTransport;
}): Promise<DispatchSummary> {
  const summary: DispatchSummary = {
    claimed: 0,
    ticketed: 0,
    delivered: 0,
    removed: 0,
    retried: 0,
    rejected: 0,
    unreported: 0,
    codes: [],
  };
  await sendDue(rpc, transport, summary);
  await checkReceipts(rpc, transport, summary);
  return summary;
}
