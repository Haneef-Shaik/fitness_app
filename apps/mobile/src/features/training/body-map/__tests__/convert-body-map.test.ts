/** AP-4: the outline converter keeps every upstream path string as written and draws only the regions it names. */
import { bodyOutlines } from '../outlines.generated';

const converter = jest.requireActual<{
  SOURCE_COMMIT: string;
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

  it('refuses a source that lacks a region it must draw', () => {
    expect(() => converter.buildSide('front', converter.parseSwift(swift))).toThrow(/abs|missing/i);
  });

  it('splits the glutes into gluteus maximus and the upper gluteus medius pieces', () => {
    const parts = Object.fromEntries(
      [...converter.layout.back.base, ...converter.layout.back.overlays].map((slug) => [
        slug,
        [`M0 0 ${slug}`],
      ]),
    );
    parts.gluteal = ['M0 medLeft', 'M0 maxLeft', 'M0 medRight', 'M0 maxRight'];
    delete parts.gluteusMedius;
    const side = converter.buildSide('back', parts);
    expect(side.base.gluteusMedius).toBe('M0 medLeft M0 medRight');
    expect(side.base.gluteal).toBe('M0 maxLeft M0 maxRight');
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
