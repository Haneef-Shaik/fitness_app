import { View } from 'react-native';
import { t } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Card, StatePanel } from '@/ui';

export interface ConflictVersion {
  title: string;
  detail?: string;
}

export interface ConflictStateProps {
  /** What the server holds now. */
  server: ConflictVersion;
  /** What this device holds, not yet accepted. */
  local: ConflictVersion;
  onKeepServer: () => void;
  /** Opens the member's version for a reviewed correction. */
  onReview: () => void;
  testID?: string;
}

function VersionCard({
  label,
  version,
  tone,
}: {
  label: string;
  version: ConflictVersion;
  tone: 'surface' | 'tonal';
}) {
  return (
    <Card tone={tone} radius="list">
      <AppText variant="labelLarge" tone="muted">
        {label}
      </AppText>
      <AppText variant="titleMedium">{version.title}</AppText>
      {!!version.detail && (
        <AppText variant="caption" tone="muted">
          {version.detail}
        </AppText>
      )}
    </Card>
  );
}

/**
 * L-07 (PRD §20.3): the same record changed in two places. Both versions are shown and the member
 * chooses; nothing is resolved by itself, and neither choice is the default. The member's version
 * stays on the device until they choose. "Keep server version" drops the local edit, so the caller
 * confirms it (a `Dialog`) before acting. This covers a same-record edit conflict; the two-offline-
 * sessions "Conflict draft" flow of PRD §20.3 is not drawn here.
 */
export function ConflictState({
  server,
  local,
  onKeepServer,
  onReview,
  testID,
}: ConflictStateProps) {
  const { theme } = useTheme();
  return (
    <View testID={testID} style={{ gap: theme.spacing.md }}>
      <StatePanel
        kind="empty"
        icon="warning"
        announce
        title={t('conflictTitle')}
        body={t('conflictBody')}
      />
      <VersionCard label={t('conflictOnServer')} version={server} tone="surface" />
      <VersionCard label={t('conflictOnDevice')} version={local} tone="tonal" />
      <View style={{ gap: theme.spacing.sm }}>
        <AppButton label={t('conflictKeepServer')} variant="secondary" onPress={onKeepServer} />
        <AppButton label={t('conflictReview')} variant="secondary" onPress={onReview} />
      </View>
    </View>
  );
}
