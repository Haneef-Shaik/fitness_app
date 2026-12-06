import { useState, type PropsWithChildren } from 'react';
import { Pressable, View } from 'react-native';
import { t, tf, type CopyKey } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Card, Field, Icon, Screen } from '@/ui';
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

/** The common frame of the signed-out screens: optional back, a title, a line under it, then the body. */
export function AuthFrame({
  title,
  subtitle,
  onBack,
  children,
}: PropsWithChildren<{ title: string; subtitle?: string; onBack?: () => void }>) {
  const { theme } = useTheme();
  return (
    <Screen>
      {onBack && <BackLink onPress={onBack} />}
      <View style={{ gap: theme.spacing.sm }}>
        <AppText variant="display" accessibilityRole="header">
          {title}
        </AppText>
        {!!subtitle && <AppText tone="muted">{subtitle}</AppText>}
      </View>
      {children}
    </Screen>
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

/** A password field with a show/hide button. Paste is allowed (PRD 5.1); the platform's password manager fills it. */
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
  const [shown, setShown] = useState(false);
  return (
    <View>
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
      />
      <AppButton
        label={t(shown ? 'authHidePassword' : 'authShowPassword')}
        variant="outline"
        onPress={() => setShown((current) => !current)}
      />
    </View>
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
