import { Pressable, View } from 'react-native';
import { t } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppText, Icon } from '@/ui';
import type { CallMember } from './calls-api';

/** The first letters of up to two words of a name. */
function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => Array.from(word)[0]?.toUpperCase() ?? '')
    .join('');
}

/** A person at the top of a call card: their initials, their name and one line about why they are listed. It opens their page. */
export function PersonHeader({
  member,
  line,
  onOpen,
}: {
  readonly member: CallMember | undefined;
  readonly line: string;
  readonly onOpen: () => void;
}) {
  const { theme } = useTheme();
  const name = member?.name ?? t('gymCallsUnknownMember');
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${name}, ${line}`}
      onPress={onOpen}
      style={({ pressed }) => ({
        minHeight: theme.dimensions.touchTarget,
        flexDirection: 'row',
        alignItems: 'center',
        gap: theme.spacing.md,
        opacity: pressed ? 0.8 : 1,
      })}
    >
      <View
        accessible={false}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={{
          minWidth: theme.dimensions.badge,
          minHeight: theme.dimensions.badge,
          padding: theme.spacing.xs,
          borderRadius: theme.radius.full,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: theme.colors.secondaryContainer,
        }}
      >
        <AppText variant="label" style={{ color: theme.colors.onSecondaryContainer }}>
          {member ? initials(member.name) : '?'}
        </AppText>
      </View>
      <View style={{ flex: 1, gap: theme.spacing.xs }}>
        <AppText variant="titleMedium">{name}</AppText>
        <AppText variant="bodyMedium" tone="muted">
          {line}
        </AppText>
      </View>
      <Icon name="chevron_right" role="onSurfaceVariant" />
    </Pressable>
  );
}
