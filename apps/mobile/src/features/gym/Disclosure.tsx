import { useState, type ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { useTheme } from '@/theme';
import { AppText, Card, Icon } from '@/ui';

/**
 * A question whose answer most people do not need: closed until it is asked. A problem it answers opens it (`needed`), and it
 * stays open when that problem clears, so it never shuts on someone reading it.
 */
export function Disclosure(props: {
  readonly title: string;
  readonly needed?: boolean;
  readonly children: ReactNode;
}) {
  const { theme } = useTheme();
  const needed = props.needed ?? false;
  const [open, setOpen] = useState(needed);
  const [wasNeeded, setWasNeeded] = useState(needed);
  if (needed !== wasNeeded) {
    setWasNeeded(needed);
    if (needed) setOpen(true);
  }
  return (
    <Card>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={props.title}
        accessibilityState={{ expanded: open }}
        aria-expanded={open}
        onPress={() => setOpen((was) => !was)}
        style={{
          minHeight: theme.dimensions.touchTarget,
          flexDirection: 'row',
          alignItems: 'center',
          gap: theme.spacing.sm,
        }}
      >
        <View style={{ flex: 1 }}>
          <AppText variant="titleMedium">{props.title}</AppText>
        </View>
        <View style={open && { transform: [{ rotate: '180deg' }] }}>
          <Icon name="expand_more" role="onSurfaceVariant" />
        </View>
      </Pressable>
      {open && props.children}
    </Card>
  );
}
