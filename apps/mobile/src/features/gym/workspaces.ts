import { useCallback, useEffect, useState } from 'react';
import * as Crypto from 'expo-crypto';
import { gymWorkspaceSchema } from '@fitlog/domain';
import { requireBackend } from '@/lib/supabase';
import { parseStaffRole, type StaffRole } from '@/shell/workspace';

/** One gym the account may open: as staff, as a linked member, or both. Never a retired or unknown role. */
export interface Workspace {
  readonly gymId: string;
  readonly name: string;
  readonly code: string;
  readonly role: StaffRole | null;
  readonly linkedMemberId: string | null;
}

/**
 * Reads gym_workspaces_v1 (the server's own list of the gyms the account holds a role or a link in). An entry
 * that does not parse, or that holds neither a staff role nor a link, is left out: the switcher lists only
 * active authorised gyms (PRD 19.1), so a malformed row can never become a way in. A response that is not a
 * list at all is an error.
 */
export function parseWorkspaces(raw: unknown): Workspace[] {
  if (!Array.isArray(raw)) throw new Error('gym_workspaces_v1 did not return a list');
  const result: Workspace[] = [];
  for (const entry of raw) {
    const parsed = gymWorkspaceSchema.safeParse(entry);
    if (!parsed.success) continue;
    const { gymId, name, code, role, linkedMemberId } = parsed.data;
    const staff = parseStaffRole(role);
    if (staff === null && linkedMemberId === null) continue;
    result.push({ gymId: gymId.toLowerCase(), name, code, role: staff, linkedMemberId });
  }
  return result;
}

export async function listWorkspaces(): Promise<Workspace[]> {
  const { data, error } = await requireBackend().rpc('gym_workspaces_v1');
  if (error) throw error;
  return parseWorkspaces(data);
}

export interface WorkspacesState {
  readonly workspaces: readonly Workspace[] | null;
  readonly failure: { readonly error: unknown; readonly referenceId: string } | null;
  readonly reload: () => void;
}

export function useWorkspaces(): WorkspacesState {
  const [workspaces, setWorkspaces] = useState<readonly Workspace[] | null>(null);
  const [failure, setFailure] = useState<WorkspacesState['failure']>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    void listWorkspaces().then(
      (next) => {
        if (!active) return;
        setWorkspaces(next);
        setFailure(null);
      },
      (error: unknown) => {
        if (active) setFailure({ error, referenceId: Crypto.randomUUID() });
      },
    );
    return () => {
      active = false;
    };
  }, [attempt]);
  const reload = useCallback(() => {
    setFailure(null);
    setAttempt((n) => n + 1);
  }, []);
  return { workspaces, failure, reload };
}
