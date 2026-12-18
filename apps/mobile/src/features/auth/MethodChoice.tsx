import { View } from 'react-native';
import { t } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppText, Choice } from '@/ui';

export type Identity = 'email' | 'phone';
export type Credential = 'password' | 'code';
export interface Method {
  readonly identity: Identity;
  readonly credential: Credential;
}
export const DEFAULT_METHOD: Method = { identity: 'email', credential: 'password' };

/** The two questions of sign-in (D24): email or phone, then a password or a one-time code. Each answer is a radio with a check. */
export function MethodChoice({
  method,
  onMethod,
}: {
  method: Method;
  onMethod: (next: Method) => void;
}) {
  const { theme } = useTheme();
  const row = { flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm } as const;
  return (
    <View style={{ gap: theme.spacing.md }} accessibilityRole="radiogroup">
      <AppText variant="label">{t('authMethodIdentityTitle')}</AppText>
      <View style={row}>
        <Choice
          label={t('authMethodEmail')}
          selected={method.identity === 'email'}
          onPress={() => onMethod({ ...method, identity: 'email' })}
        />
        <Choice
          label={t('authMethodPhone')}
          selected={method.identity === 'phone'}
          onPress={() => onMethod({ ...method, identity: 'phone' })}
        />
      </View>
      <AppText variant="label">{t('authMethodCredentialTitle')}</AppText>
      <View style={row}>
        <Choice
          label={t('authMethodPassword')}
          selected={method.credential === 'password'}
          onPress={() => onMethod({ ...method, credential: 'password' })}
        />
        <Choice
          label={t('authMethodCode')}
          selected={method.credential === 'code'}
          onPress={() => onMethod({ ...method, credential: 'code' })}
        />
      </View>
    </View>
  );
}
