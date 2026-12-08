import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const installSh = fileURLToPath(new URL('./install.sh', import.meta.url)).replaceAll('\\', '/');

function resolveBashExecutable() {
  if (process.platform === 'win32') {
    const candidates = [
      'C:/Program Files/Git/bin/bash.exe',
      'C:/Program Files/Git/usr/bin/bash.exe',
    ];
    for (const candidate of candidates) {
      if (fs.existsSync(candidate)) return candidate;
    }
  }
  return 'bash';
}

const BASH_BIN = resolveBashExecutable();

function runInstallFixture({ pmPathOutput, deviceShaOutput }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'install-sh-'));
  const sdk = path.join(dir, 'fake-sdk');
  fs.mkdirSync(path.join(sdk, 'platform-tools'), { recursive: true });
  const apkPath = path.join(dir, 'app-debug.apk');
  const apkBytes = Buffer.from('fake-apk-payload-for-digest-test');
  fs.writeFileSync(apkPath, apkBytes);
  const expectedSha = createHash('sha256').update(apkBytes).digest('hex');

  const resolvedDeviceSha = deviceShaOutput === 'MATCH' ? expectedSha : deviceShaOutput;
  const fakeAdb = `#!/usr/bin/env bash
if [ "$1" = "devices" ]; then
  printf "List of devices attached\\nemulator-5554\\tdevice\\n"
  exit 0
fi
if [ "$1" = "-s" ]; then
  shift 2
fi
case "$1" in
  emu)
    if [ "$2" = "avd" ] && [ "$3" = "name" ]; then
      printf "test-only\\nOK\\n"
      exit 0
    fi
    ;;
  install)
    printf "Success\\n"
    exit 0
    ;;
  shell)
    shift
    if [ "$1" = "pm" ] && [ "$2" = "path" ]; then
      printf "%s\\n" "$FAKE_PM_PATH"
      exit 0
    fi
    if [ "$1" = "sha256sum" ]; then
      printf "%s  %s\\n" "$FAKE_DEVICE_SHA" "$2"
      exit 0
    fi
    if [ "$1" = "getprop" ]; then
      printf "1\\n"
      exit 0
    fi
    ;;
esac
exit 0
`;
  fs.writeFileSync(path.join(sdk, 'platform-tools/adb'), fakeAdb, { mode: 0o755 });

  const result = spawnSync(BASH_BIN, [installSh, '--apk', apkPath.replaceAll('\\', '/')], {
    encoding: 'utf8',
    timeout: 15000,
    env: {
      ...process.env,
      BT_SDK: sdk.replaceAll('\\', '/'),
      BT_AVD_NAME: 'test-only',
      BT_DEVICE_SERIAL: 'emulator-5554',
      BT_APP_ID: 'com.braintraining.app',
      FAKE_PM_PATH: pmPathOutput,
      FAKE_DEVICE_SHA: resolvedDeviceSha,
    },
  });
  return { dir, expectedSha, result };
}

test('install.sh succeeds when installed APK sha256 matches built artifact', () => {
  const { dir, expectedSha, result } = runInstallFixture({
    pmPathOutput: 'package:/data/app/com.braintraining.app/base.apk',
    deviceShaOutput: 'MATCH',
  });
  try {
    assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.match(result.stdout, new RegExp(`INSTALLED:.*${expectedSha}`));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('install.sh fails closed when installed APK digest mismatches built artifact', () => {
  const { dir, result } = runInstallFixture({
    pmPathOutput: 'package:/data/app/com.braintraining.app/base.apk',
    deviceShaOutput: '0000000000000000000000000000000000000000000000000000000000000000',
  });
  try {
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /digest mismatch/i);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('install.sh fails closed when pm path reports no installed package', () => {
  const { dir, result } = runInstallFixture({
    pmPathOutput: '',
    deviceShaOutput: 'MATCH',
  });
  try {
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /pm path reports no package/i);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
