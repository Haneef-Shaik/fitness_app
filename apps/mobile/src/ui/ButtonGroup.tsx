import { Pressable, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { usePressScale } from '@/motion';
import { useTheme } from '@/theme';
import { AppText } from './AppText';
import { Icon } from './Icon';
import type { IconName } from './icon-glyphs';

export interface ButtonGroupItem {
  key: string;
  /** The words on the segment, from `t()`. */
  label: string;
  onPress: () => void;
  icon?: IconName;
  disabled?: boolean;
  /** For `selection="single"`: whether this is the chosen segment. */
  selected?: boolean;
}

export interface ButtonGroupProps {
  /** Names the group for a screen reader (for example "Rest timer"), from `t()`. */
  label: string;
  items: readonly ButtonGroupItem[];
  /** `actions` (default): each segment does something. `single`: the segments are one choice. */
  selection?: 'actions' | 'single';
}

/**
 * The connected button group (the rest timer's ±15 s and Skip, the unit switch): round at the outer
 * ends and square-ish where segments meet. Every segment is a logger secondary target, 56 dp tall
 * (PRD §23.1). A chosen segment shows a check, not only a fill. At large text each segment's label wraps inside it, never clips.
 */
export function ButtonGroup({ label, items, selection = 'actions' }: ButtonGroupProps) {
  const { theme } = useTheme();
  const single = selection === 'single';
  return (
    <View
      accessibilityRole={single ? 'radiogroup' : 'toolbar'}
      accessibilityLabel={label}
      style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.xs }}
    >
      {items.map((item, index) => (
        <Segment
          key={item.key}
          item={item}
          single={single}
          position={position(index, items.length)}
        />
      ))}
    </View>
  );
}

type Position = 'only' | 'first' | 'middle' | 'last';
function position(index: number, count: number): Position {
  if (count === 1) return 'only';
  if (index === 0) return 'first';
  return index === count - 1 ? 'last' : 'middle';
}

function Segment({
  item,
  single,
  position: at,
}: {
  item: ButtonGroupItem;
  single: boolean;
  position: Position;
}) {
  const { theme } = useTheme();
  const { colors, radius, spacing, dimensions } = theme;
  const press = usePressScale();
  // Basis "auto" below: each segment starts from its words, so a long one wraps the row, not the word.
  const selected = single && item.selected === true;
  const unavailable = item.disabled === true;
  const fill = unavailable
    ? colors.surfaceHigh
    : selected
      ? colors.primaryContainer
      : colors.secondaryContainer;
  const ink = unavailable
    ? 'onSurfaceVariant'
    : selected
      ? 'onPrimaryContainer'
      : 'onSecondaryContainer';
  const outer = radius.full;
  const inner = radius.sm;
  const leftOuter = at === 'only' || at === 'first';
  const rightOuter = at === 'only' || at === 'last';
  const icon = selected ? 'check' : item.icon;
  return (
    <Animated.View style={[{ flexGrow: 1, flexBasis: 'auto' }, press.style]}>
      <Pressable
        accessibilityRole={single ? 'radio' : 'button'}
        accessibilityLabel={item.label}
        accessibilityState={
          single ? { checked: selected, disabled: unavailable } : { disabled: unavailable }
        }
        disabled={unavailable}
        onPress={item.onPress}
        onPressIn={press.onPressIn}
        onPressOut={press.onPressOut}
        style={{
          minHeight: dimensions.loggerSecondaryHeight,
          minWidth: dimensions.touchTarget,
          backgroundColor: fill,
          justifyContent: 'center',
          paddingHorizontal: spacing.lg,
          paddingVertical: spacing.md,
          borderTopLeftRadius: leftOuter ? outer : inner,
          borderBottomLeftRadius: leftOuter ? outer : inner,
          borderTopRightRadius: rightOuter ? outer : inner,
          borderBottomRightRadius: rightOuter ? outer : inner,
        }}
      >
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: spacing.sm,
          }}
        >
          {icon && <Icon name={icon} role={ink} size={dimensions.icon} />}
          <AppText
            variant="label"
            style={{ color: colors[ink], flexShrink: 1, textAlign: 'center' }}
          >
            {item.label}
          </AppText>
        </View>
      </Pressable>
    </Animated.View>
  );
}
