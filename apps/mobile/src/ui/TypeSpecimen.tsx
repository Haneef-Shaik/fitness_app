import { View } from 'react-native';
import { t } from '@/lib/i18n';
import { textStyleFor, useTheme, type TextScript } from '@/theme';
import { typeScale } from '@/theme/tokens';
import { AppText } from './AppText';
import { Screen } from './Screen';

const joinHindi = (...parts: string[]) => parts.join(' ');

/**
 * Catalogue text only. Short samples carry Latin capitals and descenders, and the Devanagari marks
 * that clip first: below-base ृ, the stacked conjunct द्द and chandrabindu. Long samples wrap.
 */
export const SPECIMEN_SAMPLES = {
  short: {
    en: t('welcome', 'en'),
    hi: joinHindi(t('freezeRejected', 'hi'), t('cancel', 'hi'), t('thigh', 'hi')),
  },
  long: {
    en: t('welcomeBody', 'en'),
    hi: joinHindi(t('welcomeBody', 'hi'), t('freezeRejected', 'hi'), t('cancel', 'hi')),
  },
  figures: '1,00,000 · 142.5 · 12:45',
  /** One word per script (and a figure), on one line at every step and scale: the font identity check. */
  identity: { en: t('cancel', 'en'), hi: t('cancel', 'hi'), figures: '142.5' },
} as const;

/** Above this size a sample is a heading, so the short one keeps the page scannable at 200%. */
const SHORT_SAMPLE_FROM_SIZE = 24;
type ScaleName = keyof typeof typeScale;
const SCALE_NAMES = Object.keys(typeScale) as ScaleName[];
const dp = (value: number) => Number(value.toFixed(1));

/** The rendered size/line height of a variant in a script, as the capture label states it. */
function useRenderedSize(variant: ScaleName, script: TextScript) {
  const { theme, fontScale } = useTheme();
  const { style } = textStyleFor(theme, variant, script, fontScale);
  return `${dp(style.fontSize)}/${dp(style.lineHeight)}`;
}

function SpecimenRow({ variant }: { variant: ScaleName }) {
  const { theme } = useTheme();
  const figures = typeScale[variant].role === 'figures';
  const latin = useRenderedSize(variant, 'latin');
  const hindi = useRenderedSize(variant, 'devanagari');
  const box = { backgroundColor: theme.colors.surfaceHigh };
  const samples =
    typeScale[variant].fontSize > SHORT_SAMPLE_FROM_SIZE
      ? SPECIMEN_SAMPLES.short
      : SPECIMEN_SAMPLES.long;
  return (
    <View style={{ gap: theme.spacing.xs }}>
      <AppText
        testID={`specimen-label-${variant}`}
        variant="labelSmall"
        tone="muted"
        lang="en"
        allowFontScaling={false}
      >
        {figures ? `${variant} ${latin}` : `${variant} en ${latin} · hi ${hindi}`}
      </AppText>
      {figures ? (
        <>
          <AppText testID={`specimen-figures-${variant}`} variant={variant} lang="en" style={box}>
            {SPECIMEN_SAMPLES.figures}
          </AppText>
          <AppText
            testID={`specimen-id-figures-${variant}`}
            variant={variant}
            lang="en"
            style={box}
          >
            {SPECIMEN_SAMPLES.identity.figures}
          </AppText>
        </>
      ) : (
        <>
          <AppText testID={`specimen-id-en-${variant}`} variant={variant} lang="en" style={box}>
            {SPECIMEN_SAMPLES.identity.en}
          </AppText>
          <AppText testID={`specimen-id-hi-${variant}`} variant={variant} lang="hi" style={box}>
            {SPECIMEN_SAMPLES.identity.hi}
          </AppText>
          <AppText testID={`specimen-en-${variant}`} variant={variant} lang="en" style={box}>
            {samples.en}
          </AppText>
          <AppText testID={`specimen-hi-${variant}`} variant={variant} lang="hi" style={box}>
            {samples.hi}
          </AppText>
        </>
      )}
    </View>
  );
}

/**
 * A QA-only type specimen: every ramp step in English and Hindi, each line box tinted so clipping
 * shows. It exists for the DS-2 text-scaling captures on a release build, which cannot reach the
 * `__DEV__` gallery. It renders only in a build made with `EXPO_PUBLIC_TYPE_SPECIMEN=1`; production
 * builds leave that unset, and the root layout requires this module only inside its inline flag
 * test, so the bundler drops it from them.
 */
export function TypeSpecimen() {
  const { fontScale } = useTheme();
  return (
    <Screen>
      <AppText
        testID="specimen-font-scale"
        variant="labelLarge"
        lang="en"
        allowFontScaling={false}
      >{`fontScale ${fontScale}`}</AppText>
      {SCALE_NAMES.map((variant) => (
        <SpecimenRow key={variant} variant={variant} />
      ))}
    </Screen>
  );
}
