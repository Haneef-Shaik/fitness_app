import { useEffect, useRef, useState } from 'react';
import { AppState, View } from 'react-native';
import { useSegments } from 'expo-router';
import { t } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Banner, ShapeBadge, Sheet } from '@/ui';
import { useWindowOpen } from '@/ui/open-windows';
import { hasUpdate, loadAppUpdate, runUpdate, type NativeAppUpdate } from './app-update';

/** Android keeps an app open for days, so "Later" lasts this long at most. A fresh start of the app always asks. */
export const ASK_AGAIN_MS = 4 * 60 * 60 * 1000;

/** The tabs, a member's gym card and the list of gyms: where the app opens, and where nothing is half done. */
export function isLanding(segments: readonly string[]): boolean {
  const [first, , third] = segments;
  if (first === 'gym') return third === '(tabs)' || third === 'card';
  return first === '(member)' || first === 'gyms';
}

const appUpdates = loadAppUpdate();

/**
 * Tells the member that Google Play has a newer FitLog, each time they open the app, and updates it from there. It waits for
 * a main screen with no sheet or dialog open, so it never covers a workout or a form.
 */
export function UpdateNotice({ updates = appUpdates }: { updates?: NativeAppUpdate | null }) {
  return updates && <Notice updates={updates} />;
}

function Notice({ updates }: { updates: NativeAppUpdate }) {
  const { theme } = useTheme();
  const landing = isLanding(useSegments());
  const windowOpen = useWindowOpen();
  const [offered, setOffered] = useState(false);
  // Held once open: the notice is itself a window, so it must not close itself.
  const [shown, setShown] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [stuck, setStuck] = useState(false);
  const answeredAt = useRef<number | null>(null);
  /** The update being run, if any. "Later" drops it, and then nothing it still does counts. */
  const running = useRef<symbol | null>(null);
  if (offered && landing && !windowOpen && !shown) setShown(true);

  useEffect(() => {
    const quiet = () =>
      running.current !== null ||
      (answeredAt.current !== null && Date.now() - answeredAt.current < ASK_AGAIN_MS);
    const check = () => {
      if (quiet()) return;
      void hasUpdate(updates).then((found) => {
        // The member may have answered while Play was being asked.
        if (quiet()) return;
        setOffered(found);
        if (!found) setShown(false);
      });
    };
    check();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') check();
    });
    return () => subscription.remove();
  }, [updates]);

  const close = () => {
    answeredAt.current = Date.now();
    running.current = null;
    setOffered(false);
    setShown(false);
    setUpdating(false);
    setStuck(false);
  };
  const update = async () => {
    if (running.current !== null) return;
    const run = Symbol('update');
    running.current = run;
    setUpdating(true);
    setStuck(false);
    const opened = await runUpdate(updates, () => running.current === run);
    if (running.current !== run) return;
    if (opened) return close();
    running.current = null;
    setUpdating(false);
    setStuck(true);
  };

  return (
    <Sheet
      visible={shown}
      title={t('updateTitle')}
      closeLabel={t('updateLater')}
      onDismiss={close}
      testID="update-notice"
      footer={<AppButton label={t('updateNow')} loading={updating} onPress={() => void update()} />}
    >
      {/* First, so that large text cannot push it out of sight. */}
      {stuck && <Banner kind="error" message={t('updateStuck')} />}
      <View style={{ alignItems: 'center' }}>
        <ShapeBadge icon="bolt" shape="cookie12" size={theme.dimensions.badge * 2} />
      </View>
      <AppText>{t('updateBody')}</AppText>
      <AppText tone="muted">{t('updateHow')}</AppText>
    </Sheet>
  );
}
