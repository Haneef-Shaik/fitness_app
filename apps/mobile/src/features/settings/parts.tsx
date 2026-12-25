import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PropsWithChildren,
  type ReactNode,
} from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';
import * as Crypto from 'expo-crypto';
import { t, tf } from '@/lib/i18n';
import { CachedContent } from '@/states/CachedContent';
import { ErrorState } from '@/states/ErrorState';
import { supportReference } from '@/states/support-reference';
import { useTheme } from '@/theme';
import { AppText, Icon, StatePanel } from '@/ui';
import type { IconName } from '@/ui/icon-glyphs';
import { failureKind, type FailureKind } from './account-api';

/** A rounded group of rows (K-01, K-02, K-04, K-06): rows sit on one container with a gap between. */
export function SettingsGroup({
  title,
  children,
  testID,
}: PropsWithChildren<{ title?: string; testID?: string }>) {
  const { theme } = useTheme();
  return (
    <View testID={testID} style={{ gap: theme.spacing.xs }}>
      {!!title && (
        <AppText
          variant="titleMedium"
          tone="muted"
          accessibilityRole="header"
          style={{ paddingBottom: theme.spacing.xs }}
        >
          {title}
        </AppText>
      )}
      {children}
    </View>
  );
}

/** A leading icon in a round tonal well, decorative: the row's words carry the meaning. */
export function RowIcon({ name }: { name: IconName }) {
  const { theme } = useTheme();
  return (
    <View
      style={{
        width: theme.dimensions.touchTarget,
        height: theme.dimensions.touchTarget,
        borderRadius: theme.radius.full,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: theme.colors.surfaceHigh,
      }}
    >
      <Icon name={name} role="onSurfaceVariant" size={theme.dimensions.icon} />
    </View>
  );
}

/**
 * A setting that is on or off. The whole row is one switch, named by its words, at least a touch target tall; the
 * state shows as a check and "On"/"Off" text as well as the track colour, so it never rests on colour alone.
 */
export function SwitchRow({
  title,
  supporting,
  icon,
  value,
  onChange,
  disabled = false,
  testID,
}: {
  title: string;
  supporting?: string;
  icon?: IconName;
  value: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  testID?: string;
}) {
  const { theme } = useTheme();
  const { colors, spacing, radius, dimensions } = theme;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="switch"
      accessibilityLabel={[title, supporting].filter(Boolean).join(', ')}
      accessibilityState={{ checked: value, disabled }}
      aria-checked={value}
      disabled={disabled}
      onPress={() => onChange(!value)}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.md,
        minHeight: dimensions.buttonHeight,
        paddingHorizontal: spacing.lg,
        paddingVertical: spacing.md,
        borderRadius: radius.list,
        backgroundColor: colors.surfaceContainer,
      }}
    >
      {icon && <RowIcon name={icon} />}
      <View style={{ flex: 1, gap: spacing.xs }}>
        <AppText variant="titleMedium">{title}</AppText>
        {!!supporting && (
          <AppText variant="bodyMedium" tone="muted">
            {supporting}
          </AppText>
        )}
      </View>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.xs,
          minWidth: dimensions.touchTarget,
          paddingHorizontal: spacing.sm,
          paddingVertical: spacing.xs,
          borderRadius: radius.full,
          borderWidth: dimensions.border,
          borderColor: value ? colors.primaryContainer : colors.outline,
          backgroundColor: value ? colors.primaryContainer : colors.surfaceHigh,
        }}
      >
        {value && <Icon name="check" role="onPrimaryContainer" size={dimensions.icon} />}
        <AppText
          variant="label"
          style={{ color: value ? colors.onPrimaryContainer : colors.onSurfaceVariant }}
        >
          {value ? t('setOn') : t('setOff')}
        </AppText>
      </View>
    </Pressable>
  );
}

/** What a save or an action did. A failure carries an opaque id for its support reference (PRD 19.3). */
export interface ActionStatus {
  readonly text: string;
  readonly tone: 'default' | 'error';
  readonly reference?: string;
}

export const NO_STATUS: ActionStatus = { text: '', tone: 'default' };

/**
 * A failed action: fixed words plus a fresh support reference, never the error itself. A check made before anything
 * is sent (an empty field, a short password) is not a failure and has no reference.
 */
export const failedStatus = (text: string): ActionStatus => ({
  text,
  tone: 'error',
  reference: Crypto.randomUUID(),
});

/** Words that report what a save or an action did, with the support reference of a failure; read out when they change. */
export function StatusLine({
  text,
  tone = 'default',
  reference,
}: {
  text: string;
  tone?: 'default' | 'error';
  reference?: string | undefined;
}) {
  if (!text) return null;
  return (
    <View accessibilityLiveRegion="polite">
      <AppText tone={tone === 'error' ? 'error' : 'accent'}>{text}</AppText>
      {!!reference && (
        <AppText variant="caption" tone="muted" selectable>
          {tf('supportReference', { reference: supportReference(reference) })}
        </AppText>
      )}
    </View>
  );
}

/** The note at the end of a page that saves each change at once. */
export function SavedAsYouGo() {
  return <AppText tone="muted">{t('setLoggingAtOnce')}</AppText>;
}

/** What the last save did, for the foot of a `Screen`: in view beside the choice that changed. Null while there is nothing to say. */
export const savedFoot = ({ text, tone, reference }: ActionStatus) =>
  text ? <StatusLine text={text} tone={tone} reference={reference} /> : null;

/** The copy for a failed save: offline keeps the input and says so; a refusal says to check the values. */
export function saveFailureText(kind: FailureKind): string {
  if (kind === 'offline') return t('setSaveOffline');
  if (kind === 'invalid') return t('setSaveInvalid');
  return t('setSaveFailed');
}

