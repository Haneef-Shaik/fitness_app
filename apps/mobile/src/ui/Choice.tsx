import { Pressable, View } from 'react-native';
import { useTheme } from '@/theme';
import { AppText } from './AppText';
import { spaceKey } from './space-key';
import { Icon } from './Icon';

/**
 * One option of a single choice (the selector). Selected shows a check as well as the accent fill, so
 * the state never rests on colour alone.
 */
export function Choice({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  const { theme } = useTheme();
  const ink = selected ? 'onPrimaryContainer' : 'onSurface';
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityState={{ checked: selected }}
      aria-checked={selected}
      {...spaceKey(onPress)}
      onPress={onPress}
      style={{
        minHeight: theme.dimensions.touchTarget,
        minWidth: theme.dimensions.touchTarget,
        justifyContent: 'center',
        paddingHorizontal: theme.spacing.lg,
        paddingVertical: theme.spacing.md,
        borderRadius: theme.radius.full,
        backgroundColor: selected ? theme.colors.primaryContainer : theme.colors.surfaceHigh,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm }}>
        {selected && <Icon name="check" role={ink} size={theme.dimensions.iconSmall} />}
        <AppText variant="label" style={{ color: theme.colors[ink], flexShrink: 1 }}>
          {label}
        </AppText>
      </View>
    </Pressable>
  );
}
