import { useState } from 'react';
import { Pressable } from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import { t } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppText } from '@/ui';

/**
 * The attribution links the database's terms ask for. A web page in an in-app browser tab: unlike handing a link to the
 * system, this can never open a dialler or a chat app.
 */
export function ExternalLink({
  label,
  about,
  url,
}: {
  readonly label: string;
  /** What the link is about, for a screen reader, where several links on a screen have the same words. */
  readonly about?: string;
  readonly url: string;
}) {
  const { theme } = useTheme();
  const [failed, setFailed] = useState(false);
  return (
    <>
      <Pressable
        accessibilityRole="link"
        accessibilityLabel={about ? `${label}, ${about}` : label}
        onPress={() => {
          setFailed(false);
          void WebBrowser.openBrowserAsync(url).catch(() => setFailed(true));
        }}
        style={{ minHeight: theme.dimensions.touchTarget, justifyContent: 'center' }}
      >
        <AppText variant="label" tone="accent" style={{ textDecorationLine: 'underline' }}>
          {label}
        </AppText>
      </Pressable>
      {failed && (
        <AppText tone="error" accessibilityRole="alert">
          {t('barcodeLinkFailed')}
        </AppText>
      )}
    </>
  );
}
