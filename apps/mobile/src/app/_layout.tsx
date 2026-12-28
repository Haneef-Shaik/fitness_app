import { useEffect } from 'react';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import { ActivityIndicator, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import * as SystemUI from 'expo-system-ui';
import { t } from '@/lib/i18n';
import { LanguageProvider } from '@/lib/i18n/LanguageProvider';
import { ThemeProvider, useTheme } from '@/theme';
import { MemberProvider } from '@/data/MemberProvider';
import { ReportProvider } from '@/features/report/ReportProvider';
import { shellScreenLayout } from '@/shell/ShellGate';
import { rootScreenOptions } from '@/shell/root-screen-options';
import { ShellProvider } from '@/shell/ShellProvider';
import { RosterSweeper } from '@/features/gym/roster/RosterSweeper';
import { PushTaps } from '@/features/settings/PushTaps';
import { PushUpkeep } from '@/features/settings/PushUpkeep';
import { HealthUpkeep } from '@/features/health/HealthUpkeep';
import { ReminderUpkeep } from '@/features/settings/ReminderUpkeep';
import { WidgetAccountWatch } from '@/features/widgets/WidgetAccountWatch';
import { WidgetUpkeep } from '@/features/widgets/WidgetUpkeep';
import { UpdateNotice } from '@/features/update/UpdateNotice';
import { WorkspaceReady } from '@/shell/WorkspaceReady';
import type * as TypeSpecimenModule from '@/ui/TypeSpecimen';
import type * as KitGalleryModule from '@/ui/KitGallery';
import type * as StatesGalleryModule from '@/states/StatesGallery';
import type * as TapBenchmarkModule from '@/features/training/logger/TapBenchmarkScreen';
import { useFonts } from 'expo-font';
import { markStartup } from '@/lib/startup-trace';
import { initMonitoring } from '@/lib/monitoring';
import { beginColdStart } from '@/data/cold-start-session';
import { GoogleSansFlex_400Regular } from '@expo-google-fonts/google-sans-flex/400Regular';
import { GoogleSansFlex_600SemiBold } from '@expo-google-fonts/google-sans-flex/600SemiBold';
import { GoogleSansFlex_700Bold } from '@expo-google-fonts/google-sans-flex/700Bold';
import { RobotoCondensed_700Bold } from '@expo-google-fonts/roboto-condensed/700Bold';
import { NotoSansDevanagari_400Regular } from '@expo-google-fonts/noto-sans-devanagari/400Regular';
import { NotoSansDevanagari_700Bold } from '@expo-google-fonts/noto-sans-devanagari/700Bold';
import { MaterialSymbolsRounded_400Regular } from '@expo-google-fonts/material-symbols-rounded/400Regular';

// Error monitoring (PL-2): starts only in a build with a Sentry DSN, and as early as any member code can fail.
initMonitoring();
markStartup('layout-module');
// Who is signed in is asked now, while the fonts and the saved settings load, not when the member screens mount (QA-3.cold).
beginColdStart();
void SplashScreen.preventAutoHideAsync();

function AppLayout() {
  const { theme, hydrated } = useTheme();
  // Build-time QA mode (DS-2, D7): a build with EXPO_PUBLIC_TYPE_SPECIMEN=1 shows the type specimen
  // instead of the app. The bundler inlines the flag and folds this literal comparison, so in a
  // normal build the branch, and the require inside it, is dropped: the specimen never ships.
  const typeSpecimen =
    process.env.EXPO_PUBLIC_TYPE_SPECIMEN === '1'
      ? (() => {
          // eslint-disable-next-line @typescript-eslint/no-require-imports -- required only inside the inline flag test, so normal builds drop the specimen module
          const { TypeSpecimen } = require('@/ui/TypeSpecimen') as typeof TypeSpecimenModule;
          return <TypeSpecimen />;
        })()
      : null;
  // Build-time QA mode (DS-4), gated like the specimen: EXPO_PUBLIC_KIT_GALLERY=1 shows the component
  // kit gallery instead of the app, for the release-build captures in docs/evidence/DS-4.
  const kitGallery =
    process.env.EXPO_PUBLIC_KIT_GALLERY === '1'
      ? (() => {
          // eslint-disable-next-line @typescript-eslint/no-require-imports -- required only inside the inline flag test, so the gallery is not the app's entry in normal builds
          const { KitGalleryScreen } = require('@/ui/KitGallery') as typeof KitGalleryModule;
          return <KitGalleryScreen />;
        })()
      : null;
  // Build-time QA mode (SC-7), the same flag with the value `states`: the system states gallery, for
  // the release-build captures in docs/evidence/SC-7. Gated the same way, so normal builds drop it.
  const statesGallery =
    process.env.EXPO_PUBLIC_KIT_GALLERY === 'states'
      ? (() => {
          // eslint-disable-next-line @typescript-eslint/no-require-imports -- required only inside the inline flag test, so the gallery is not the app's entry in normal builds
          const gallery = require('@/states/StatesGallery') as typeof StatesGalleryModule;
          return <gallery.StatesGalleryScreen />;
        })()
      : null;
  // Build-time measurement mode (SC-1 box 3), gated like the galleries: EXPO_PUBLIC_TAP_BENCHMARK=1 shows the
  // real logger over a seeded offline member for the tap-to-durable run (docs/evidence/SC-1). Normal builds drop it.
  const tapBenchmark =
    process.env.EXPO_PUBLIC_TAP_BENCHMARK === '1'
      ? (() => {
          const bench =
            // eslint-disable-next-line @typescript-eslint/no-require-imports -- required only inside the inline flag test, so normal builds drop the benchmark module
            require('@/features/training/logger/TapBenchmarkScreen') as typeof TapBenchmarkModule;
          return <bench.TapBenchmarkScreen />;
        })()
      : null;
  const [fontsLoaded, fontError] = useFonts({
    GoogleSansFlex_400Regular,
    GoogleSansFlex_600SemiBold,
    GoogleSansFlex_700Bold,
    RobotoCondensed_700Bold,
    NotoSansDevanagari_400Regular,
    NotoSansDevanagari_700Bold,
    MaterialSymbolsRounded_400Regular,
  });
  const ready = hydrated && (fontsLoaded || !!fontError);

  useEffect(() => {
    void SystemUI.setBackgroundColorAsync(theme.colors.surface);
  }, [theme.colors.surface]);

  useEffect(() => {
    if (hydrated) markStartup('theme-hydrated');
  }, [hydrated]);
  useEffect(() => {
    if (fontsLoaded || fontError) markStartup('fonts-ready');
  }, [fontsLoaded, fontError]);
  useEffect(() => {
    if (ready) {
      markStartup('splash-hide');
      void SplashScreen.hideAsync();
    }
  }, [ready]);

  const loading = (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
      <ActivityIndicator color={theme.colors.primary} accessibilityLabel={t('loading')} />
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.surface }}>
      <StatusBar style={theme.scheme === 'dark' ? 'light' : 'dark'} />
      {ready && typeSpecimen ? (
        typeSpecimen
      ) : ready && kitGallery ? (
        kitGallery
      ) : ready && statesGallery ? (
        statesGallery
      ) : ready && tapBenchmark ? (
        tapBenchmark
      ) : ready ? (
        <LanguageProvider fallback={loading}>
          {/* Outside the member workspace: a sign-out clears the home-screen widgets after it unmounts (AP-8). */}
          <WidgetAccountWatch />
          {/* Around the sign-in screens too, so a tester can report from any of them; off unless the build names an address. */}
          <ReportProvider>
            {/* Around MemberProvider, so the device copy subscribes before the profile applies its language (D-G14-5). */}
            <MemberProvider>
              {/* The shell resolves each route (identity, tenant, consent, entitlement) before its screen mounts (DS-5). */}
              <ShellProvider>
                {/* Keeps the 14-day workout-reminder plan renewed while signed in (SC-6, PRD 19.3). */}
                <ReminderUpkeep />
                {/* Keeps this phone's push registration in step with its permission (PL-6); off unless the build enables push. */}
                <PushUpkeep />
                {/* Keeps body weight in step with the phone's health app, for a member who turned that on (AP-10). */}
                <HealthUpkeep />
                {/* Takes the copies of a gym where the staff role is gone, whichever screen is open (PRD 20.1.1). */}
                <RosterSweeper />
                {/* Keeps the home-screen widgets on the committed records (AP-8). */}
                <WidgetUpkeep />
                {/* The roles load before the navigator mounts, so a cold-start link keeps its nested route (G16.app). */}
                <WorkspaceReady>
                  <Stack
                    screenLayout={shellScreenLayout}
                    screenOptions={({ route }) =>
                      rootScreenOptions(route.name, theme.colors.surface)
                    }
                  />
                  {/* Says when Google Play has a newer release, over the first main screen (docs/release/UPDATE-NOTICE.md). */}
                  <UpdateNotice />
                  {/* Opens the screen of a push the member pressed (PL-6); off unless the build enables push. */}
                  <PushTaps />
                </WorkspaceReady>
              </ShellProvider>
            </MemberProvider>
          </ReportProvider>
        </LanguageProvider>
      ) : (
        loading
      )}
    </View>
  );
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <AppLayout />
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
