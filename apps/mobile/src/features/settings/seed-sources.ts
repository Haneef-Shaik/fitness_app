import type { CopyKey } from '@/lib/i18n';

/**
 * The content sources the app's catalogue comes from: exercise text (CT-1, content/catalogue.json `sources`) and licensed food
 * data (G14.data, owner decision D9, content/catalogue.json `foodSources`). licences-screen.test.tsx fails when this list and
 * the registry differ in ids, licences or versions, and when a source whose licence requires a credit has none, so a new
 * source cannot ship unlisted or uncredited.
 */
export interface SeedSource {
  readonly id: string;
  readonly section: 'exercise' | 'food';
  readonly title: CopyKey;
  /** The licence id as the registry records it. */
  readonly licence: string;
  readonly licenceName: CopyKey;
  readonly versions: readonly string[];
  /** The attribution line the licence asks for, shown under the source. */
  readonly credit?: CopyKey;
}

export const seedSources: readonly SeedSource[] = [
  {
    id: 'fitlog-original',
    section: 'exercise',
    title: 'setSourceFitlogOriginal',
    licence: 'LicenseRef-FitLog-Original',
    licenceName: 'setLicenceFitlogOriginal',
    versions: ['2026-10-27', '2026-12-02'],
  },
  {
    id: 'usda-fdc',
    section: 'food',
    title: 'setSourceUsdaFdc',
    licence: 'CC0-1.0',
    licenceName: 'setLicenceCc0',
    versions: ['2018-04', '2024-10-31', '2026-10-29'],
    credit: 'setCreditUsdaFdc',
  },
  {
    id: 'open-food-facts',
    section: 'food',
    title: 'setSourceOpenFoodFacts',
    licence: 'ODbL-1.0',
    licenceName: 'setLicenceOdbl',
    versions: ['2026-12-12'],
    credit: 'setCreditOpenFoodFacts',
  },
];
