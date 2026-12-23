import { t, type CopyKey } from '@/lib/i18n';
import { AppText } from '@/ui';

/** Why the last thing asked was not done, read out as it appears. */
export function ErrorLine({ copyKey }: { readonly copyKey: CopyKey | null }) {
  if (!copyKey) return null;
  return (
    <AppText tone="error" accessibilityRole="alert" accessibilityLiveRegion="polite">
      {t(copyKey)}
    </AppText>
  );
}
