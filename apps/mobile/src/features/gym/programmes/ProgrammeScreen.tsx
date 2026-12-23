import type { ReactNode } from 'react';
import { t, tf } from '@/lib/i18n';
import { AppText, Header, Screen, StatePanel } from '@/ui';
import { useGym } from '../GymProvider';

/**
 * The frame every staff programme screen shares: the gym and section above the title, and an unauthorised state for a role the
 * permission matrix does not give programmes to (PRD 16.2). The children mount only for an allowed role, so nothing is read
 * for anyone else.
 */
export function ProgrammeScreen({
  title,
  children,
}: {
  readonly title: string;
  readonly children: ReactNode;
}) {
  const { gym, can } = useGym();
  return (
    <Screen>
      <Header title={title} back />
      <AppText variant="caption" tone="muted">
        {tf('gpEyebrow', { gym: gym.name })}
      </AppText>
      {can('programme.offer') ? (
        children
      ) : (
        <StatePanel kind="unauthorized" title={t('gymUnavailableTitle')} />
      )}
    </Screen>
  );
}
