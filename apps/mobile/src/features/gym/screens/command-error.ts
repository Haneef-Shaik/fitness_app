import type { CopyKey } from '@/lib/i18n';

const NETWORK = /^(network request failed|failed to fetch|network error|request timed out|timeout)\b/i;

/** Which sentence a failed gym command is shown as. The server's own message is never put on screen. */
export function commandErrorKey(error: unknown): CopyKey {
  const code = (error as { code?: unknown } | null)?.code;
  if (typeof code === 'string') {
    if (code === 'PT409' || code === '40001' || code === '23505') return 'ownErrChanged';
    if (code === 'PT423') return 'ownErrReadOnly';
    if (code === '42501' || code === 'PT403' || code === 'PT404') return 'ownErrDenied';
    if (code === 'PT422' || code.startsWith('22') || code.startsWith('23')) return 'ownErrRejected';
    return 'ownErrGeneral';
  }
  if (error instanceof Error && NETWORK.test(error.message)) return 'ownErrOffline';
  return 'ownErrGeneral';
}
