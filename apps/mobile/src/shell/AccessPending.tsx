import { t } from '@/lib/i18n';
import { Screen, StatePanel } from '@/ui';

/** What a staff layout shows while the account's gym roles are still loading: it never redirects on a guess. */
export function AccessPending() {
  return (
    <Screen>
      <StatePanel kind="loading" title={t('checkingAccess')} />
    </Screen>
  );
}
