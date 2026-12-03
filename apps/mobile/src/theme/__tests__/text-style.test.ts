import { createTheme } from '../theme';
import { momentum } from '../themes/momentum';
import { fontFiles } from '../tokens';
import { textStyleFor, type TypeVariant } from '../typography';

const android = createTheme(momentum, 'dark', 'android');
const variants = Object.keys(android.typography) as TypeVariant[];
const devanagariFamilies: readonly string[] = Object.values(fontFiles.devanagari);

describe('textStyleFor (the one place a variant becomes a rendered style)', () => {
  it.each(variants)('gives %s its Latin style unchanged at 100% text', (variant) => {
    expect(textStyleFor(android, variant, 'latin', 1)).toEqual({
      style: android.typography[variant],
      scale: 1,
    });
  });

  it.each(variants)('gives %s its Devanagari style unchanged at 100% text', (variant) => {
    expect(textStyleFor(android, variant, 'devanagari', 1)).toEqual({
      style: android.devanagariTypography[variant],
      scale: 1,
    });
  });

  it('sets Hindi words in Noto Sans Devanagari but keeps figures in the figure face', () => {
    expect(devanagariFamilies).toContain(
      textStyleFor(android, 'bodyLarge', 'devanagari', 1).style.fontFamily,
    );
    expect(textStyleFor(android, 'numberHero', 'devanagari', 1).style.fontFamily).toBe(
      fontFiles.figures['700'],
    );
  });

  // Android 14+ scales font size and line height separately and non-linearly, which shrinks line
  // boxes relative to the text and clipped glyphs on the API 34 emulator (docs/evidence/DS-2). The
  // theme therefore scales both by one factor, capped per variant, and text opts out of native scaling.
  it.each(variants)(
    'scales %s size and line height by the same capped factor at 200% text',
    (variant) => {
      for (const script of ['latin', 'devanagari'] as const) {
        const base = textStyleFor(android, variant, script, 1).style;
        const { style, scale } = textStyleFor(android, variant, script, 2);
        const expected = Math.min(2, android.maxFontSizeMultiplier[variant]);
        expect({ variant, script, scale }).toEqual({ variant, script, scale: expected });
        expect(style).toEqual({
          ...base,
          fontSize: base.fontSize * expected,
          lineHeight: base.lineHeight * expected,
        });
      }
    },
  );

  it('doubles small text, holds hero figures and follows a smaller system size down', () => {
    expect(textStyleFor(android, 'bodyLarge', 'latin', 2).style).toMatchObject({
      fontSize: 32,
      lineHeight: 48,
    });
    expect(textStyleFor(android, 'numberHero', 'latin', 2).style).toMatchObject({
      fontSize: 112,
      lineHeight: 120,
    });
    const small = textStyleFor(android, 'bodyLarge', 'latin', 0.85).style;
    expect(small.fontSize).toBeCloseTo(13.6);
    expect(small.lineHeight).toBeCloseTo(20.4);
  });

  it('lets an explicit cap replace the variant cap, and a cap below 1 mean no cap', () => {
    expect(textStyleFor(android, 'bodyLarge', 'latin', 2, 1.2).scale).toBe(1.2);
    expect(textStyleFor(android, 'numberHero', 'latin', 2, 0).scale).toBe(2);
  });
});
