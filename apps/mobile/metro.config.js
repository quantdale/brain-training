const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// INVARIANT: Expo SDK 57 omits `.wasm` from default assetExts; expo-sqlite's web backend fails without it.
config.resolver.assetExts.push('wasm');

module.exports = config;
