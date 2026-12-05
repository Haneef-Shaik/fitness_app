import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { t } from '@/lib/i18n';
import { useShell } from '@/shell/ShellProvider';
import { NotFoundState } from '@/states/NotFoundState';
import { Header, Screen, StatePanel } from '@/ui';

/**
 * A linked member's own gym card. The register row it opens is the one the shell already knows the account is
 * linked to (the route gate admitted this route on the same data), so no second lookup can disagree with it.
 */
export function GymCardScreen() {
  const { gymId } = useLocalSearchParams<{ gymId: string }>();
  const { gyms } = useShell();
  const router = useRouter();
  if (gyms.status === 'loading') {
    return (
      <Screen>
        <Header title={t('gym')} back />
        <StatePanel kind="loading" title={t('loadingData')} />
      </Screen>
    );
  }
  const memberId = gyms.status === 'ready' ? gyms.value.linked.get(gymId.toLowerCase()) : undefined;
  if (!memberId) {
    return (
      <Screen>
        <Header title={t('gym')} back />
        <NotFoundState onGoHome={() => router.replace('/today')} />
      </Screen>
    );
  }
  return <Redirect href={{ pathname: '/gym/[gymId]/member', params: { gymId, memberId } }} />;
}
