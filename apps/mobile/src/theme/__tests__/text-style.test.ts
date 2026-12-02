import { createTheme } from '../theme';
import { momentum } from '../themes/momentum';
import { fontFiles } from '../tokens';
import { textStyleFor, type TypeVariant } from '../typography';

const android = createTheme(momentum, 'dark', 'android');
const variants = Object.keys(android.typography) as TypeVariant[];
const devanagariFamilies: readonly string[] = Object.values(fontFiles.devanagari);

describe('textStyleFor (the one place a variant becomes a rendered style)', () => {
  it.each(variants)('gives %s its Latin style and scaling cap for Latin text', (variant) => {
    expect(textStyleFor(android, variant, 'latin')).toEqual({
      style: android.typography[variant],
      maxFontSizeMultiplier: android.maxFontSizeMultiplier[variant],
    });
  });

  it.each(variants)('gives %s its Devanagari style and the same scaling cap for Hindi text', (variant) => {
    expect(textStyleFor(android, variant, 'devanagari')).toEqual({
      style: android.devanagariTypography[variant],
      maxFontSizeMultiplier: android.maxFontSizeMultiplier[variant],
    });
  });

  it('sets Hindi words in Noto Sans Devanagari but keeps figures in the figure face', () => {
    expect(devanagariFamilies).toContain(textStyleFor(android, 'bodyLarge', 'devanagari').style.fontFamily);
    expect(textStyleFor(android, 'numberHero', 'devanagari').style.fontFamily).toBe(fontFiles.figures['700']);
  });
});
