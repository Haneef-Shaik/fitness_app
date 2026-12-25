import type { CopyKey } from '@/lib/i18n';
import { isConnectionProblem } from '@/lib/connection-problem';

export { isConnectionProblem };

/**
 * The server refused this account: what was read before may no longer be theirs to see. 42501 is a role without the permission;
 * PT404 is an account with no role left in the gym at all (the server does not say the gym exists).
 */
export function isRefusal(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  return code === '42501' || code === 'PT403' || code === 'PT404';
}

/**
 * An earlier send with this operation id was saved, though its answer never came, and what is sent now is different. Only the
 * server's words tell this apart from other bad input; they are never shown.
 */
export function isSavedBefore(error: unknown): boolean {
  const { code, message } = (error ?? {}) as { code?: unknown; message?: unknown };
  return code === '22023' && /command id reused/i.test(String(message));
}

/** Which sentence a failed gym command is shown as. The server's own message is never put on screen. */
export function commandErrorKey(error: unknown): CopyKey {
  if (isConnectionProblem(error)) return 'ownErrOffline';
  if (isSavedBefore(error)) return 'deskErrSavedBefore';
  const code = (error as { code?: unknown } | null)?.code;
  if (typeof code === 'string' && code !== '') {
    if (code === 'PT409' || code === '40001' || code === '23505') return 'ownErrChanged';
    if (code === 'PT423') return 'ownErrReadOnly';
    if (code === '42501' || code === 'PT403' || code === 'PT404') return 'ownErrDenied';
    if (code === 'PT422' || code.startsWith('22') || code.startsWith('23')) return 'ownErrRejected';
  }
  return 'ownErrGeneral';
}

/**
 * Reads something again after a command. A read that fails is not the command failing: what was saved stays saved, so the caller
 * gets false and never the error.
 */
export async function readAgain(read: () => Promise<unknown>): Promise<boolean> {
  try {
    await read();
    return true;
  } catch {
    return false;
  }
}
