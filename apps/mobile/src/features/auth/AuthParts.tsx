import { useState, type PropsWithChildren, type ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import {
  LANGUAGE_NAMES,
  getCurrentLocale,
  setCurrentLocale,
  t,
  tf,
  type CopyKey,
} from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppText, Card, Field, Icon, Screen } from '@/ui';
import { passwordMeter } from './auth-rules';

/** A text button that goes one screen back. The auth flow runs above the router, so it never uses the router's back. */
export function BackLink({ onPress }: { onPress: () => void }) {
  const { theme } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={t('back')}
      style={{
        minHeight: theme.dimensions.touchTarget,
        minWidth: theme.dimensions.touchTarget,
        alignSelf: 'flex-start',
        justifyContent: 'center',
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm }}>
        <Icon name="arrow_back" role="primary" />
        <AppText tone="accent">{t('back')}</AppText>
      </View>
    </Pressable>
  );
}

/**
 * The common frame of the signed-out screens: a top row (back on the left, `corner` on the right), a title, a line under
 * it, then the body. `footer` sits at the foot of the screen, under the body, for the route to the other screen.
 */
export function AuthFrame({
  title,
  subtitle,
  onBack,
  corner,
  footer,
  compact = false,
  children,
}: PropsWithChildren<{
  title: string;
  /** A smaller title, for the form screens, so the form starts higher. */
  compact?: boolean;
  subtitle?: string;
  onBack?: () => void;
  corner?: ReactNode;
  footer?: ReactNode;
}>) {
  const { theme } = useTheme();
  return (
    <Screen fill={footer !== undefined}>
      {(onBack || corner) && (
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: theme.spacing.md,
          }}
        >
          {onBack ? <BackLink onPress={onBack} /> : <View />}
          {corner}
        </View>
      )}
      <View style={{ gap: theme.spacing.sm }}>
        <AppText variant={compact ? 'headline' : 'display'} accessibilityRole="header">
          {title}
        </AppText>
        {!!subtitle && <AppText tone="muted">{subtitle}</AppText>}
      </View>
      {children}
      {footer !== undefined && (
        <>
          <View style={{ flexGrow: 1 }} />
          {footer}
        </>
      )}
    </Screen>
  );
}

/** A route to another screen drawn as words, not a button: "Forgot password?", "I already have an account". */
export function TextLink({
  label,
  onPress,
  align = 'center',
}: {
  label: string;
  onPress: () => void;
  align?: 'center' | 'end';
}) {
  const { theme } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="link"
      accessibilityLabel={label}
      hitSlop={theme.spacing.xs}
      style={({ pressed }) => ({
        minHeight: theme.dimensions.touchTarget,
        minWidth: theme.dimensions.touchTarget,
        justifyContent: 'center',
        alignSelf: align === 'end' ? 'flex-end' : 'center',
        paddingHorizontal: theme.spacing.sm,
        borderRadius: theme.radius.full,
        backgroundColor: pressed ? theme.colors.surfaceHigh : undefined,
      })}
    >
      <AppText variant="label" tone="accent" style={{ textAlign: 'center' }}>
        {label}
      </AppText>
    </Pressable>
  );
}

/** A thin line with "or" in the middle, between the one-tap sign-ins and the form. */
export function OrDivider() {
  const { theme } = useTheme();
  const rule = {
    flex: 1,
    height: theme.dimensions.border,
    backgroundColor: theme.colors.outline,
  };
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md }}>
      <View style={rule} />
      <AppText tone="muted" variant="caption">
        {t('authOr')}
      </AppText>
      <View style={rule} />
    </View>
  );
}

/** The English · Hindi switch, so a signed-out Hindi reader is never stuck in English. */
export function LanguageChip() {
  const { theme } = useTheme();
  const next = getCurrentLocale() === 'en' ? 'hi' : 'en';
  return (
    <Pressable
      onPress={() => setCurrentLocale(next)}
      accessibilityRole="button"
      accessibilityLabel={`${t('authLanguageToggle')}: ${LANGUAGE_NAMES[next]}`}
      style={{
        minHeight: theme.dimensions.touchTarget,
        justifyContent: 'center',
        paddingHorizontal: theme.spacing.lg,
        borderRadius: theme.radius.full,
        borderWidth: theme.dimensions.border,
        borderColor: theme.colors.outline,
      }}
    >
      <AppText variant="label">{t('authLanguageChip')}</AppText>
    </Pressable>
  );
}

/** An error line that a screen reader announces when it appears. */
export function ErrorLine({ message }: { message: string }) {
  return message ? (
    <AppText tone="error" accessibilityRole="alert" accessibilityLiveRegion="polite">
      {message}
    </AppText>
  ) : null;
}

/**
 * A password field with an eye button inside its right end that shows or hides what was typed. Paste is allowed (PRD 5.1);
 * the platform's password manager fills it.
 */
