import { ActivityIndicator, Pressable, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { SvgXml } from 'react-native-svg';
import { usePressScale } from '@/motion';
import { useTheme } from '@/theme';
import { googleButtonTheme, googleGMarkXml } from '@/theme/themes/google-brand';
import { AppText } from '@/ui';

/** Google's guidelines draw the G at 20 dp on a 40 dp button; it keeps that size on our taller one. */
const G_MARK_SIZE = 20;

/**
 * "Continue with Google" as Google's branding guidelines ask: the standard colour G on Google's own light or dark button,
 * with a pill shape that matches the app's other buttons. It is never drawn in the app accent, so the screen's one lime
 * action stays the loud thing, and Google is still at least as prominent as any other sign-in option.
 */
export function GoogleButton({
  label,
  onPress,
  loading = false,
  disabled = false,
}: {
  label: string;
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
}) {
  const { theme } = useTheme();
  const { radius, spacing, dimensions } = theme;
  const press = usePressScale();
  const brand = googleButtonTheme[theme.scheme];
  const unavailable = disabled || loading;
  return (
    <Animated.View style={press.style}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ disabled: unavailable, busy: loading }}
        disabled={unavailable}
        onPress={onPress}
        onPressIn={press.onPressIn}
        onPressOut={press.onPressOut}
        style={({ pressed }) => ({
          backgroundColor: brand.fill,
          borderColor: pressed ? theme.colors.primary : brand.stroke,
          borderWidth: dimensions.border,
          borderRadius: radius.full,
          minHeight: dimensions.buttonHeight,
          minWidth: dimensions.touchTarget,
          paddingVertical: spacing.md,
          paddingHorizontal: spacing.xl,
          justifyContent: 'center',
          opacity: disabled && !loading ? 0.6 : 1,
        })}
      >
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: spacing.md,
          }}
        >
          <View testID="google-g-mark" accessible={false} importantForAccessibility="no">
            <SvgXml xml={googleGMarkXml} width={G_MARK_SIZE} height={G_MARK_SIZE} />
          </View>
          <AppText variant="label" style={{ color: brand.ink, flexShrink: 1, textAlign: 'center' }}>
            {label}
          </AppText>
          {loading && <ActivityIndicator accessible={false} color={brand.ink} />}
        </View>
      </Pressable>
    </Animated.View>
  );
}
