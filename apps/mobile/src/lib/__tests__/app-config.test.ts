import { existsSync } from 'node:fs';
import { join } from 'node:path';
import config from '../../../app.config';
import momentum from '../../theme/themes/momentum.json';
import { widgetFonts } from '../../features/widgets/android/palette';
import { HOME_WIDGET, IOS_WIDGET, LOCK_WIDGET, WIDGET_LINKS } from '../../features/widgets/links';

/**
 * `expo prebuild` and a release build need an app identity and a splash image (DS-1, 2 Dec 2026). Without
 * `android.package` prebuild stops; without a splash image the generated Android theme still points at
 * `@drawable/splashscreen_logo`, and `processReleaseResources` fails. The id is provisional until the
 * product name is cleared (OW-1, DS-6); it must not change once a build is uploaded to a store.
 */
const appRoot = join(__dirname, '..', '..', '..');
type SplashOptions = {
  image?: string;
  imageWidth?: number;
  backgroundColor?: string;
  dark?: { image?: string; backgroundColor?: string };
};
const splash = config.plugins?.find(
  (plugin): plugin is [string, SplashOptions] =>
    Array.isArray(plugin) && plugin[0] === 'expo-splash-screen',
)?.[1];

describe('app.config native identity and splash', () => {
  it('gives both platforms the same reverse-DNS application id', () => {
    const id = /^[a-z][a-z0-9]*(\.[a-z][a-z0-9]*){2,}$/;
    expect(config.android?.package).toMatch(id);
    expect(config.ios?.bundleIdentifier).toBe(config.android?.package);
    // Pinned exactly: a store-uploaded id can never change, so any change here must be deliberate (OW-1).
    expect(config.android?.package).toBe('com.fitlog.app');
  });

  it('gives the splash an image that exists, in both schemes', () => {
    expect(splash?.image).toBeDefined();
    expect(existsSync(join(appRoot, splash?.image ?? 'missing'))).toBe(true);
    expect(splash?.dark?.image).toBe(splash?.image);
  });

  it('draws the splash badge across the 288 dp Android splash canvas (the badge itself is 62% of it)', () => {
    expect(splash?.imageWidth).toBe(288);
  });

  it('keeps the splash on the Momentum surface of each scheme', () => {
    expect(splash?.backgroundColor).toBe(momentum.colors.light.surface);
    expect(splash?.dark?.backgroundColor).toBe(momentum.colors.dark.surface);
  });

  it('wires the generated Momentum icon set, every file present (DS-6)', () => {
    const iosIcon = config.ios?.icon;
    const brand = (file: string) => `./assets/brand/${file}`;
    const paths = [
      config.icon,
      typeof iosIcon === 'object' ? iosIcon.light : undefined,
      typeof iosIcon === 'object' ? iosIcon.dark : undefined,
      typeof iosIcon === 'object' ? iosIcon.tinted : undefined,
      config.android?.adaptiveIcon?.foregroundImage,
      config.android?.adaptiveIcon?.backgroundImage,
      config.android?.adaptiveIcon?.monochromeImage,
      config.web?.favicon,
    ];
    expect(paths).toEqual([
      brand('icon.png'),
      brand('ios-icon-light.png'),
      brand('icon.png'),
      brand('ios-icon-tinted.png'),
      brand('adaptive-foreground.png'),
      brand('adaptive-background.png'),
      brand('adaptive-monochrome.png'),
      brand('favicon.png'),
    ]);
    for (const path of paths) {
      expect(path).toBeDefined();
      expect(existsSync(join(appRoot, path ?? 'missing'))).toBe(true);
    }
  });

  it('gives notifications the white status-bar icon and the volt lime accent', () => {
    const options = config.plugins?.find(
      (plugin): plugin is [string, { icon?: string; color?: string }] =>
        Array.isArray(plugin) && plugin[0] === 'expo-notifications',
    )?.[1];
    expect(existsSync(join(appRoot, options?.icon ?? 'missing'))).toBe(true);
    expect(options?.color).toBe(momentum.colors.dark.primary);
  });

  it('wires the Sentry config plugin to the FitLog app project, with no token in the config (PL-2)', () => {
    const plugin = config.plugins?.find(
      (entry): entry is [string, Record<string, string>] =>
        Array.isArray(entry) && entry[0] === '@sentry/react-native/expo',
    );
    expect(plugin?.[1]).toEqual({ organization: 'fitlog-m6', project: 'fitlog-app' });
    expect(JSON.stringify(config)).not.toMatch(/authToken|SENTRY_AUTH_TOKEN|sntrys_/);
  });

  it('asks for the camera only to read barcodes and the gym poster, and for no microphone and no location (G19.app, AP-7, PRD 15.1)', () => {
    const plugin = config.plugins?.find(
      (entry): entry is [string, Record<string, unknown>] =>
        Array.isArray(entry) && entry[0] === 'expo-camera',
    );
    expect(plugin?.[1]?.recordAudioAndroid).toBe(false);
    expect(plugin?.[1]?.microphonePermission).toBe(false);
    expect(String(plugin?.[1]?.cameraPermission)).toMatch(/poster/i);
    expect(String(plugin?.[1]?.cameraPermission)).toMatch(/barcode/i);
    const names = (config.plugins ?? []).map((entry) => (Array.isArray(entry) ? entry[0] : entry));
    expect(names).not.toContain('expo-location');
    expect(JSON.stringify(config)).not.toMatch(/ACCESS_(FINE|COARSE)_LOCATION|NSLocation/);
  });

  it('declares the Android widgets: the home one stays off the lock screen, the lock one is the member’s choice (AP-8)', () => {
    const plugin = config.plugins?.find(
      (entry): entry is [string, { fonts: string[]; widgets: Record<string, unknown>[] }] =>
        Array.isArray(entry) && entry[0] === 'react-native-android-widget',
    );
    const [home, lock] = plugin?.[1].widgets ?? [];
    expect(home).toMatchObject({ name: HOME_WIDGET, widgetCategory: 'home_screen|not_keyguard' });
    // Both name home_screen: the library looks its widgets up with getInstalledProviders(), which lists only those.
    expect(lock).toMatchObject({ name: LOCK_WIDGET, widgetCategory: 'home_screen|keyguard' });
    // Half an hour is the shortest Android allows: what redraws a widget after midnight with the app closed.
    for (const widget of [home, lock]) expect(widget?.updatePeriodMillis).toBe(30 * 60 * 1000);
    for (const font of plugin?.[1].fonts ?? ['missing'])
      expect(existsSync(join(appRoot, font))).toBe(true);
    const bundled = (plugin?.[1].fonts ?? []).map((font) =>
      font.split('/').pop()?.replace('.ttf', ''),
    );
    for (const locale of ['en', 'hi'] as const)
      for (const font of Object.values(widgetFonts(locale))) expect(bundled).toContain(font);
  });

  it('owns the scheme every widget link uses (AP-8)', () => {
    for (const link of Object.values(WIDGET_LINKS))
      expect(link.startsWith(`${String(config.scheme)}://`)).toBe(true);
  });

  it('declares the iOS widget for the home and lock screens, and leaves expo-widgets out of Android (AP-8)', () => {
    const plugin = config.plugins?.find(
      (entry): entry is [string, { enableAndroid?: boolean; widgets: Record<string, unknown>[] }] =>
        Array.isArray(entry) && entry[0] === 'expo-widgets',
    );
    expect(plugin?.[1].enableAndroid).toBeUndefined();
    expect(plugin?.[1].widgets).toEqual([
      expect.objectContaining({
        name: IOS_WIDGET,
        ios: { supportedFamilies: ['systemSmall', 'systemMedium', 'accessoryRectangular'] },
        android: null,
      }),
    ]);
    const manifest = require('../../../package.json') as {
      expo?: { autolinking?: { android?: { exclude?: string[] } } };
    };
    expect(manifest.expo?.autolinking?.android?.exclude).toContain('expo-widgets');
  });
});
