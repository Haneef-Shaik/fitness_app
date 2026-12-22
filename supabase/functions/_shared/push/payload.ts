// Skeleton (PL-6, red): does nothing yet. The behaviour is written after its tests fail.
export const PUSH_COPY = { 'push.generic': { title: '', body: '' } } as const;
export class PushPayloadError extends Error {
  code = '';
}
export interface ClaimedPush {
  deliveryId: string;
  claimId: string;
  token: string;
  copyKey: string;
  destination: string;
}
export const buildPushMessage = (push: ClaimedPush): any => push;
