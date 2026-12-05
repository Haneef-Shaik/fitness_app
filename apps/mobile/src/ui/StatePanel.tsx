import { View } from 'react-native';
import { useTheme } from '@/theme';
import { AppButton } from './AppButton';
import { AppText } from './AppText';
import { Icon } from './Icon';
import type { IconName } from './icon-glyphs';
import { useAnnouncement } from './useAnnouncement';
import { WavyProgress } from './WavyProgress';

export type StateKind = 'loading' | 'empty' | 'filteredEmpty' | 'error' | 'unauthorized';

/** Each state's own icon: a state is never told apart by colour alone. */
export const stateIcons = {
  empty: 'info',
  filteredEmpty: 'search',
  error: 'error',
  unauthorized: 'lock',
} as const satisfies Record<Exclude<StateKind, 'loading'>, IconName>;

export interface StateAction {
  label: string;
  onPress: () => void;
}

export interface StatePanelProps {
  kind: StateKind;
  /** The heading, from `t()`; for loading it also names the progress bar. */
  title: string;
  body?: string;
  /** The way forward ("Try again", "Clear filters"), as a text button. */
  action?: StateAction;
  secondaryAction?: StateAction;
  /** Draws this icon instead of the kind's own (not found, session expired). Not for loading. */
  icon?: IconName;
  /** Interrupts a screen reader; an error does by default, the other kinds do not. */
  announce?: boolean;
  /** An error's support reference as a whole line, from `tf()`, with no stack trace or secret (PRD §19.3). */
  supportReference?: string;
  testID?: string | undefined;
}

/**
 * The building block of PRD §19.3's shared states: initial loading, empty, filtered-empty, recoverable
 * error and unauthorized. Each says what happened in words and with its own icon, then offers the
 * action the member can take. An error is announced; a support reference can be selected and quoted.
 * Screens keep their valid cached content during a refresh failure and show a `Banner` instead.
 */
export function StatePanel({
  kind,
  title,
  body,
  action,
  secondaryAction,
  supportReference,
  icon,
  announce,
  testID,
}: StatePanelProps) {
  const { theme } = useTheme();
  const { spacing, dimensions } = theme;
  const urgent = announce ?? kind === 'error';
  useAnnouncement(urgent ? [title, body].filter(Boolean).join('. ') : null);
  return (
    <View
      testID={testID}
      style={{
        alignItems: 'center',
        gap: spacing.md,
        paddingVertical: spacing.xl,
        paddingHorizontal: spacing.lg,
      }}
    >
      {kind === 'loading' ? (
        <WavyProgress variant="linear" value={null} label={title} />
      ) : (
        <Icon
          name={icon ?? stateIcons[kind]}
          role={kind === 'error' ? 'error' : 'onSurfaceVariant'}
          size={dimensions.iconLarge}
        />
      )}
      <AppText variant="titleLarge" accessibilityRole="header" style={{ textAlign: 'center' }}>
        {title}
      </AppText>
      {!!body && (
        <AppText
          tone="muted"
          accessibilityRole={urgent ? 'alert' : undefined}
          style={{ textAlign: 'center' }}
        >
          {body}
        </AppText>
      )}
      {(action || secondaryAction) && (
        <View style={{ alignSelf: 'stretch', gap: spacing.sm }}>
          {action && <AppButton label={action.label} onPress={action.onPress} />}
          {secondaryAction && (
            <AppButton
              label={secondaryAction.label}
              variant="outline"
              onPress={secondaryAction.onPress}
            />
          )}
        </View>
      )}
      {!!supportReference && (
        <AppText variant="caption" tone="muted" selectable style={{ textAlign: 'center' }}>
          {supportReference}
        </AppText>
      )}
    </View>
  );
}
