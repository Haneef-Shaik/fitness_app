import type { ReactNode } from 'react';
import { Pressable } from 'react-native';
import { useTheme } from '@/theme';
import { AppText, Card, Icon } from '@/ui';

/**
 * A quiet card of Today in one row: one plus to add to it, what it is and how it stands. The words open the screen it belongs
 * to; the plus goes straight to adding, and leads so that the floating button never lies on top of it.
 */
export function GlanceRow({
  title,
  line,
  onOpen,
  addLabel,
  onAdd,
  children,
}: {
  title: string;
  line?: string | undefined;
  onOpen: () => void;
  addLabel: string;
  onAdd: () => void;
  /** A figure between the title and the line. */
  children?: ReactNode;
}) {
  const { theme } = useTheme();
  const { dimensions, spacing, radius, colors } = theme;
  return (
    <Card style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={addLabel}
        onPress={onAdd}
        style={{
          minWidth: dimensions.touchTarget,
          minHeight: dimensions.touchTarget,
          borderRadius: radius.full,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: colors.secondaryContainer,
        }}
      >
        <Icon name="add" role="onSecondaryContainer" />
      </Pressable>
      <Pressable
        accessibilityRole="link"
        onPress={onOpen}
        style={{
          flex: 1,
          gap: spacing.xs,
          minHeight: dimensions.touchTarget,
          justifyContent: 'center',
        }}
      >
        <AppText variant="titleMedium">{title}</AppText>
        {children}
        {!!line && (
          <AppText variant="bodyMedium" tone="muted">
            {line}
          </AppText>
        )}
      </Pressable>
    </Card>
  );
}
