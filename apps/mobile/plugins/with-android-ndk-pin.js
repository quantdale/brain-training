// INVARIANT: Pin NDK 27.0.12077973 across `expo prebuild --clean` because Expo's default 27.1.12297006 lld rejects its own android-legacy.toolchain.cmake flags on local hosts.
const { createRunOncePlugin, withGradleProperties } = require("@expo/config-plugins");

const PINNED_NDK_VERSION = "27.0.12077973";

function applyNdkPin(props) {
  const existing = props.find(
    (item) => item.type === "property" && item.key === "ndkVersion",
  );
  if (existing) {
    existing.value = PINNED_NDK_VERSION;
    return props;
  }
  return [...props, { type: "property", key: "ndkVersion", value: PINNED_NDK_VERSION }];
}

const withAndroidNdkPin = (config) =>
  withGradleProperties(config, (modConfig) => {
    modConfig.modResults = applyNdkPin(modConfig.modResults);
    return modConfig;
  });

module.exports = createRunOncePlugin(
  withAndroidNdkPin,
  "with-android-ndk-pin",
  "1.0.0",
);
module.exports.PINNED_NDK_VERSION = PINNED_NDK_VERSION;
module.exports.applyNdkPin = applyNdkPin;
