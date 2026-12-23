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
      <VStack alignment="leading" modifiers={[...ground, widgetURL(props.links.today)]}>
        <Text modifiers={[font({ size: props.sizes.title, weight: 'bold' }), ...ink]}>
          {view.title}
        </Text>
        <Text modifiers={[font({ size: props.sizes.body }), lineLimit(2), ...ink]}>
          {view.hint}
        </Text>
        {view.kind === 'stale' ? (
          <Text modifiers={[font({ size: props.sizes.label }), lineLimit(2), ...ink]}>
            {view.updated}
          </Text>
        ) : null}
      </VStack>
    );
  const workout = view.workout;
  const protein = view.protein;
  // iOS also shows home-screen sizes on a locked phone (Today View, StandBy), so every size is marked.
  const secret = privacySensitive(props.redact);
  const training = workout ? (
    <VStack alignment="leading">
      <Text modifiers={[font({ size: props.sizes.label, weight: 'bold' }), secret, ...ink]}>
        {workout.label}
      </Text>
      <Text
        modifiers={[
          font({ size: locked ? props.sizes.lockWorkout : props.sizes.workout, weight: 'bold' }),
          lineLimit(1),
          secret,
          ...ink,
        ]}
      >
        {workout.title}
      </Text>
      {workout.detail && !locked ? (
        <Text modifiers={[font({ size: props.sizes.body }), lineLimit(1), secret, ...ink]}>
          {workout.detail}
        </Text>
      ) : null}
    </VStack>
  ) : null;
  const fuel = protein ? (
    <VStack alignment="leading">
      <Text
        modifiers={[
          font({
            size: locked ? props.sizes.lockAmount : props.sizes.amount,
            weight: 'bold',
            design: 'rounded',
          }),
          secret,
          ...ink,
        ]}
      >
        {protein.amount}
      </Text>
      <Text modifiers={[font({ size: props.sizes.label }), lineLimit(1), secret, ...ink]}>
        {protein.target ? protein.label + ' ' + protein.target : protein.label}
      </Text>
      {protein.note && !locked ? (
        <Text modifiers={[font({ size: props.sizes.label }), lineLimit(2), secret, ...ink]}>
          {protein.note}
        </Text>
      ) : null}
    </VStack>
  ) : null;
  const stamp = (
    <Text modifiers={[font({ size: props.sizes.label }), lineLimit(1), ...ink]}>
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
