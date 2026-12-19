import { isErasure, isServerRefusal } from '@/data/session-outcome';

/**
 * Whether the server has just refused a renewal of the sign-in. The auth client ends a session with the same SIGNED_OUT event
 * for a refusal and for a reply it does not understand (429, 408, 511, a proxy page), and a refusal wipes the member's cache,
 * so the event alone proves nothing. The client's own fetch is wrapped (`withRefusalEvidence`) to note a refused renewal, and
 * only a SIGNED_OUT that follows such a note is treated as the server taking the account back (D17).
 */
export const REFUSAL_EVIDENCE_MS = 60_000;
let noted = Number.NEGATIVE_INFINITY;
let notedErased = false;

export function noteRefusal(now: number = Date.now(), erased = false): void {
  noted = now;
  notedErased = erased;
}

/** True once for each noted refusal that is recent enough. */
export function takeRefusal(now: number = Date.now()): boolean {
  return takeRefusalDetail(now).refused;
}

/** The same evidence, and whether the refusal said the account was erased (AC30). Used up by the call. */
export function takeRefusalDetail(now: number = Date.now()): { refused: boolean; erased: boolean } {
  const refused = now - noted <= REFUSAL_EVIDENCE_MS;
  const erased = refused && notedErased;
  noted = Number.NEGATIVE_INFINITY;
  notedErased = false;
  return { refused, erased };
}

const urlOf = (input: unknown): string =>
  typeof input === 'string'
    ? input
    : typeof input === 'object' && input !== null && 'url' in input
      ? String((input as { url: unknown }).url)
      : String(input);

/** A fetch that notes a refused token renewal and otherwise changes nothing: the response goes back untouched. */
export function withRefusalEvidence(
  base: typeof fetch = (input, init) => fetch(input as never, init),
): typeof fetch {
  return async (input, init) => {
    const response = await base(input as never, init);
    // Only a token renewal: a wrong password is a 400 on the password grant and says nothing about the account.
    if (
      !response.ok &&
      /\/auth\/v1\/token\?(?:.*&)?grant_type=refresh_token(?:&|$)/.test(urlOf(input))
    ) {
      try {
        const body = (await response.clone().json()) as { error_code?: unknown; code?: unknown };
        const code = typeof body.error_code === 'string' ? body.error_code : body.code;
        const answer = { status: response.status, code };
        if (isServerRefusal(answer)) noteRefusal(Date.now(), isErasure(answer));
      } catch {
        // A reply that is not JSON is no refusal.
      }
    }
    return response;
  };
}
