import { View } from 'react-native';
import { backendConfigured } from '@/lib/supabase';
import { t } from '@/lib/i18n';
import { Pop } from '@/motion';
import { useTheme } from '@/theme';
import { AppButton, AppText, Icon, Screen } from '@/ui';
import { ErrorLine, LanguageChip, TextLink } from './AuthParts';
import { ProviderButtons } from './ProviderButtons';

/**
 * A-02 welcome (owner reference, 21 Dec). The language switch sits in the top corner; the hero is one soft circle with the
 * dumbbell, ringed by a few dots, that pops in once (still with Reduce Motion), over a large headline. The actions sit in
 * the thumb zone: Google first, as one tap that signs in or signs up, an "or", then the one lime action, sign up, then the
 * route for an existing account.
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
        <AppText
          variant="display"
          accessibilityRole="header"
          // Balanced lines: no single word left alone under the headline.
          textBreakStrategy="balanced"
        >
          {t('authWelcomeHeadline')}
        </AppText>
        <AppText tone="muted" variant="bodyLarge">
          {t('authWelcomeBody')}
        </AppText>
      </View>
      <View style={{ flexGrow: 1 }} />
      <View style={{ gap: theme.spacing.md }}>
        {!backendConfigured && <ErrorLine message={t('authBackendOff')} />}
        <ProviderButtons divider />
        <AppButton label={t('authGetStarted')} onPress={onSignUp} disabled={!backendConfigured} />
        <TextLink label={t('authHaveAccount')} onPress={onLogin} />
      </View>
    </Screen>
  );
}

/** The welcome art: the dumbbell in a large soft circle, with lime and tonal dots around it. Decorative. */
function HeroShapes({ side }: { side: number }) {
  const { theme } = useTheme();
  const circle = side * 2;
  const dot = (size: number, role: 'primaryContainer' | 'secondaryContainer', at: object) => (
    <View
      style={{
        position: 'absolute',
        width: size,
        height: size,
        borderRadius: theme.radius.full,
        backgroundColor: theme.colors[role],
        ...at,
      }}
    />
  );
  const { xs, sm, md, lg, xl } = theme.spacing;
  return (
    <View
      testID="welcome-hero"
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      style={{ alignItems: 'center', justifyContent: 'center', height: circle + xl * 2 }}
    >
      <View style={{ width: circle + xl * 2, height: circle + xl * 2 }}>
        {dot(md, 'primaryContainer', { left: 0, top: xl })}
        {dot(sm, 'secondaryContainer', { right: xs, top: lg })}
        {dot(lg + xs, 'secondaryContainer', { right: 0, bottom: xl })}
        {dot(sm, 'primaryContainer', { left: md, bottom: sm })}
        <Pop from={0.4} style={{ position: 'absolute', left: xl, top: xl }}>
          <View
            style={{
              width: circle,
              height: circle,
              borderRadius: theme.radius.full,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: theme.colors.secondaryContainer,
            }}
          >
            <Icon name="fitness_center" role="onSecondaryContainer" size={side * 0.75} />
          </View>
        </Pop>
      </View>
    </View>
  );
}
