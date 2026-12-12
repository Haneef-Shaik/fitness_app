import type { CopyKey } from '@/lib/i18n';

/**
 * The content seed sources the app's catalogue comes from: the sources CT-1 registers in content/catalogue.json.
 * licences-screen.test.ts fails when this list and the registry differ, so a new source cannot ship unlisted.
 */
export interface SeedSource {
  readonly id: string;
  readonly title: CopyKey;
  /** The licence id as the registry records it. */
  readonly licence: string;
  readonly licenceName: CopyKey;
  readonly versions: readonly string[];
}

export const seedSources: readonly SeedSource[] = [
  {
    id: 'fitlog-original',
    title: 'setSourceFitlogOriginal',
    licence: 'LicenseRef-FitLog-Original',
    licenceName: 'setLicenceFitlogOriginal',
    versions: ['2026-10-27', '2026-12-02'],
  },
];
