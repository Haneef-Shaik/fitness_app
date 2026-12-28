import type { PropsWithChildren } from 'react';
import { View } from 'react-native';
import type { Exercise } from '@fitlog/domain';
import { tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppText, Card } from '@/ui';
import { LARGE_TEXT } from '@/ui/large-text';
import { FocusFigure } from '../body-map/FocusFigure';
import { dayTitle } from '../programmes/focus';
import { RoutineList, type RoutineItem } from '../programmes/RoutineList';
import { Ink } from './Ink';

/** Above this text size the words need the whole width, so the figure steps aside. */
const FIGURE_MAX_FONT_SCALE = 1.3;

/** "Today · Lower 2": when it is, and the plan's own name for it when the title says it in plain words. */
export const withName = (when: string, name: string | null) =>
  name === null ? when : tf('loggerPair', { first: when, second: name });

/**
 * One workout as one card: what it trains in plain words, the button, and the exercises under it in the same shape. Today, Train
 * and a day picked from the week all draw it, so a workout looks the same wherever it is met.
 */
export function DayWorkoutCard({
  when,
  name,
  title,
  line,
  exercises = [],
  items = [],
  heading,
  on = 'accent',
  testID,
  children,
}: PropsWithChildren<{
  /** The small line over the title: when this is, or what state it is in. */
  when: string;
  name: string;
  /** Says something other than what is trained, such as "Rest day". */
  title?: string;
  line?: string | undefined;
  exercises?: readonly { readonly exercise: Exercise }[];
  items?: readonly RoutineItem[];
  /** Over the list, when it is not the workout the title names. */
  heading?: string;
  on?: 'accent' | 'tonal';
  testID?: string;
}>) {
  const { theme, fontScale } = useTheme();
  const plain = dayTitle(name, exercises);
  const { spacing, radius, colors } = theme;
  return (
    <View style={{ borderRadius: radius.hero, backgroundColor: colors.surfaceContainer }}>
      <Card
        tone={on}
        radius="hero"
        testID={testID}
        style={{ padding: spacing.xl, gap: spacing.lg }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
          <View style={{ flex: 1, gap: spacing.xs }}>
            <Ink on={on} variant="label">
              {title === undefined ? withName(when, plain.name) : when}
            </Ink>
            <Ink
              on={on}
              variant={fontScale >= LARGE_TEXT ? 'title' : 'headline'}
              accessibilityRole="header"
            >
              {title ?? plain.title}
            </Ink>
            {!!line && <Ink on={on}>{line}</Ink>}
          </View>
          {fontScale <= FIGURE_MAX_FONT_SCALE && (
            <FocusFigure exercises={exercises.map((e) => e.exercise)} on={on} />
          )}
        </View>
        {children}
      </Card>
      {items.length > 0 && (
        <View
          testID="routine"
          style={{ paddingHorizontal: spacing.lg, paddingVertical: spacing.md }}
        >
          {!!heading && (
            <AppText variant="label" tone="muted" accessibilityRole="header">
              {heading}
            </AppText>
          )}
          <RoutineList items={items} />
        </View>
      )}
    </View>
  );
}
