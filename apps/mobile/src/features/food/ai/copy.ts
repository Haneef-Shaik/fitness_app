import type { AiAnalysis } from '@fitlog/domain';
import type { FoodAiErrorCode } from '@/data/food-ai';
import type { CopyKey } from '@/lib/i18n';

/** The fixed words for every refusal. `pro_required` and `consent_required` have their own screens. */
export const errorCopy: Record<FoodAiErrorCode, CopyKey> = {
  pro_required: 'foodAiProTitle',
  consent_required: 'foodAiConsentOff',
  busy: 'foodAiErrorBusy',
  quota: 'foodAiErrorQuota',
  cap: 'foodAiErrorCap',
  unavailable: 'foodAiErrorUnavailable',
  not_found: 'foodAiErrorNotFound',
  closed: 'foodAiErrorClosed',
  open: 'foodAiErrorClosed',
  offline: 'foodAiOffline',
  too_large: 'foodAiErrorTooLarge',
  storage_full: 'foodAiErrorStorage',
  expired: 'foodAiErrorFailed',
  rejected: 'foodAiErrorRejected',
  failed: 'foodAiErrorFailed',
};

const FAILURES: Record<string, CopyKey> = {
  TIMEOUT: 'foodAiFailTimeout',
  NOT_FOOD: 'foodAiFailNotFood',
  OUTPUT_INVALID: 'foodAiFailUnreadable',
  OUTPUT_TRUNCATED: 'foodAiFailUnreadable',
  PROVIDER_REFUSED: 'foodAiFailUnreadable',
  PROVIDER_UNAVAILABLE: 'foodAiFailUnavailable',
  PROVIDER_NOT_APPROVED: 'foodAiErrorUnavailable',
  PROVIDER_UNCERTAIN: 'foodAiFailUncertain',
  IMAGE_UNAVAILABLE: 'foodAiFailImage',
  IMAGE_UNSUPPORTED: 'foodAiFailImage',
  IMAGE_TOO_LARGE: 'foodAiFailImage',
  CAP_EXCEEDED: 'foodAiFailLimit',
  PRO_REQUIRED: 'foodAiFailPermission',
  AI_CONSENT_REQUIRED: 'foodAiFailPermission',
  ACCOUNT_UNAVAILABLE: 'foodAiFailPermission',
};
export const failureReason = (code: string | null): CopyKey | null =>
  code ? (FAILURES[code] ?? 'foodAiErrorFailed') : null;

/** One word for a row of the history (H-18). */
export function statusCopy(a: AiAnalysis): CopyKey {
  if (a.confirmed.length) return 'foodAiStatusAdded';
  if (a.dismissed) return 'foodAiStatusDiscarded';
  switch (a.status) {
    case 'queued':
      return 'foodAiStatusQueued';
    case 'processing':
      return 'foodAiStatusProcessing';
    case 'ready':
      return 'foodAiStatusReady';
    case 'cancelled':
      return 'foodAiStatusCancelled';
    case 'permission_blocked':
      return 'foodAiStatusBlocked';
    default:
      return 'foodAiStatusFailed';
  }
}
