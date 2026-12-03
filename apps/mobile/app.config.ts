import type { ExpoConfig } from 'expo/config';
import momentum from './src/theme/themes/momentum.json';

const config: ExpoConfig = {
  name: 'FitLog',
  slug: 'fitlog',
  scheme: 'fitlog',
  version: '0.1.0',
  userInterfaceStyle: 'automatic',
  backgroundColor: momentum.colors.light.surface,
  // Provisional id until the product name is cleared (OW-1, DS-6). Never change it after a store upload.
  ios: { supportsTablet: false, bundleIdentifier: 'com.fitlog.app' },
  android: { package: 'com.fitlog.app' },
  web: { bundler: 'metro', output: 'single', name: 'FitLog' },
  plugins: [
    'expo-router',
    'expo-system-ui',
    'expo-secure-store',
    'expo-sharing',
    ['expo-sqlite', { useSQLCipher: true }],
    [
      'expo-splash-screen',
      {
        // A transparent placeholder mark until DS-6 draws the Momentum splash; the native theme needs an image.
        image: './assets/splash-mark.png',
        imageWidth: 96,
        backgroundColor: momentum.colors.light.surface,
        dark: { image: './assets/splash-mark.png', backgroundColor: momentum.colors.dark.surface },
      },
    ],
  ],
};

export default config;
