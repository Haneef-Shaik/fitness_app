import { t } from '@/lib/i18n';
import { ExternalLink } from './barcode/ExternalLink';

const OFF_HOME = 'https://world.openfoodfacts.org';

/**
 * The credit ODbL asks for, once for a list that shows values from Open Food Facts: its name, its licence and a link. Each
 * product's own page is linked where the product is opened.
 */
export const OffCredit = () => <ExternalLink label={t('barcodeFromOff')} url={OFF_HOME} />;
