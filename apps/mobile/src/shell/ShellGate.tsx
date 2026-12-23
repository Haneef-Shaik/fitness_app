import { useEffect, type ReactElement } from 'react';
import { useGlobalSearchParams, usePathname, useRouter, type Href } from 'expo-router';
import { t } from '@/lib/i18n';
import { Screen, StatePanel } from '@/ui';
import { resolveDeepLink, type AccessContext, type Resolution } from './deep-link';
import { gymEntryTarget, isGymEntryPath } from './gym-entry';
import { useShell } from './ShellProvider';
import { parseStaffRole, type Workspace } from './workspace';

/**
 * The route to resolve, as a link: the focused path plus the one query parameter that names a record. A
 * repeated `memberId` is kept as repeated, so the resolver sees it and refuses it: the gate and a screen
 * must never read different ids from one link.
 */
export function linkFor(pathname: string, memberId: string | string[] | undefined): string {
  const ids = Array.isArray(memberId) ? memberId : memberId ? [memberId] : [];
  if (ids.length === 0) return pathname;
  return `${pathname}?${ids.map((id) => `memberId=${encodeURIComponent(id)}`).join('&')}`;
}

/** What a navigator hands a screen layout that the gate needs. */
export interface GatedScreenProps {
  readonly navigation: { readonly isFocused: () => boolean };
  readonly children: ReactElement;
}

function allowedStaffGym(resolution: Resolution): string | null {
  if (resolution.kind !== 'allow') return null;
  if (resolution.route.scope !== 'gym-staff' || resolution.workspace.kind !== 'gym') return null;
  return resolution.workspace.gymId;
}

/**
 * The root navigator's `screenLayout`: resolves the focused route (identity, tenant, consent, entitlement)
 * before its screen renders. While access data loads it shows a loading panel; a denied or missing route
 * shows the panel too and is replaced by the current workspace, so its content is never mounted. The
 * navigator itself stays mounted throughout, so no navigation state is lost and `router.replace` always has a
 * navigator to act on. Screens underneath the focused one were admitted when they were focused and are
 * checked again when they come back into focus.
 *
 * The identity step is done above this gate: MemberProvider shows sign-in until there is a session and a
 * profile. "Current workspace" is the last workspace a route was allowed in, never the one a denied link names.
 */
export function ShellScreenGate({ navigation, children }: GatedScreenProps) {
  const shell = useShell();
  const router = useRouter();
  const pathname = usePathname();
  const { memberId } = useGlobalSearchParams<{ memberId?: string | string[] }>();
  const focused = navigation.isFocused();
  const { userId, gyms, cachedLinked, consent, entitlements, gymTab, gymPilotEnabled } = shell;
  const { getCurrentGymId, setCurrentGymId } = shell;

  // Built on every render, not memoised: the current gym lives in a ref and must be read fresh.
  const currentGymId = getCurrentGymId();
  const current: Workspace = currentGymId
    ? { kind: 'gym', gymId: currentGymId }
    : { kind: 'personal', gym: gymTab };
  const context: AccessContext = {
    identity: { userId },
    current,
    gyms,
    cachedLinked,
    consent,
    entitlements,
    gymPilotEnabled,
  };
  // The bare gym path is the entry to that workspace: send it to the workspace's own first screen.
  const entry = gymEntryTarget(pathname, gyms);
  // While the roles load, that path waits (the loading panel) instead of reading as a missing route.
  const resolution: Resolution = entry
    ? { kind: 'fallback', reason: 'unavailable', to: entry }
    : isGymEntryPath(pathname) && gyms.status === 'loading'
      ? { kind: 'pending', waitingFor: 'tenant' }
      : resolveDeepLink(linkFor(pathname, memberId), context);

  const allowedGymId = allowedStaffGym(resolution);
  const allowedPersonal =
    resolution.kind === 'allow' &&
    resolution.route.scope === 'personal' &&
    !resolution.route.keepsWorkspace;
  useEffect(() => {
    if (!focused) return;
    if (allowedGymId) setCurrentGymId(allowedGymId);
    else if (allowedPersonal) setCurrentGymId(null);
  }, [focused, allowedGymId, allowedPersonal, setCurrentGymId]);

  // A stored workspace whose role is gone (revoked, retired, unknown) is dropped, so it can never be reopened.
  // Unknown while loading or unreadable: kept, because it is the gate's fallback only while the role is confirmed.
  const staleGym =
    currentGymId && gyms.status === 'ready' && !parseStaffRole(gyms.value.roles.get(currentGymId))
      ? currentGymId
      : null;
  useEffect(() => {
    if (staleGym && getCurrentGymId() === staleGym) setCurrentGymId(null);
  }, [staleGym, getCurrentGymId, setCurrentGymId]);

  // The target as a string, so the effect runs once per distinct destination and not once per render.
  const targetKey =
    focused && resolution.kind === 'fallback' ? JSON.stringify(resolution.to) : null;
  useEffect(() => {
    if (targetKey !== null) router.replace(JSON.parse(targetKey) as Href);
  }, [targetKey, router]);

  if (!focused || resolution.kind === 'allow') return children;
  return (
    <Screen>
      <StatePanel kind="loading" title={t('checkingAccess')} />
    </Screen>
  );
}

/** The `screenLayout` prop for the root navigator. */
export function shellScreenLayout(props: GatedScreenProps): ReactElement {
  return <ShellScreenGate {...props} />;
}
