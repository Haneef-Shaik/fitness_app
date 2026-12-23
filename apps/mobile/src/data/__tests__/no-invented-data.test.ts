import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

/**
 * QA-3 box 4 (DEC-13, PRD 25 "no sample data"): no member screen renders sample or invented data. The sources that make data up
 * (the tap and commit measurement screens and their seed, the component and states galleries) are reachable only behind a
 * build-time flag or `__DEV__`, and no other source file imports them or a fixture. A screen with nothing to show shows its
 * empty state: the screen tests that prove it are named in docs/evidence/QA-3/no-invented-data.md.
 */
const SRC = join(__dirname, '../..');
const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === '__tests__' ? [] : walk(path);
    return /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
const files = walk(SRC).map((path) => ({
  path: relative(SRC, path),
  text: readFileSync(path, 'utf8'),
}));

/** Modules that make data up for a measurement or a gallery, and the only places allowed to name them. */
const INVENTORS = [
  'features/training/logger/TapBenchmarkScreen.tsx',
  'data/CommitBenchmarkScreen.tsx',
  'data/commit-benchmark.ts',
  'data/commit-benchmark-seed.ts',
  'data/commit-benchmark-report.ts',
  'features/settings/ComponentGalleryScreen.tsx',
  'states/StatesGallery.tsx',
  'ui/KitGallery.tsx',
  'ui/TypeSpecimen.tsx',
];
const stem = (path: string) =>
  path
    .replace(/\.(ts|tsx)$/, '')
    .split('/')
    .pop() as string;
const GATED_ENTRY = new Map([
  ['app/_layout.tsx', /process\.env\.EXPO_PUBLIC_(KIT_GALLERY|TAP_BENCHMARK)/],
  ['data/MemberProvider.tsx', /process\.env\.EXPO_PUBLIC_COMMIT_BENCHMARK === '1'/],
  ['app/design-system.tsx', /__DEV__/],
  ['features/settings/AppearanceScreen.tsx', /__DEV__/],
]);

describe('no member screen renders sample or invented data', () => {
  it('the files that invent data are the ones this test knows, and each exists', () => {
    for (const path of INVENTORS) expect(files.map((f) => f.path)).toContain(path);
  });

  it.each(INVENTORS.map(stem))(
    '%s is imported only by another inventor or a gated entry',
    (name) => {
      const importers = files.filter(
        (f) =>
          !INVENTORS.includes(f.path) &&
          new RegExp(`from '[^']*/${name}'|require\\('[^']*/${name}'\\)`).test(f.text),
      );
      for (const importer of importers) {
        const gate = GATED_ENTRY.get(importer.path);
        expect(gate).toBeDefined();
        expect(importer.text).toMatch(gate as RegExp);
      }
    },
  );

  it('the build-time modes are off unless their flag is set: the require sits inside the flag test', () => {
    const layout = files.find((f) => f.path === 'app/_layout.tsx')!.text;
    for (const flag of [
      "EXPO_PUBLIC_KIT_GALLERY === 'states'",
      "EXPO_PUBLIC_TAP_BENCHMARK === '1'",
    ])
      expect(layout).toContain(flag);
    expect(readFileSync(join(SRC, 'app/design-system.tsx'), 'utf8')).toMatch(
      /__DEV__ \? <ComponentGalleryScreen \/> : <Redirect/,
    );
  });

  it('no source outside the inventors imports a fixture, a test file or the benchmark seed', () => {
    const forbidden =
      /from '[^']*(__tests__|\/fixtures?\/|-fixtures?'|commit-benchmark-seed)[^']*'|seedMemberData|REALISTIC_HISTORY/;
    const offenders = files.filter((f) => !INVENTORS.includes(f.path) && forbidden.test(f.text));
    expect(offenders.map((f) => f.path)).toEqual([]);
  });

  it('the gallery copy (sample sets and meals) is read only by the galleries', () => {
    const readers = files
      .filter((f) => /\bt[f]?\('gallery[A-Z]\w*'/.test(f.text))
      .map((f) => f.path)
      .filter((path) => !INVENTORS.includes(path));
    expect(readers).toEqual([]);
  });

  it('no member screen draws a random figure', () => {
    const random = files.filter((f) => /Math\.random|crypto\.getRandomValues|faker/.test(f.text));
    // The store's back-off jitter is the one use; it never reaches a screen.
    expect(
      random.map((f) => f.path).filter((p) => !/^data\/(member-store|cache\.web)/.test(p)),
    ).toEqual([]);
  });

  it('DEC-13 scope: no member route is a trainer, coaching, connected-health or import screen, but the P2 history import and weight sync', () => {
    // `gym/[gymId]/import.tsx` is the gym staff register import (a gym scope goal), not a member screen.
    // `import-history.tsx` is the P2 import of PRD 24.1, delivered by AP-5: DEC-13 keeps imports as P2, unlike trainer
    // and coaching scope, which it removes. `connected-apps.tsx` is the P2 weight sync of PRD 24 with Health Connect and
    // Apple Health, delivered by AP-10, on the same footing. Any other route of these kinds still fails here.
    const ALLOWED = new Set([
      'app/gym/[gymId]/import.tsx',
      'app/import-history.tsx',
      'app/connected-apps.tsx',
    ]);
    const routes = files
      .map((f) => f.path)
      .filter((p) => p.startsWith('app/') && !ALLOWED.has(p))
      .filter((p) => /trainer|coach|health|import|connect|share|\bpt\b/i.test(p));
    expect(routes).toEqual([]);
  });

  it('DEC-13 scope: the member tabs offer Today, Train, Food, Progress and the Gym card only', () => {
    const tabs = files.find((f) => f.path === 'shell/tabs.ts')!.text;
    const memberIds = [...tabs.matchAll(/const (today|train|food|progress|gym|joinGym)\b/g)].map(
      (m) => m[1],
    );
    expect(memberIds).toEqual(['today', 'train', 'food', 'progress', 'gym', 'joinGym']);
    expect(tabs).not.toMatch(/id: '(trainer|coach|health|clients|pt)/);
  });

  it('the journey text-size override is read in one place, the theme provider, and only a journey build sets it', () => {
    const readers = files
      .filter((f) => f.text.includes('EXPO_PUBLIC_JOURNEY_FONT_SCALE'))
      .map((f) => f.path);
    expect(readers).toEqual(['theme/ThemeProvider.tsx']);
  });
});
