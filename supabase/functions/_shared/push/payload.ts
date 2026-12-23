// What a push carries (PL-6; PRD 19.3, 22.1): generic lock-screen copy and a safe destination id, and nothing else. The message
// is built field by field from an allow-list, so whatever else a claim might carry never reaches it. Errors name a code only.

/** The server's copy, by key. English only until the app's Hindi pass (G14.hi). */
export const PUSH_COPY = {
  'push.generic': {
    title: 'FitLog',
    body: 'You have a new notification. Open the app to see it.',
  },
} as const;

export interface ClaimedPush {
  deliveryId: string;
  claimId: string;
  token: string;
  copyKey: string;
  destination: string;
}
export interface PushMessage {
  to: string;
  title: string;
  body: string;
  data: { destination: string };
  /** Seconds the provider keeps trying. */
  ttl: number;
}

/** A push is stale after a day: the queue expires it (push_claim_v1) and the provider drops it. */
const TTL_SECONDS = 24 * 60 * 60;

export class PushPayloadError extends Error {
  readonly code: string;
  constructor(code: string) {
    super(`Push payload refused: ${code}`);
    this.name = 'PushPayloadError';
    this.code = code;
  }
}

const TOKEN = /^Expo(nent)?PushToken\[[A-Za-z0-9_-]{8,200}\]$/;
/** The inbox destinations (public.notifications' check constraint). A new destination is added here with its notice kind. */
const DESTINATION =
  /^(account\/exports|(account\/export|food\/analysis)\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

export function buildPushMessage(push: ClaimedPush): PushMessage {
  const { token, copyKey, destination } = push;
  if (typeof token !== 'string' || !TOKEN.test(token)) throw new PushPayloadError('TOKEN_REFUSED');
  if (!Object.hasOwn(PUSH_COPY, copyKey)) throw new PushPayloadError('COPY_REFUSED');
  if (typeof destination !== 'string' || !DESTINATION.test(destination))
    throw new PushPayloadError('DESTINATION_REFUSED');
  const copy = PUSH_COPY[copyKey as keyof typeof PUSH_COPY];
  return {
    to: token,
    title: copy.title,
    body: copy.body,
    data: { destination },
    ttl: TTL_SECONDS,
  };
}
