import { View } from 'react-native';
import { t } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppText } from '@/ui';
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

/** A person at the top of a call card: their initials on a shape, their name and one line about why they are listed. */
export function PersonHeader({
  member,
  line,
}: {
  readonly member: CallMember | undefined;
  readonly line: string;
}) {
  const { theme } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md }}>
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
        <AppText variant="titleMedium">{member?.name ?? t('gymCallsUnknownMember')}</AppText>
        <AppText variant="bodyMedium" tone="muted">
          {line}
        </AppText>
      </View>
    </View>
  );
}
