/** AP-4: the outline converter keeps every upstream path string as written and draws only the regions it names. */
import { appRoot, fs, path } from '@/theme/__tests__/node';
import { bodyOutlines } from '../outlines.generated';

const { createHash } = jest.requireActual<{
  createHash(name: string): { update(text: string): { digest(as: 'hex'): string } };
}>('node:crypto');

const converter = jest.requireActual<{
  SOURCE_COMMIT: string;
  SOURCE_SHA256: Record<'front' | 'back', string>;
  verifySource(side: 'front' | 'back', source: string): void;
  parseSwift(source: string): Record<string, string[]>;
  buildSide(
    side: 'front' | 'back',
    parts: Record<string, string[]>,
  ): { viewBox: string; base: Record<string, string>; overlays: Record<string, string> };
  layout: Record<'front' | 'back', { base: string[]; overlays: string[] }>;
}>('../../../../../scripts/convert-body-map.cjs');

const swift = `
    static let paths: [BodyPartPathData] = [
        BodyPartPathData(
            slug: .chest,
            left: [
                "M1 2c-18.95-17.19 0 01-.19-.21z"
            ],
            right: [
                "M3 4h5z"
            ]
        ),
        BodyPartPathData(
            slug: .head,
            common: ["M9 9z"]
        ),
    ]
`;

describe('convert-body-map', () => {
  it('reads each slug with its left, right and common paths, compact arc flags untouched', () => {
    expect(converter.parseSwift(swift)).toEqual({
      chest: ['M1 2c-18.95-17.19 0 01-.19-.21z', 'M3 4h5z'],
      head: ['M9 9z'],
    });
  });

  it('refuses a region listed twice, which would silently drop the first', () => {
    expect(() => converter.parseSwift(`${swift}\n slug: .head,`)).toThrow(/head/);
  });

  it('refuses a source file that is not the pinned one', () => {
    expect(() => converter.verifySource('front', swift)).toThrow(/sha256/);
  });

  it('refuses a path holding anything but SVG path data', () => {
    const parts = Object.fromEntries(
      [...converter.layout.front.base, ...converter.layout.front.overlays].map((slug) => [
        slug,
        ['M0 0'],
      ]),
    );
    parts.chest = ['M0 0 <script>'];
    expect(() => converter.buildSide('front', parts)).toThrow(/chest/);
  });

  it('the checked-in outlines are what the converter wrote from the pinned source', () => {
    const file = fs.readFileSync(
      path.join(appRoot, 'src/features/training/body-map/outlines.generated.ts'),
      'utf8',
    );
    expect(file).toContain(converter.SOURCE_COMMIT);
    for (const hash of Object.values(converter.SOURCE_SHA256)) expect(file).toContain(hash);
    // Catches a hand edit, truncation or swap: the header records the digest of the data it was written with.
    const digest = createHash('sha256').update(JSON.stringify(bodyOutlines)).digest('hex');
    expect(file).toContain(`sha256 outlines ${digest}`);
  });

  it('refuses a source that lacks a region it must draw', () => {
    expect(() => converter.buildSide('front', converter.parseSwift(swift))).toThrow(/abs|missing/i);
  });

  it('splits the glutes into gluteus maximus and the upper gluteus medius pieces', () => {
    const parts = Object.fromEntries(
      [...converter.layout.back.base, ...converter.layout.back.overlays].map((slug) => [
        slug,
        ['M0 0'],
      ]),
    );
    // Left medius, left maximus, right medius, right maximus.
    parts.gluteal = ['M1 1', 'M2 2', 'M3 3', 'M4 4'];
    delete parts.gluteusMedius;
    const side = converter.buildSide('back', parts);
    expect(side.base.gluteusMedius).toBe('M1 1 M3 3');
    expect(side.base.gluteal).toBe('M2 2 M4 4');
    expect(side.viewBox).toBe('718 95 727 1280');
  });

  it('refuses glutes that are not the four pieces the split assumes', () => {
    const parts = Object.fromEntries(
      [...converter.layout.back.base, ...converter.layout.back.overlays].map((slug) => [
        slug,
        ['M0 0'],
      ]),
    );
    parts.gluteal = ['M0 a', 'M0 b'];
    expect(() => converter.buildSide('back', parts)).toThrow(/gluteal/);
  });

  it('the checked-in outlines hold exactly the regions of the layout, each a path', () => {
    for (const side of ['front', 'back'] as const) {
      const outline = bodyOutlines[side];
      expect(Object.keys(outline.base)).toEqual(converter.layout[side].base);
      expect(Object.keys(outline.overlays)).toEqual(converter.layout[side].overlays);
      for (const d of [...Object.values(outline.base), ...Object.values(outline.overlays)])
        expect(d).toMatch(/^M/);
    }
  });
});