export function PasswordField({
  label,
  value,
  onChangeText,
  newPassword = false,
  error,
}: {
  label: string;
  value: string;
  onChangeText: (text: string) => void;
  newPassword?: boolean;
  error?: string;
}) {
  const { theme } = useTheme();
  const [shown, setShown] = useState(false);
  return (
    <Field
      label={label}
      value={value}
      onChangeText={onChangeText}
      secureTextEntry={!shown}
      autoCapitalize="none"
      autoCorrect={false}
      autoComplete={newPassword ? 'new-password' : 'current-password'}
      textContentType={newPassword ? 'newPassword' : 'password'}
      {...(error ? { error } : {})}
      trailing={
        <Pressable
          onPress={() => setShown((current) => !current)}
          accessibilityRole="button"
          accessibilityLabel={t(shown ? 'authHidePassword' : 'authShowPassword')}
          style={({ pressed }) => ({
            width: theme.dimensions.touchTarget,
            height: theme.dimensions.touchTarget,
            alignItems: 'center',
            justifyContent: 'center',
            borderRadius: theme.radius.full,
            backgroundColor: pressed ? theme.colors.surfaceHighest : undefined,
          })}
        >
          <Icon name={shown ? 'visibility_off' : 'visibility'} role="onSurfaceVariant" />
        </Pressable>
      }
    />
  );
}

/** Four segments that fill with password strength; the words below say it too, so colour is never the only signal. */
export function StrengthMeter({ password }: { password: string }) {
  const { theme } = useTheme();
  const level = passwordMeter(password);
  return (
    <View
      accessible
      accessibilityLabel={tf('authMeterLabel', { level })}
      style={{ flexDirection: 'row', gap: theme.spacing.xs }}
    >
      {[1, 2, 3, 4].map((segment) => (
        <View
          key={segment}
          style={{
            flex: 1,
            height: theme.spacing.sm,
            borderRadius: theme.radius.full,
            backgroundColor: segment <= level ? theme.colors.primary : theme.colors.outline,
          }}
        />
      ))}
    </View>
  );
}

/** The note card the Figma frames use for a hint that is not an error. */
export function NoteCard({ title, body }: { title?: string; body: string }) {
  return (
    <Card tone="high" radius="list">
      {!!title && <AppText variant="label">{title}</AppText>}
      <AppText tone="muted">{body}</AppText>
    </Card>
  );
}

export type StepProgress = { step: number; total: number };

/** The six-segment progress bar and caption of the personal setup (A-07). */
export function ProgressBar({ step, total }: StepProgress) {
  const { theme } = useTheme();
  const key: CopyKey = 'authStepOf';
  return (
    <View style={{ gap: theme.spacing.sm }}>
      <View
        accessible
        accessibilityLabel={tf(key, { step, total })}
        style={{ flexDirection: 'row', gap: theme.spacing.xs }}
      >
        {Array.from({ length: total }, (_, index) => (
          <View
            key={index}
            style={{
              flex: 1,
              height: theme.spacing.sm,
              borderRadius: theme.radius.full,
              backgroundColor: index < step ? theme.colors.primary : theme.colors.outline,
            }}
          />
        ))}
      </View>
      <AppText tone="muted" variant="caption">
        {tf(key, { step, total })}
      </AppText>
    </View>
  );
}

/** A choice drawn as a card: a title and a line under it. A check shows the chosen card, so colour is never the only signal. */
export function OptionCard({
  title,
  body,
  selected,
  onPress,
  multiple = false,
}: {
  title: string;
  body?: string;
  selected: boolean;
  onPress: () => void;
  multiple?: boolean;
}) {
  const { theme } = useTheme();
  const ink = selected ? 'onPrimaryContainer' : 'onSurface';
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole={multiple ? 'checkbox' : 'radio'}
      accessibilityLabel={body ? `${title}. ${body}` : title}
      accessibilityState={{ checked: selected }}
      style={{
        minHeight: theme.dimensions.touchTarget,
        padding: theme.spacing.lg,
        borderRadius: theme.radius.lg,
        borderWidth: theme.dimensions.border,
        borderColor: selected ? theme.colors.primary : theme.colors.outline,
        backgroundColor: selected ? theme.colors.primaryContainer : theme.colors.surfaceHigh,
        flexDirection: 'row',
        alignItems: 'center',
        gap: theme.spacing.md,
      }}
    >
      <View style={{ flex: 1, gap: theme.spacing.xs }}>
        <AppText variant="label" style={{ color: theme.colors[ink] }}>
          {title}
        </AppText>
        {!!body && (
          <AppText
            variant="caption"
            style={{ color: theme.colors[selected ? 'onPrimaryContainer' : 'onSurfaceVariant'] }}
          >
            {body}
          </AppText>
        )}
      </View>
      {selected && <Icon name="check_circle" role={ink} />}
    </Pressable>
  );
}
