import type { ReactNode } from 'react';
import { t } from '@/lib/i18n';
import { ErrorState } from '@/states/ErrorState';
import { StatePanel } from '@/ui';
import type { Dashboard, DashboardState } from './dashboard';

/** The §19.3 states around a gym dashboard read: loading, then a recoverable error, then the content. */
export function DashboardGate({
  state,
  children,
}: {
  state: DashboardState;
  children: (data: Dashboard) => ReactNode;
}) {
  if (state.failure) {
    return (
      <ErrorState
        referenceId={state.failure.referenceId}
        error={state.failure.error}
        onRetry={state.reload}
      />
    );
  }
  if (!state.data) return <StatePanel kind="loading" title={t('loadingData')} />;
  return <>{children(state.data)}</>;
}
