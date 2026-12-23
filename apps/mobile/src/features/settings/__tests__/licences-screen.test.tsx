/**
 * K-10 open-source licences: every font the app bundles and every content seed source is listed, derived from the repo
 * (package.json, the lockfile, the root layout's loaded fonts and content/catalogue.json), with its licence text.
 */
import { act, fireEvent, screen } from '@testing-library/react-native';
import { fontLicences } from '@/theme/font-licences';
import { appRoot, fs, path } from '@/theme/__tests__/node';
import { t } from '@/lib/i18n';
import { renderKit } from '@/ui/__tests__/kit-harness';
import { licenceTexts } from '../licence-texts';
import { artworkLicences } from '../artwork-licences';
import { LicencesScreen } from '../LicencesScreen';
import { seedSources } from '../seed-sources';

const mockBrowser = jest.fn();
jest.mock('expo-web-browser', () => ({
  openBrowserAsync: (...args: unknown[]) => mockBrowser(...args),
}));
jest.mock('react-native-reanimated', () =>
  jest.requireActual('@/motion/__tests__/reanimated-fake'),
);
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: jest.fn(() => ({ width: 411, height: 914, scale: 2.625, fontScale: 1 })),
}));
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => {}),
}));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: jest.requireActual('react-native').View,
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), push: jest.fn(), canGoBack: () => true }),
}));

const read = (file: string) => fs.readFileSync(path.join(appRoot, file), 'utf8');

/** Font packages the app bundles: its direct @expo-google-fonts dependencies and every one in the lockfile. */
function bundledFontPackages(): string[] {
  const { dependencies } = JSON.parse(read('package.json')) as {
    dependencies: Record<string, string>;
  };
  const direct = Object.keys(dependencies).filter((name) => name.startsWith('@expo-google-fonts/'));
  const lockfile = read('../../pnpm-lock.yaml');
  const locked = [...lockfile.matchAll(/^ {2}'(@expo-google-fonts\/[\w-]+)@[\w.-]+':$/gm)].map(
    ([, id]) => id!,
  );
  return [...new Set([...direct, ...locked])].sort();
}

/** Every family the root layout loads. */
function loadedFamilies(): string[] {
  const layout = read('src/app/_layout.tsx');
  return (layout.match(/useFonts\(\{([^}]*)\}\)/)?.[1] ?? '')
    .split(',')
    .map((name) => name.trim())
    .filter(Boolean);
}

interface FoodSourceEntry {
  title: string;
  licence: string;
  versions: string[];
  creditRequired: boolean;
  attribution: { name: string; url: string };
  licenceName: string;
  photos: string;
}

/** The registry: exercise text sources (CT-1) and licensed food data sources (G14.data, owner decision D9). */
function catalogue() {
  return JSON.parse(read('../../content/catalogue.json')) as {
    sources: Record<string, { licence: string; versions: string[] }>;
    foodSources: Record<string, FoodSourceEntry>;
  };
}

/** Every content source the registry lists, exercise and food. */
function catalogueSources(): string[] {
  const { sources, foodSources } = catalogue();
  return [...Object.keys(sources), ...Object.keys(foodSources ?? {})].sort();
}

