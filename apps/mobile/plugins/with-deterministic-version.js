// INVARIANT: android.versionCode encodes MAJOR*1_000_000 + MINOR*1_000 + PATCH (components < 1000) so store ordering is strictly monotonic across semver bumps.
const { withAndroidManifest, withInfoPlist } = require("expo/config-plugins");

function parseSemver(version) {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(String(version || "").trim());
  if (!m) {
    throw new Error(
      `withDeterministicVersion: expo.version must be MAJOR.MINOR.PATCH, got "${version}"`,
    );
  }
  return {
    major: Number(m[1]),
    minor: Number(m[2]),
    patch: Number(m[3]),
  };
}

function versionCodeFromSemver(version) {
  const { major, minor, patch } = parseSemver(version);
  if (major > 999 || minor > 999 || patch > 999) {
    throw new Error(
      `withDeterministicVersion: version ${version} exceeds the encoding range (major<1000, minor<1000, patch<1000)`,
    );
  }
  return major * 1_000_000 + minor * 1_000 + patch;
}

function iosBuildNumberFor(version, env = process.env) {
  const override = env.IOS_BUILD_NUMBER;
  if (override === undefined || override === "") {
    return version;
  }
  if (!/^\d+(\.\d+){0,2}$/.test(override)) {
    throw new Error(
      `withDeterministicVersion: IOS_BUILD_NUMBER must be one to three period-separated integers, got "${override}"`,
    );
  }
  return override;
}

function withDeterministicVersion(config) {
  const version = config.version;
  const versionCode = versionCodeFromSemver(version);
  const buildNumber = iosBuildNumberFor(version);

   
  config.android = {
    ...(config.android || {}),
    versionCode,
  };
   
  config.ios = {
    ...(config.ios || {}),
    buildNumber,
  };

  // INVARIANT: Explicit manifest and Info.plist mods ensure version fields survive downstream config plugins.
  return withInfoPlist(
    withAndroidManifest(config, (androidConfig) => {
      androidConfig.modResults.manifest.$ = {
        ...androidConfig.modResults.manifest.$,
        "android:versionCode": String(versionCode),
        "android:versionName": version,
      };
      return androidConfig;
    }),
    (iosConfig) => {
      iosConfig.modResults.CFBundleShortVersionString = version;
      iosConfig.modResults.CFBundleVersion = buildNumber;
      return iosConfig;
    },
  );
}

module.exports = withDeterministicVersion;
module.exports.iosBuildNumberFor = iosBuildNumberFor;
module.exports.parseSemver = parseSemver;
module.exports.versionCodeFromSemver = versionCodeFromSemver;
