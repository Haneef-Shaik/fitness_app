import { HStack, Image, Link, Spacer, Text, VStack } from '@expo/ui/swift-ui';
import {
  containerBackground,
  font,
  foregroundStyle,
  lineLimit,
  privacySensitive,
  widgetURL,
} from '@expo/ui/swift-ui/modifiers';
import type { WidgetEnvironment } from 'expo-widgets';
import type { IosWidgetProps } from './timeline';

/**
 * The iOS widget (WidgetKit, through expo-widgets). The 'widget' directive sends this function as text to the widget
 * extension, so it may use only its arguments and the SwiftUI components: no imports of app code, no hooks.
 * The device proof is OW-17.
 */
export function fitLogWidgetLayout(props: IosWidgetProps, environment: WidgetEnvironment) {
  'widget';
  const locked = environment.widgetFamily === 'accessoryRectangular';
  const view = locked ? props.lock : props.home;
  // Nothing published yet: a mark, until the app first runs.
  if (!view) return <Image systemName="figure.strengthtraining.traditional" />;
  const palette = environment.colorScheme === 'dark' ? props.colors.dark : props.colors.light;
  // The lock screen is drawn by the system in its own tint; the home screen takes the theme's colours.
  const ink = locked ? [] : [foregroundStyle(palette.ink)];
  const ground = locked ? [] : [containerBackground(palette.card, 'widget')];
  if (view.kind !== 'figures')
    return (
      <VStack
        alignment="leading"
        modifiers={[...ground, widgetURL(props.links.today)]}
      >
        <Text modifiers={[font({ size: 17, weight: 'bold' }), ...ink]}>{view.title}</Text>
        <Text modifiers={[font({ size: 12 }), lineLimit(2), ...ink]}>{view.hint}</Text>
        {view.kind === 'stale' ? (
          <Text modifiers={[font({ size: 11 }), lineLimit(2), ...ink]}>{view.updated}</Text>
        ) : null}
      </VStack>
    );
  const workout = view.workout;
  const protein = view.protein;
  const training = workout ? (
    <VStack alignment="leading">
      <Text modifiers={[font({ size: 11, weight: 'bold' }), ...ink]}>{workout.label}</Text>
      <Text
        modifiers={[
          font({ size: locked ? 15 : 19, weight: 'bold' }),
          lineLimit(1),
          privacySensitive(locked),
          ...ink,
        ]}
      >
        {workout.title}
      </Text>
      {workout.detail && !locked ? (
        <Text modifiers={[font({ size: 12 }), lineLimit(1), ...ink]}>{workout.detail}</Text>
      ) : null}
    </VStack>
  ) : null;
  const fuel = protein ? (
    <VStack alignment="leading">
      <Text
        modifiers={[
          font({ size: locked ? 15 : 24, weight: 'bold', design: 'rounded' }),
          privacySensitive(locked),
          ...ink,
        ]}
      >
        {protein.amount}
      </Text>
      <Text modifiers={[font({ size: 11 }), lineLimit(1), ...ink]}>
        {protein.target ? protein.label + ' ' + protein.target : protein.label}
      </Text>
      {protein.note && !locked ? (
        <Text modifiers={[font({ size: 10 }), lineLimit(2), ...ink]}>{protein.note}</Text>
      ) : null}
    </VStack>
  ) : null;
  const stamp = (
    <Text modifiers={[font({ size: 10 }), lineLimit(1), ...ink]}>
      {view.date + ' · ' + view.asOf}
    </Text>
  );
  if (environment.widgetFamily === 'systemMedium')
    return (
      <VStack alignment="leading" modifiers={[...ground, widgetURL(props.links.today)]}>
        <HStack>
          <Link destination={props.links.train}>{training ?? <Spacer />}</Link>
          <Spacer />
          <Link destination={props.links.food}>{fuel ?? <Spacer />}</Link>
        </HStack>
        <Spacer />
        {stamp}
      </VStack>
    );
  return (
    <VStack alignment="leading" modifiers={[...ground, widgetURL(props.links.today)]}>
      {training}
      <Spacer />
      {fuel}
      {stamp}
    </VStack>
  );
}
