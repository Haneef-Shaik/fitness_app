import { useRouter } from 'expo-router';
import { Pressable, View } from 'react-native';
import { t } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppText } from './AppText';
import { Icon } from './Icon';

/** Back, as its own component so a header without it never needs the router (the gallery build). */
function BackButton({ onBack }: { onBack?: (() => void) | undefined }) {
  const router = useRouter();
  const { theme } = useTheme();
  return (
    <Pressable
      onPress={onBack ?? (() => (router.canGoBack() ? router.back() : router.replace('/')))}
      accessibilityRole="button"
      accessibilityLabel={t('back')}
      style={{
        minHeight: theme.dimensions.touchTarget,
        minWidth: theme.dimensions.touchTarget,
        alignSelf: 'flex-start',
        flexDirection: 'row',
        alignItems: 'center',
        gap: theme.spacing.xs,
      }}
    >
      <Icon name="arrow_back" role="primary" size={theme.dimensions.icon} />
      <AppText tone="accent">{t('back')}</AppText>
    </Pressable>
  );
}

/** From this system text size up, a header puts its action under the title. */
const LARGE_TEXT = 1.5;

export function Header({
  title,
  back = false,
  onBack,
  action,
  onAction,
}: {
  title: string;
  back?: boolean;
  /** What Back does instead of leaving, for a screen with a step of its own to return to. */
  onBack?: () => void;
  action?: string;
  onAction?: () => void;
}) {
  const { theme, fontScale } = useTheme();
  // At large text the action goes under the title: side by side it leaves the title half the row and splits words (QA-3, 200%).
  const stacked = fontScale >= LARGE_TEXT;
  return (
    <View style={{ gap: theme.spacing.md }}>
      {back && <BackButton onBack={onBack} />}
      <View
        testID="header-row"
        style={{
          flexDirection: stacked ? 'column' : 'row',
          alignItems: stacked ? 'flex-start' : 'center',
          justifyContent: 'space-between',
          gap: theme.spacing.md,
        }}
      >
        <AppText
          variant="headline"
          accessibilityRole="header"
          style={stacked ? undefined : { flex: 1 }}
        >
          {title}
        </AppText>
        {action && (
          <Pressable
            onPress={onAction}
            accessibilityRole="button"
            accessibilityLabel={action}
            style={{
              minHeight: theme.dimensions.touchTarget,
              minWidth: theme.dimensions.touchTarget,
              justifyContent: 'center',
            }}
          >
            <AppText tone="accent" variant="label">
              {action}
            </AppText>
          </Pressable>
        )}
      </View>
    </View>
  );
}
