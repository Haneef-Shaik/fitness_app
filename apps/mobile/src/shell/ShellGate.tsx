import { useEffect, useMemo, useState, type PropsWithChildren } from 'react';
import { useGlobalSearchParams, usePathname, useRouter, type Href } from 'expo-router';
import { t } from '@/lib/i18n';
import { Screen, StatePanel } from '@/ui';
import { resolveDeepLink, type AccessContext, type Resolution } from './deep-link';
import { useShell } from './ShellProvider';
import type { Workspace } from './workspace';

/** The route to resolve, as a link: the focused path plus the one query parameter that names a record. */
export function linkFor(pathname: string, memberId: string | string[] | undefined): string {
  const id = Array.isArray(memberId) ? memberId[0] : memberId;
  return id ? `${pathname}?memberId=${encodeURIComponent(id)}` : pathname;
}

/**
 * Resolves the focused route (identity, tenant, consent, entitlement) before any of it renders. While access
 * data loads it shows a loading panel; a denied or missing route is replaced by the current workspace and its
 * content is never mounted. The identity step is done above this gate: MemberProvider shows sign-in until
 * there is a session and a profile.
 *
 * "Current workspace" is the last workspace a route was allowed in, never the one a denied link names.
 */
export function ShellGate({ children }: PropsWithChildren) {
  const shell = useShell();
  const router = useRouter();
  const pathname = usePathname();
  const { memberId } = useGlobalSearchParams<{ memberId?: string }>();
  const [currentGymId, setCurrentGymId] = useState<string | null>(null);
  const { userId, gyms, consent, entitlements, gymTab } = shell;

  const context = useMemo<AccessContext>(() => {
    const current: Workspace = currentGymId
      ? { kind: 'gym', gymId: currentGymId }
      : { kind: 'personal', gym: gymTab };
    return { identity: { userId }, current, gyms, consent, entitlements };
  }, [userId, gyms, consent, entitlements, currentGymId, gymTab]);
  const resolution: Resolution = resolveDeepLink(linkFor(pathname, memberId), context);

  // Adjusted during render, not in an effect: the workspace follows the last route that was allowed.
  const allowedWorkspace =
    resolution.kind !== 'allow'
      ? undefined
      : resolution.route.scope === 'gym-staff' && resolution.workspace.kind === 'gym'
        ? resolution.workspace.gymId
        : resolution.route.scope === 'personal'
          ? null
          : undefined;
  if (allowedWorkspace !== undefined && allowedWorkspace !== currentGymId) {
    setCurrentGymId(allowedWorkspace);
  }

  // The target as a string, so the effect runs once per distinct destination and not once per render.
  const targetKey = resolution.kind === 'fallback' ? JSON.stringify(resolution.to) : null;
  useEffect(() => {
    if (targetKey !== null) router.replace(JSON.parse(targetKey) as Href);
  }, [targetKey, router]);

  if (resolution.kind === 'allow') return <>{children}</>;
  return (
    <Screen>
      <StatePanel kind="loading" title={t('checkingAccess')} />
    </Screen>
  );
}
