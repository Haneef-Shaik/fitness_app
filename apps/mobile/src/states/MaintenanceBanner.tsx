import { t, tf } from '@/lib/i18n';
import { Banner } from '@/ui';

export interface MaintenanceBannerProps {
  /** The capability that is affected, named in the member's words (from `t()`). */
  capability: string;
  /** The service is slow or partly down, rather than closed for planned maintenance. */
  degraded?: boolean;
  testID?: string;
}

/**
 * L-08 (PRD §19.3): a warning banner that names what is affected and says workout logging still saves
 * on the device, because read-only maintenance keeps local workout writes.
 */
export function MaintenanceBanner({
  capability,
  degraded = false,
  testID,
}: MaintenanceBannerProps) {
  return (
    <Banner
      kind="warning"
      testID={testID}
      title={t(degraded ? 'maintenanceDegradedTitle' : 'maintenanceTitle')}
      message={tf(degraded ? 'maintenanceDegradedBody' : 'maintenanceBody', { capability })}
    />
  );
}
