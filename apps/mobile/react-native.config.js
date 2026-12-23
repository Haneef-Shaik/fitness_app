// AP-10: Apple Health is iOS only (src/features/health/platform.ios.ts). Its library and the Nitro runtime it sits on are
// left out of the Android build, which uses Health Connect instead.
module.exports = {
  dependencies: {
    '@kingstinct/react-native-healthkit': { platforms: { android: null } },
    'react-native-nitro-modules': { platforms: { android: null } },
  },
};
