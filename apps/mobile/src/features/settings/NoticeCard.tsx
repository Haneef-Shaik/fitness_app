import { useState } from 'react';
import { Pressable } from 'react-native';
import { t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppText, Card, Icon } from '@/ui';

/** A licence card: a name, its lines, and the full licence text on request. */
export function NoticeCard({
  name,
  lines,
  text,
  detail,
}: {
  name: string;
  lines: readonly string[];
  text: string | undefined;
  /** Shown above the text once opened, for example the packages that travel under it. */
  detail?: () => string;
}) {
  const { theme } = useTheme();
  const [open, setOpen] = useState(false);
  return (
    <Card>
      <AppText variant="titleMedium">{name}</AppText>
      {lines.map((line) => (
        <AppText key={line} tone="muted">
          {line}
        </AppText>
      ))}
      {!!text && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={tf(open ? 'setHideLicenceLabel' : 'setShowLicenceLabel', {
            family: name,
          })}
          accessibilityState={{ expanded: open }}
          onPress={() => setOpen((value) => !value)}
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: theme.spacing.sm,
            minHeight: theme.dimensions.touchTarget,
          }}
        >
          <Icon name="expand_more" role="primary" size={theme.dimensions.icon} />
          <AppText variant="titleMedium" tone="accent">
            {open ? t('setHideLicence') : t('setShowLicence')}
          </AppText>
        </Pressable>
      )}
      {open && !!detail && (
        <AppText variant="caption" selectable>
          {detail()}
        </AppText>
      )}
      {open && !!text && (
        <AppText variant="caption" selectable>
          {text}
        </AppText>
      )}
    </Card>
  );
}
