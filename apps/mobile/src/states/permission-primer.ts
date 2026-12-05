/**
 * The permission primer's rules (PRD §19.3, L-06): a primer comes only before use, once, followed by
 * the native prompt; after a denial, or after "Not now", the app never asks again and offers a manual
 * alternative and a way to the system settings. The device storage holds one word per permission
 * (the choice) and nothing about the member.
 */
export type PermissionKind = 'notifications' | 'camera' | 'photos';
/** What the system's prompt answered. `blocked` is a denial that cannot be asked again. */
export type NativeOutcome = 'granted' | 'denied' | 'blocked';
export type OsStatus = 'granted' | 'denied' | 'undetermined';
/** `primer`: show the primer. `manual`: show the manual alternative. */
export type PrimerPhase = 'primer' | 'granted' | 'manual';

/** The system side, injected: the real one wraps the platform's permission module. */
export interface PermissionGateway {
  check(kind: PermissionKind): Promise<OsStatus>;
  request(kind: PermissionKind): Promise<NativeOutcome>;
  openSettings(): Promise<void>;
}

export interface PrimerStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
}

type Saved = 'granted' | 'denied' | 'deferred' | 'prompting';

export const primerStorageKey = (kind: PermissionKind) => `@fitlog/permission-primer/${kind}/v1`;

export interface PermissionPrimer {
  begin(): Promise<PrimerPhase>;
  accept(): Promise<PrimerPhase>;
  decline(): Promise<PrimerPhase>;
}

interface PrimerOptions {
  kind: PermissionKind;
  gateway: PermissionGateway;
  storage: PrimerStorage;
}

export function createPermissionPrimer({
  kind,
  gateway,
  storage,
}: PrimerOptions): PermissionPrimer {
  const key = primerStorageKey(kind);
  let phase: PrimerPhase | null = null;

  const save = async (value: Saved) => {
    try {
      await storage.setItem(key, value);
    } catch {
      // The answer still counts for this launch; a failed write must not re-open the primer.
    }
  };

  async function decide(): Promise<PrimerPhase> {
    let status: OsStatus;
    try {
      status = await gateway.check(kind);
    } catch {
      return 'manual';
    }
    if (status === 'granted') return 'granted';
    let saved: string | null;
    try {
      saved = await storage.getItem(key);
    } catch {
      return 'manual';
    }
    return saved === null && status === 'undetermined' ? 'primer' : 'manual';
  }

  return {
    async begin() {
      phase = await decide();
      return phase;
    },
    async accept() {
      if (phase !== 'primer') return phase ?? 'manual';
      phase = 'manual';
      await save('prompting');
      let outcome: NativeOutcome;
      try {
        outcome = await gateway.request(kind);
      } catch {
        outcome = 'denied';
      }
      await save(outcome === 'granted' ? 'granted' : 'denied');
      phase = outcome === 'granted' ? 'granted' : 'manual';
      return phase;
    },
    async decline() {
      if (phase !== 'primer') return phase ?? 'manual';
      await save('deferred');
      phase = 'manual';
      return phase;
    },
  };
}
