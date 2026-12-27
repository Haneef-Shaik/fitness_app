import { ExternalLink } from '@/features/food/barcode/ExternalLink';
import { t } from '@/lib/i18n';
import { PRIVACY_POLICY_URL } from '@/lib/legal-links';

/** The privacy policy, which Google Play wants reachable from inside the app and not only from the store page. */
export const PrivacyPolicyLink = () => (
  <ExternalLink label={t('legalReadPrivacy')} url={PRIVACY_POLICY_URL} />
);
