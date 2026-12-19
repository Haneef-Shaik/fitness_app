import { isErasure, isServerRefusal } from './session-outcome';

export interface RecheckOptions {
  /** Asks the server for the account's status: 'refused' when it is disabled or deletion is pending. Throws when it cannot be asked. */
  check(): Promise<'ok' | 'refused'>;
  onRefused(erased?: boolean): void;
  sleep(ms: number): Promise<void>;
  /** False once the account is no longer open: the answer then decides nothing. */
  isWanted?(): boolean;
  attempts?: number;
  gapMs?: number;
}

/**
 * The account check an offline open owes the server (D17). The gate that normally asks it is skipped when the server cannot
 * be reached, and disabling an account does not stop its token from renewing, so once the renewal got through the status is
 * asked for. An answer that is a refusal refuses the account; no answer is asked again a few times, then left to the next
 * start, whose gate asks.
 */
export async function recheckAdmission(options: RecheckOptions): Promise<void> {
  const { attempts = 3, gapMs = 5000, isWanted = () => true } = options;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    if (!isWanted()) return;
    try {
      const answer = await options.check();
      if (!isWanted()) return;
      if (answer === 'refused') options.onRefused();
      return;
    } catch (failure) {
      if (isServerRefusal(failure)) {
        if (isWanted()) options.onRefused(isErasure(failure));
        return;
      }
      if (attempt < attempts - 1) await options.sleep(gapMs);
    }
  }
}
