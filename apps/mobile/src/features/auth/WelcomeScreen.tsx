import { View } from 'react-native';
import { backendConfigured } from '@/lib/supabase';
import { t } from '@/lib/i18n';
import { Pop } from '@/motion';
import { useTheme } from '@/theme';
import { AppButton, AppText, Screen, ShapeBadge } from '@/ui';
import { ErrorLine, LanguageChip, TextLink } from './AuthParts';
import { ProviderButtons } from './ProviderButtons';

/**
 * A-02 welcome. The language switch sits in the top corner; the hero is three Momentum shapes (train, eat, records) that
 * pop in once (still with Reduce Motion), over a large headline. The actions sit in the thumb zone: Google first, as one
 * tap that signs in or signs up, then the one lime action, sign up, then the route for an existing account.
 */
export function WelcomeScreen({
  onSignUp,
  onLogin,
}: {
  onSignUp: () => void;
  onLogin: () => void;
}) {
  const { theme } = useTheme();
  const hero = theme.dimensions.heroArt;
  return (
    <Screen fill>
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
        <LanguageChip />
      </View>
      <HeroShapes side={hero} />
      <View style={{ gap: theme.spacing.md }}>
        <AppText variant="display" accessibilityRole="header">
          {t('authWelcomeHeadline')}
        </AppText>
        <AppText tone="muted" variant="bodyLarge">
          {t('authWelcomeBody')}
        </AppText>
      </View>
      <View style={{ flexGrow: 1 }} />
      <View style={{ gap: theme.spacing.md }}>
        {!backendConfigured && <ErrorLine message={t('authBackendOff')} />}
        <ProviderButtons />
        <AppButton label={t('authGetStarted')} onPress={onSignUp} disabled={!backendConfigured} />
        <TextLink label={t('authHaveAccount')} onPress={onLogin} />
      </View>
    </Screen>
  );
}

/** The welcome art: a large train badge with the eat and records badges stuck on beside it, like stickers. Decorative. */
function HeroShapes({ side }: { side: number }) {
  const { theme } = useTheme();
  const large = Math.round(side * 1.6);
  const small = Math.round(side * 0.75);
  return (
    <View
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      style={{ flexDirection: 'row', alignItems: 'center', height: large + theme.spacing.xl }}
    >
      <Pop from={0.4}>
        <ShapeBadge icon="fitness_center" shape="cookie12" tone="accent" size={large} />
      </Pop>
      <Pop from={0.6} style={{ marginLeft: -theme.spacing.xl, marginTop: theme.spacing.xxl }}>
        <ShapeBadge icon="restaurant" shape="clover4" tone="tonal" size={side} />
      </Pop>
      <Pop from={0.6} style={{ marginLeft: -theme.spacing.md, marginTop: -theme.spacing.section }}>
        <ShapeBadge icon="trophy" shape="cookie9" tone="neutral" size={small} />
      </Pop>
    </View>
  );
}