describe('LicencesScreen (K-10)', () => {
  it('derives a non-empty font list from the repo (guards the derivation itself)', () => {
    expect(bundledFontPackages().length).toBeGreaterThanOrEqual(4);
    expect(loadedFamilies().length).toBeGreaterThanOrEqual(4);
    expect(catalogueSources().length).toBeGreaterThanOrEqual(1);
  });

  it('lists every bundled font package, by family, with its licence and version', async () => {
    await renderKit(<LicencesScreen />);
    const listed = fontLicences.map((entry) => entry.package).sort();
    expect(listed).toEqual(bundledFontPackages());
    for (const entry of fontLicences) {
      expect(screen.getByText(entry.family)).toBeOnTheScreen();
      expect(
        screen.getByText(`${entry.licence.name} · ${entry.package} ${entry.version}`),
      ).toBeOnTheScreen();
    }
  });

  it('covers every font the root layout loads', () => {
    const covered = new Set(fontLicences.flatMap((entry) => entry.files));
    expect(loadedFamilies().filter((family) => !covered.has(family))).toEqual([]);
  });

  it('lists every content seed source CT-1 registers, and no other', async () => {
    expect(seedSources.map((source) => source.id).sort()).toEqual(catalogueSources());
    const registry = catalogue();
    for (const source of seedSources) {
      const entry = registry.sources[source.id] ?? registry.foodSources[source.id]!;
      expect(source.licence).toBe(entry.licence);
      expect(source.versions).toEqual(entry.versions);
    }
    await renderKit(<LicencesScreen />);
    expect(screen.getByText('FitLog original exercise text')).toBeOnTheScreen();
  });

  it('credits every licensed food source the registry says needs a credit, with its licence, link and versions', async () => {
    const { foodSources } = catalogue();
    const required = Object.entries(foodSources).filter(([, entry]) => entry.creditRequired);
    // Guards the derivation: Open Food Facts (ODbL) must be among the sources that need a credit.
    expect(required.map(([id]) => id)).toContain('open-food-facts');
    await renderKit(<LicencesScreen />);
    for (const [id, entry] of required) {
      const source = seedSources.find((candidate) => candidate.id === id)!;
      expect(source.credit).toBeDefined();
      const credit = t(source.credit!);
      expect(credit).toContain(entry.attribution.name);
      expect(credit).toContain(entry.attribution.url);
      expect(credit).toContain(entry.licenceName);
      expect(screen.getByText(credit)).toBeOnTheScreen();
    }
  });

  it('lists every food source on screen with its licence name and versions, and bundles no product photos', async () => {
    const { foodSources } = catalogue();
    await renderKit(<LicencesScreen />);
    for (const [id, entry] of Object.entries(foodSources)) {
      const source = seedSources.find((candidate) => candidate.id === id)!;
      expect(screen.getByText(t(source.title))).toBeOnTheScreen();
      expect(
        screen.getByText(`${entry.licenceName} · versions ${entry.versions.join(', ')}`),
      ).toBeOnTheScreen();
      expect(entry.photos).toBe('not bundled');
    }
  });

  it('ships each font’s licence text byte for byte and shows it on request', async () => {
    for (const entry of fontLicences)
      expect(licenceTexts[entry.noticeFile]).toBe(read(entry.noticeFile));
    await renderKit(<LicencesScreen />);
    const first = fontLicences[0]!;
    const show = screen.getAllByRole('button', { name: `Show licence text, ${first.family}` })[0]!;
    await act(async () => fireEvent.press(show));
    expect(screen.getByText(licenceTexts[first.noticeFile]!)).toBeOnTheScreen();
    expect(show.props.accessibilityState).toMatchObject({ expanded: true });
  });

  it('carries both body diagram notices byte for byte, copyright lines included (AP-4)', () => {
    expect(artworkLicences.map((entry) => entry.noticeFile)).toEqual([
      'assets/licenses/musclemap-MIT.txt',
      'assets/licenses/react-native-body-highlighter-MIT.txt',
    ]);
    for (const entry of artworkLicences) expect(entry.text).toBe(read(entry.noticeFile));
    const [musclemap, highlighter] = artworkLicences;
    expect(musclemap!.text).toContain('Copyright (c) 2026 Melih Colpan');
    expect(highlighter!.text).toContain('Copyright (c) 2022 ELABBASSI Hicham');
    for (const entry of artworkLicences)
      expect(entry.text).toContain('Permission is hereby granted');
  });

  it('shows each body diagram source, its copyright and its licence text on request (AP-4)', async () => {
    await renderKit(<LicencesScreen />);
    for (const entry of artworkLicences) {
      expect(screen.getByText(entry.name)).toBeOnTheScreen();
      expect(screen.getByText(entry.copyright)).toBeOnTheScreen();
      expect(entry.text).toContain(entry.copyright);
      await act(async () =>
        fireEvent.press(screen.getByRole('button', { name: `Show licence text, ${entry.name}` })),
      );
      expect(screen.getByText(entry.text)).toBeOnTheScreen();
    }
  });

  it('says where scanned barcodes are looked up, under which licences, and what is sent (AP-7)', async () => {
    await renderKit(<LicencesScreen />);
    expect(screen.getByRole('header', { name: 'Barcode scanning' })).toBeOnTheScreen();
    const notice = screen.getByText(/^Scanned barcodes are looked up in Open Food Facts/);
    for (const part of [
      'https://openfoodfacts.org',
      'Open Database License (ODbL) 1.0',
      'Database Contents License (DbCL) 1.0',
      'Only the barcode number is sent',
      'Product photos are not used',
    ])
      expect(notice).toHaveTextContent(part, { exact: false });
  });

  it('links to the database and to its licence (AP-7)', async () => {
    const open = mockBrowser.mockReset().mockResolvedValue({ type: 'opened' });
    await renderKit(<LicencesScreen />);
    for (const [name, url] of [
      ['openfoodfacts.org website', 'https://openfoodfacts.org'],
      ['ODbL 1.0 licence text', 'https://opendatacommons.org/licenses/odbl/1-0/'],
    ] as const) {
      await act(async () => {
        fireEvent.press(screen.getByRole('link', { name }));
      });
      expect(open).toHaveBeenLastCalledWith(url);
    }
  });

  it('a font notice without a copyright line says so', async () => {
    await renderKit(<LicencesScreen />);
    const missing = fontLicences.filter((entry) => entry.copyright === null).length;
    expect(screen.getAllByText('Its licence file has no copyright line.')).toHaveLength(missing);
    for (const entry of fontLicences.filter((e) => e.copyright !== null))
      expect(screen.getByText(entry.copyright!)).toBeOnTheScreen();
  });
});
