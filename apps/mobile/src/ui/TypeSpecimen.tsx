import { View } from 'react-native';
import { t } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { typeScale } from '@/theme/tokens';
import { AppText } from './AppText';
import { Screen } from './Screen';

/**
 * A QA-only type specimen: every ramp step in English and Hindi, each line box tinted so clipping
 * shows. It exists for the DS-2 text-scaling captures on a release build, which cannot reach the
 * `__DEV__` gallery. It renders only in a build made with `EXPO_PUBLIC_TYPE_SPECIMEN=1`; production
 * builds leave that unset, so the root layout never shows it.
 */
export function isTypeSpecimenBuild(flag: string | undefined): boolean {
  return flag === '1';
}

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
} as const;

/** Above this size a sample is a heading, so the short one keeps the page scannable at 200%. */
const SHORT_SAMPLE_FROM_SIZE = 24;
type ScaleName = keyof typeof typeScale;
const SCALE_NAMES = Object.keys(typeScale) as ScaleName[];

function SpecimenRow({ variant }: { variant: ScaleName }) {
  const { theme } = useTheme();
  const token = typeScale[variant];
  const box = { backgroundColor: theme.colors.surfaceHigh };
  const samples = token.fontSize > SHORT_SAMPLE_FROM_SIZE ? SPECIMEN_SAMPLES.short : SPECIMEN_SAMPLES.long;
  return <View style={{ gap: theme.spacing.xs }}>
    <AppText variant="labelSmall" tone="muted" lang="en" maxFontSizeMultiplier={1}>
      {`${variant} ${token.fontSize}/${token.lineHeight}`}
    </AppText>
    {token.role === 'figures'
      ? <AppText testID={`specimen-figures-${variant}`} variant={variant} lang="en" style={box}>{SPECIMEN_SAMPLES.figures}</AppText>
      : <>
        <AppText testID={`specimen-en-${variant}`} variant={variant} lang="en" style={box}>{samples.en}</AppText>
        <AppText testID={`specimen-hi-${variant}`} variant={variant} lang="hi" style={box}>{samples.hi}</AppText>
      </>}
  </View>;
}

export function TypeSpecimen() {
  return <Screen>
    {SCALE_NAMES.map((variant) => <SpecimenRow key={variant} variant={variant} />)}
  </Screen>;
}