export interface Remote<T> {
  readonly data: T | null;
  readonly loading: boolean;
  readonly failure: { kind: FailureKind; reference: string; error: unknown } | null;
  readonly lastUpdated: number | null;
  readonly reload: () => void;
  /** Replaces the data with what a successful action returned. */
  readonly replace: (next: T) => void;
}

/**
 * Loads server data for a screen with the PRD 19.3 states: loading first, then data; a failed refresh keeps the data
 * it had (shown as stale with "Last updated") instead of replacing it with an error or a spinner.
 */
export function useRemote<T>(load: () => Promise<T>): Remote<T> {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [failure, setFailure] = useState<Remote<T>['failure']>(null);
  const [lastUpdated, setLastUpdated] = useState<number | null>(null);
  const [attempt, setAttempt] = useState(0);
  const loader = useRef(load);
  // Bumped by `replace`, so a load that was already on its way cannot overwrite what an action just returned.
  const generation = useRef(0);
  useEffect(() => {
    loader.current = load;
  });
  useEffect(() => {
    let active = true;
    const started = generation.current;
    loader.current().then(
      (next) => {
        if (!active) return;
        setLoading(false);
        if (started !== generation.current) return;
        setData(next);
        setFailure(null);
        setLastUpdated(Date.now());
      },
      (error: unknown) => {
        if (!active) return;
        setLoading(false);
        if (started !== generation.current) return;
        setFailure({ kind: failureKind(error), reference: Crypto.randomUUID(), error });
      },
    );
    return () => {
      active = false;
    };
  }, [attempt]);
  const reload = useCallback(() => {
    setLoading(true);
    setAttempt((n) => n + 1);
  }, []);
  const replace = useCallback((next: T) => {
    generation.current += 1;
    setData(next);
    setFailure(null);
    setLastUpdated(Date.now());
  }, []);
  return { data, loading, failure, lastUpdated, reload, replace };
}

/**
 * Renders a remote's state: a spinner before the first answer, the error with a support reference when nothing was
 * ever loaded, or the content, marked stale when a later refresh failed.
 */
export function RemoteView<T>({
  remote,
  timeZone,
  loadingLabel,
  children,
}: {
  remote: Remote<T>;
  timeZone: string;
  loadingLabel: string;
  children: (data: T) => ReactNode;
}) {
  const { theme } = useTheme();
  if (remote.data === null) {
    // The server refused this account (42501): not a fault to retry blindly, so it says so, with a reference.
    if (remote.failure?.kind === 'denied')
      return (
        <StatePanel
          kind="unauthorized"
          testID="settings-unauthorized"
          announce
          title={t('setDeniedTitle')}
          body={t('setDeniedBody')}
          action={{ label: t('tryAgain'), onPress: remote.reload }}
          supportReference={tf('supportReference', {
            reference: supportReference(remote.failure.reference),
          })}
        />
      );
    if (remote.failure)
      return (
        <ErrorState
          referenceId={remote.failure.reference}
          error={
            remote.failure.kind === 'offline' ? new Error('Network request failed') : undefined
          }
          onRetry={remote.reload}
          testID="settings-error"
        />
      );
    return (
      <ActivityIndicator
        testID="settings-loading"
        color={theme.colors.primary}
        accessibilityLabel={loadingLabel}
      />
    );
  }
  return (
    <CachedContent
      staleReason={
        remote.failure ? (remote.failure.kind === 'offline' ? 'offline' : 'error') : null
      }
      lastUpdated={remote.lastUpdated}
      timeZone={timeZone}
      refreshing={remote.loading}
      onRetry={remote.reload}
    >
      {children(remote.data)}
    </CachedContent>
  );
}

/** One option of a multiple choice (the reminder days): a checkbox with a check mark as well as the fill. */
export function CheckChip({
  label,
  checked,
  onPress,
}: {
  label: string;
  checked: boolean;
  onPress: () => void;
}) {
  const { theme } = useTheme();
  const { colors, spacing, radius, dimensions } = theme;
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={label}
      accessibilityState={{ checked }}
      onPress={onPress}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.xs,
        minHeight: dimensions.touchTarget,
        minWidth: dimensions.touchTarget,
        paddingHorizontal: spacing.md,
        borderRadius: radius.full,
        borderWidth: dimensions.border,
        borderColor: checked ? colors.primaryContainer : colors.outline,
        backgroundColor: checked ? colors.primaryContainer : colors.surfaceContainer,
      }}
    >
      {checked && <Icon name="check" role="onPrimaryContainer" size={dimensions.icon} />}
      <AppText
        variant="label"
        style={{ color: checked ? colors.onPrimaryContainer : colors.onSurface }}
      >
        {label}
      </AppText>
    </Pressable>
  );
}

/** A text action (K-02's per-device "Sign out"): a touch-target button whose spoken name can say more than its words. */
export function TextAction({
  label,
  accessibilityLabel,
  onPress,
  busy = false,
}: {
  label: string;
  accessibilityLabel: string;
  onPress: () => void;
  busy?: boolean;
}) {
  const { theme } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ busy, disabled: busy }}
      disabled={busy}
      onPress={onPress}
      style={{
        alignSelf: 'flex-end',
        justifyContent: 'center',
        minHeight: theme.dimensions.touchTarget,
        minWidth: theme.dimensions.touchTarget,
        paddingHorizontal: theme.spacing.md,
      }}
    >
      <AppText variant="titleMedium" tone="accent">
        {label}
      </AppText>
    </Pressable>
  );
}
