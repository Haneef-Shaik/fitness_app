import { useEffect, useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { t } from '@/lib/i18n';
import { useShell } from '@/shell/ShellProvider';
import { Screen, StatePanel } from '@/ui';
import { JoinGymFlow, type LinkedGym } from './JoinGymFlow';

/** How long the card waits for the account's gyms to show the new link before the member is sent to the personal app. */
export const JOIN_WAIT_MS = 10_000;

type Next = { readonly gymId: string; readonly to: 'card' | 'permissions' };

/**
 * `/gym-join`: A-13a/b for a signed-in member who is already in the app (the Gym tab, the workspace switcher or a link with
 * `?code=`). After a claim the account's gyms are read again and the card opens only once the route gate can see the link, so
 * the member never lands on a "not found" for a gym they just joined. "Not now" claims nothing and returns to where they came from.
 */
export function GymJoinScreen() {
  const { code } = useLocalSearchParams<{ code?: string }>();
  const router = useRouter();
  const { gyms, refresh } = useShell();
  const [next, setNext] = useState<Next | null>(null);
  const seen =
    next !== null && gyms.status === 'ready' && gyms.value.linked.has(next.gymId.toLowerCase());

  useEffect(() => {
    if (next === null) return;
    if (seen) {
      router.replace({
        pathname: next.to === 'card' ? '/gym/[gymId]/card' : '/gym/[gymId]/permissions',
        params: { gymId: next.gymId },
      });
      return;
    }
    const timer = setTimeout(() => router.replace('/today'), JOIN_WAIT_MS);
    return () => clearTimeout(timer);
  }, [next, seen, router]);

  const open = (to: Next['to']) => (gym: LinkedGym) => {
    refresh();
    setNext({ gymId: gym.gymId, to });
  };

  if (next !== null) {
    return (
      <Screen>
        <StatePanel kind="loading" title={t('loadingData')} />
      </Screen>
    );
  }
  return (
    <JoinGymFlow
      {...(typeof code === 'string' ? { initialCode: code } : {})}
      onLinked={open('card')}
      onOpenPermissions={open('permissions')}
      onDecline={() => (router.canGoBack() ? router.back() : router.replace('/today'))}
    />
  );
}
