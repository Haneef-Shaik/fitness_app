import type { CopyKey } from '@/lib/i18n';

const NETWORK = /network|fetch|timeout|timed out|offline|connection/i;

/**
 * The copy for a refused or failed body or goal command (MB-6). The server's own words are never shown: the code picks
 * the message (22023 invalid input, 40001 changed elsewhere or stale, 42501 not found or not yours).
 */
export function writeFailureCopy(error: unknown): CopyKey {
  const code =
    error && typeof error === 'object' && 'code' in error
      ? String((error as { code: unknown }).code)
      : null;
  const message =
    error && typeof error === 'object' && 'message' in error
      ? String((error as { message: unknown }).message)
      : '';
  if (code === '40001') return 'bodyErrChanged';
  if (code === '22023') return 'bodyErrInvalid';
  if (code === '42501') return 'bodyErrNotFound';
  if (NETWORK.test(message)) return 'bodyErrOffline';
  return 'saveFailedDraft';
}
