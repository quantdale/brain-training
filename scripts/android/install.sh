#!/usr/bin/env bash
# install.sh — build the debug APK (expo run:android) and install it on the AVD.
#
#   scripts/android/install.sh                 build + install on the resolved serial
#   scripts/android/install.sh --skip-build    install an existing APK (BT_APK_PATH or --apk)
#   scripts/android/install.sh --apk PATH      install a specific APK
#
# The full expo build may fail until the native android/ project has been
# prebuilt in an earlier wave; failures are reported as NOT VALIDATED with a
# clear message instead of a hard harness error.
#
# WP-04 / PR-23 — build and install are separate steps and the install always
# names the resolved serial. `npx expo run:android` both builds AND installs on
# whichever device the Expo CLI picks, so it could install onto a device that
# is not this AVD; the old post-check only asked whether the package was
# present, which cannot detect a stale or wrong-target install. Build-only plus
# an explicit `adb -s <serial> install` keeps the target unambiguous.

set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=common.sh
. "$DIR/common.sh"

usage() {
  sed -n '2,9p' "$0" | sed 's/^# \{0,1\}//'
}

BT_SKIP_BUILD=0
BT_APK_OVERRIDE=""

while [ $# -gt 0 ]; do
  case "$1" in
  --skip-build) BT_SKIP_BUILD=1 ;;
  --apk)
    BT_APK_OVERRIDE="${2:?--apk requires a path}"; shift
    ;;
  -h | --help)
    usage; exit 0
    ;;
  *) bt_die "unknown option '$1' (see install.sh --help)" ;;
  esac
  shift
done

serial="$(bt_require_device)" # clear error if AVD is not running

if [ "$BT_SKIP_BUILD" -eq 1 ] || [ -n "$BT_APK_OVERRIDE" ]; then
  apk_path="${BT_APK_OVERRIDE:-$BT_REPO_ROOT/$BT_APK_PATH}"
else
  if [ ! -d "$BT_REPO_ROOT/apps/mobile" ]; then
    bt_die "apps/mobile not found under $BT_REPO_ROOT (expected Expo app)"
  fi
  # Build ONLY. `--no-install` keeps Expo from choosing an install target, and
  # the result is installed below against the serial this script resolved.
  bt_log "building debug APK via 'npx expo run:android --no-bundler --no-install' (this may take several minutes on first run)"
  if ! (cd "$BT_REPO_ROOT/apps/mobile" && CI=1 npx expo run:android --no-bundler --no-install); then
    echo
    echo "[bt] NOT VALIDATED: 'npx expo run:android' failed (exit $?)."
    echo "[bt] This is expected until the native android/ project has been prebuilt"
    echo "[bt] successfully. Once it builds, retry install.sh or use --skip-build"
    echo "[bt] with a manually built APK at $BT_REPO_ROOT/$BT_APK_PATH."
    exit 2
  fi
  apk_path="$BT_REPO_ROOT/$BT_APK_PATH"
fi

if [ ! -f "$apk_path" ]; then
  bt_die "APK not found at $apk_path.
Build it first (scripts/android/install.sh) or pass --apk / set BT_APK_PATH."
fi

# Record the bytes that were actually installed, so the post-install check can
# tell a fresh install from a stale leftover package.
apk_sha_before="$(sha256sum "$apk_path" | cut -d' ' -f1)"
bt_log "installing $apk_path on AVD '$BT_AVD_NAME' (serial $serial)"
bt_log "apk sha256 $apk_sha_before"
bt_adb -s "$serial" install -r "$apk_path"

# Verify the install landed on the SAME device, and that the installed APK's
# SHA-256 digest matches the artifact we just pushed (PR-23).
pm_path_output="$(bt_shell "$serial" 30 pm path "$BT_APP_ID" | tr -d '\r')"
installed_apk_path="$(printf '%s\n' "$pm_path_output" | sed -n 's/^package://p' | head -n 1)"
if [ -z "$installed_apk_path" ]; then
  bt_die "pm path reports no package for $BT_APP_ID on serial $serial after install — check app.json android.package and the build output"
fi

installed_sha="$(bt_shell "$serial" 30 sha256sum "$installed_apk_path" | tr -d '\r' | awk '{print $1}')"
if [ -z "$installed_sha" ]; then
  bt_die "unable to compute sha256sum for installed APK $installed_apk_path on serial $serial"
fi

if [ "$installed_sha" != "$apk_sha_before" ]; then
  bt_die "installed APK digest mismatch on serial $serial (expected $apk_sha_before, got $installed_sha)"
fi

bt_log "INSTALLED: $BT_APP_ID verified on AVD '$BT_AVD_NAME' (serial $serial, sha256 $installed_sha)"
