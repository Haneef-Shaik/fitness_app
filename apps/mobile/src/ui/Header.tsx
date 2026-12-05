import { useRouter } from 'expo-router';
import { Pressable, View } from 'react-native';
import { t } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppText } from './AppText';

/** Back, as its own component so a header without it never needs the router (the gallery build). */
function BackButton() {
  const router = useRouter();
  const { theme } = useTheme();
  return (
    <Pressable
      onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
      accessibilityRole="button"
      accessibilityLabel={t('back')}
      style={{
        minHeight: theme.dimensions.touchTarget,
        minWidth: theme.dimensions.touchTarget,
        alignSelf: 'flex-start',
        justifyContent: 'center',
      }}
    >
      <AppText tone="accent">{t('back')}</AppText>
    </Pressable>
  );
}

export function Header({
  title,
  back = false,
  action,
  onAction,
}: {
  title: string;
  back?: boolean;
  action?: string;
  onAction?: () => void;
}) {
  const { theme } = useTheme();
  return (
    <View style={{ gap: theme.spacing.md }}>
      {back && <BackButton />}
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: theme.spacing.md,
        }}
      >
        <AppText variant="headline" accessibilityRole="header" style={{ flex: 1 }}>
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
