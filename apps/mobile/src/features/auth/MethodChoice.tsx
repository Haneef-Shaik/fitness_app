import { Pressable, View } from 'react-native';
import { t } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppText, Icon } from '@/ui';
import type { IconName } from '@/ui/icon-glyphs';

export type Credential = 'password' | 'code';
/** How the member proves the email address is theirs. Sign-in is by email only (owner, 21 Dec 2026: no phone sign-in). */
export interface Method {
  readonly credential: Credential;
}
export const DEFAULT_METHOD: Method = { credential: 'password' };

/**
 * The one question of email sign-in: a password, or a one-time code sent to the address. It is a quiet segmented control, so
 * the screen's one lime action stays the loud thing. The question names the group for a screen reader; the chosen segment shows
 * a check and a raised fill, not only a colour.
 */
export function MethodChoice({
  method,
  onMethod,
}: {
  method: Method;
  onMethod: (next: Method) => void;
}) {
  return (
    <View>
      <Segmented
        label={t('authMethodCredentialTitle')}
        items={[
          {
            key: 'password',
            label: t('authMethodPassword'),
            icon: 'password',
            selected: method.credential === 'password',
            onPress: () => onMethod({ credential: 'password' }),
          },
          {
            key: 'code',
            label: t('authMethodCode'),
            icon: 'pin',
            selected: method.credential === 'code',
            onPress: () => onMethod({ credential: 'code' }),
          },
        ]}
      />
    </View>
  );
}

interface Segment {
  key: string;
  label: string;
  icon: IconName;
  selected: boolean;
  onPress: () => void;
}

function Segmented({ label, items }: { label: string; items: readonly Segment[] }) {
  const { theme } = useTheme();
  const { colors, spacing, radius, dimensions } = theme;
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={label}
      style={{
        flexDirection: 'row',
        gap: spacing.xs,
        padding: spacing.xs,
        borderRadius: radius.full,
        backgroundColor: colors.surfaceHigh,
      }}
    >
      {items.map((item) => (
        <Pressable
          key={item.key}
          accessibilityRole="radio"
          accessibilityLabel={item.label}
          accessibilityState={{ checked: item.selected }}
          onPress={item.onPress}
          style={{
            flex: 1,
            minHeight: dimensions.touchTarget,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: spacing.sm,
            paddingHorizontal: spacing.md,
            borderRadius: radius.full,
            borderWidth: dimensions.border,
            borderColor: item.selected ? colors.outline : 'transparent',
            backgroundColor: item.selected ? colors.surface : undefined,
          }}
        >
          <Icon
            name={item.selected ? 'check' : item.icon}
            role={item.selected ? 'onSurface' : 'onSurfaceVariant'}
            size={dimensions.iconSmall}
          />
          <AppText
            variant="label"
            style={{
              color: item.selected ? colors.onSurface : colors.onSurfaceVariant,
              flexShrink: 1,
              textAlign: 'center',
            }}
          >
            {item.label}
          </AppText>
        </Pressable>
      ))}
    </View>
  );
}
