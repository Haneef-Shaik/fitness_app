// What a push carries (PL-6; PRD 19.3, 22.1): lock-screen copy and a safe destination id, and nothing else. The copy is generic,
// except for a message FitLog's operator wrote to the member (push.message), whose own title and text are the push. The message
// is built field by field from an allow-list, so whatever else a claim might carry never reaches it. Errors name a code only.

/** The server's copy, by key. English only until the app's Hindi pass (G14.hi). */
export const PUSH_COPY = {
  'push.generic': {
    title: 'FitLog',
    body: 'You have a new notification. Open the app to see it.',
  },
} as const;

/** The copy key of a message written by the operator; its words come with the claim. */
const WRITTEN = 'push.message';

export interface ClaimedPush {
  deliveryId: string;
  claimId: string;
  token: string;
  copyKey: string;
  destination: string;
  /** Only with push.message. */
  message?: { title: string; body: string } | null;
}
export interface PushMessage {
  to: string;
  title: string;
  body: string;
  data: { destination: string };
  /** Seconds the provider keeps trying. */
  ttl: number;
  channelId: string;
  priority: 'high';
}

/** A push is stale after a day: the queue expires it (push_claim_v1) and the provider drops it. */
const TTL_SECONDS = 24 * 60 * 60;
/** The Android channel, made by the app before it registers (features/settings/push-device.ts). On a phone without it
 * the push shows under a general fallback channel that is not lock-screen private, so the two names must stay the same. */
export const PUSH_CHANNEL = 'fitlog-messages';
/** The limits private.member_message_send checks, in characters. */
const TITLE_MAX = 80;
const BODY_MAX = 500;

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
  /^(account\/exports|notifications|(account\/export|food\/analysis)\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

const text = (value: unknown, max: number): value is string =>
  typeof value === 'string' && value !== '' && [...value].length <= max;

function copyOf({ copyKey, message }: ClaimedPush): { title: string; body: string } {
  if (copyKey === WRITTEN) {
    if (!message || !text(message.title, TITLE_MAX) || !text(message.body, BODY_MAX))
      throw new PushPayloadError('COPY_REFUSED');
    return message;
  }
  if (!Object.hasOwn(PUSH_COPY, copyKey)) throw new PushPayloadError('COPY_REFUSED');
  return PUSH_COPY[copyKey as keyof typeof PUSH_COPY];
}

export function buildPushMessage(push: ClaimedPush): PushMessage {
  const { token, destination } = push;
  if (typeof token !== 'string' || !TOKEN.test(token)) throw new PushPayloadError('TOKEN_REFUSED');
  const copy = copyOf(push);
  if (typeof destination !== 'string' || !DESTINATION.test(destination))
    throw new PushPayloadError('DESTINATION_REFUSED');
  return {
    to: token,
    title: copy.title,
    body: copy.body,
    data: { destination },
    ttl: TTL_SECONDS,
    channelId: PUSH_CHANNEL,
    priority: 'high',
  };
}
