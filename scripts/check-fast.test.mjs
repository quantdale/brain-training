import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { discoverColocatedTests } from './check-fast.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = path.join(REPO_ROOT, 'scripts', 'check-fast.mjs');
const MOBILE_DIR = path.join(REPO_ROOT, 'apps', 'mobile');

function runCheckFast(args, { cwd = REPO_ROOT } = {}) {
  return spawnSync(process.execPath, [SCRIPT, ...args], {
    cwd,
    encoding: 'utf8',
    timeout: 60000,
    windowsHide: true,
  });
}

test('--help prints concise usage and exits 0', () => {
  const res = runCheckFast(['--help']);
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /Usage:/);
  assert.match(res.stdout, /--file/);
  assert.match(res.stdout, /--all/);
  assert.match(res.stdout, /--scripts-tests/);
  assert.match(res.stdout, /--json/);
});

test('unknown option --nope exits 2 with usage error', () => {
  const res = runCheckFast(['--nope']);
  assert.equal(res.status, 2);
  assert.match(res.stderr, /Unknown option: --nope/);
  assert.match(res.stderr, /Usage:/);
});

test('stray positional argument without -- exits 2 with usage error', () => {
  const res = runCheckFast(['some-stray-arg']);
  assert.equal(res.status, 2);
  assert.match(res.stderr, /Unexpected argument: some-stray-arg/);
  assert.match(res.stderr, /Usage:/);
});

test('--test without --file exits 2 with usage error', () => {
  const res = runCheckFast(['--test']);
  assert.equal(res.status, 2);
  assert.match(res.stderr, /--test requires at least one file/);
  assert.match(res.stderr, /Usage:/);
});

test('default --json run passes all 12 fast checks', () => {
  const res = runCheckFast(['--json']);
  assert.equal(res.status, 0, res.stderr || res.stdout);
  const data = JSON.parse(res.stdout);
  assert.equal(data.version, 1);
  assert.equal(data.ok, true);
  assert.equal(data.mode, 'default');
  assert.equal(data.checks.length, 12);
  assert.ok(data.checks.every((c) => c.ok === true));
});

test('CWD independence: succeeds when invoked from apps/mobile and os.tmpdir()', () => {
  const fromMobile = runCheckFast([], { cwd: MOBILE_DIR });
  assert.equal(fromMobile.status, 0, fromMobile.stderr || fromMobile.stdout);
  assert.match(fromMobile.stdout, /check-fast: PASS \(12\/12 checks,/);

  const fromTmp = runCheckFast(['--json'], { cwd: os.tmpdir() });
  assert.equal(fromTmp.status, 0, fromTmp.stderr || fromTmp.stdout);
  const data = JSON.parse(fromTmp.stdout);
  assert.equal(data.ok, true);
  assert.equal(data.checks.length, 12);
});

test('--file apps/mobile/src/sdk/version-pack.ts matches affected area and runs targeted ESLint cleanly', () => {
  const res = runCheckFast(['--file', 'apps/mobile/src/sdk/version-pack.ts', '--json']);
  assert.equal(res.status, 0, res.stderr || res.stdout);
  const data = JSON.parse(res.stdout);
  assert.equal(data.ok, true);
  assert.equal(data.mode, 'file');
  assert.deepEqual(data.fileLoop.files, ['apps/mobile/src/sdk/version-pack.ts']);
  assert.ok(
    data.fileLoop.areas.some((a) => a.name === 'Game SDK shared contracts'),
    `Expected Game SDK shared contracts area, got: ${JSON.stringify(data.fileLoop.areas)}`,
  );
  assert.equal(data.fileLoop.lint.skipped, false);
  assert.equal(data.fileLoop.lint.ok, true);
  assert.deepEqual(data.fileLoop.lint.files, ['src/sdk/version-pack.ts']);
  assert.equal(data.fileLoop.tests.skipped, true);
});

test('positional paths after -- resolve repo files (including .nvmrc) cleanly', () => {
  const res = runCheckFast(['--json', '--', '.nvmrc'], { cwd: os.tmpdir() });
  assert.equal(res.status, 0, res.stderr || res.stdout);
  const data = JSON.parse(res.stdout);
  assert.equal(data.ok, true);
  assert.deepEqual(data.fileLoop.files, ['.nvmrc']);
  assert.ok(data.fileLoop.areas.some((a) => a.name === 'CI / scripts'));
  assert.equal(data.fileLoop.lint.skipped, true);
});

test('discoverColocatedTests resolves parent feature __tests__/ for nested repo subfolder files', () => {
  // Tracked nested subfolder: apps/mobile/src/sdk/types/diagnostics.ts -> src/sdk/__tests__/
  const sdkFound = discoverColocatedTests('apps/mobile/src/sdk/types/diagnostics.ts');
  assert.ok(sdkFound.length > 0, `Expected src/sdk/__tests__/ tests, got: ${JSON.stringify(sdkFound)}`);
  assert.ok(
    sdkFound.every((p) => p.startsWith('src/sdk/__tests__/')),
    `Expected all tests under src/sdk/__tests__/, got: ${JSON.stringify(sdkFound)}`,
  );

  // Brio screens nested subfolder: resolves src/brio/__tests__/ whenever present on disk
  const brioTestsDir = path.join(MOBILE_DIR, 'src', 'brio', '__tests__');
  if (fs.existsSync(brioTestsDir)) {
    const brioFound = discoverColocatedTests('apps/mobile/src/brio/screens/today-screen.tsx');
    assert.ok(brioFound.length > 0, `Expected src/brio/__tests__/ tests, got: ${JSON.stringify(brioFound)}`);
    assert.ok(
      brioFound.every((p) => p.startsWith('src/brio/__tests__/')),
      `Expected all tests under src/brio/__tests__/, got: ${JSON.stringify(brioFound)}`,
    );
  }
});

test('discoverColocatedTests parent __tests__/ scoping prefers stem match and never sweeps apps/mobile/src/__tests__/', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'check-fast-discover-'));
  const touch = (rel) => {
    const abs = path.join(tmpRoot, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, '// fixture\n', 'utf8');
  };

  try {
    // Global src/__tests__/ must never be swept for top-level feature dirs lacking __tests__/
    touch('apps/mobile/src/__tests__/global.test.ts');
    touch('apps/mobile/src/orphan/helper.ts');

    // Nested feature subfolder with parent __tests__/
    touch('apps/mobile/src/feature/__tests__/hero.test.tsx');
    touch('apps/mobile/src/feature/__tests__/other.test.tsx');
    touch('apps/mobile/src/feature/screens/hero.tsx');
    touch('apps/mobile/src/feature/screens/detail.tsx');
    touch('apps/mobile/src/feature/screens/local.tsx');
    touch('apps/mobile/src/feature/screens/local.test.tsx');

    // Nested subfolder that already has its own __tests__/
    touch('apps/mobile/src/feature/nested/__tests__/nested-suite.test.tsx');
    touch('apps/mobile/src/feature/nested/widget.tsx');

    // Non-src directory under apps/mobile/ should not use parent __tests__/ fallback
    touch('apps/mobile/plugins/__tests__/plugin.test.js');
    touch('apps/mobile/plugins/nested/helper.js');

    // 1. Top-level feature dir under apps/mobile/src/ must NOT sweep apps/mobile/src/__tests__/
    assert.deepEqual(
      discoverColocatedTests('apps/mobile/src/orphan/helper.ts', { repoRoot: tmpRoot }),
      [],
    );

    // 2. Nested subfolder prefers exact stem match in <parent>/__tests__/
    assert.deepEqual(
      discoverColocatedTests('apps/mobile/src/feature/screens/hero.tsx', { repoRoot: tmpRoot }),
      ['src/feature/__tests__/hero.test.tsx'],
    );

    // 3. Nested subfolder falls back to all tests in <parent>/__tests__/ when no stem matches
    assert.deepEqual(
      discoverColocatedTests('apps/mobile/src/feature/screens/detail.tsx', { repoRoot: tmpRoot }),
      ['src/feature/__tests__/hero.test.tsx', 'src/feature/__tests__/other.test.tsx'],
    );

    // 4. Same-dir exact stem test takes precedence over <parent>/__tests__/
    assert.deepEqual(
      discoverColocatedTests('apps/mobile/src/feature/screens/local.tsx', { repoRoot: tmpRoot }),
      ['src/feature/screens/local.test.tsx'],
    );

    // 5. Same-dir __tests__/ takes precedence over <parent>/__tests__/
    assert.deepEqual(
      discoverColocatedTests('apps/mobile/src/feature/nested/widget.tsx', { repoRoot: tmpRoot }),
      ['src/feature/nested/__tests__/nested-suite.test.tsx'],
    );

    // 6. Paths outside apps/mobile/src/ do not trigger parent __tests__/ fallback
    assert.deepEqual(
      discoverColocatedTests('apps/mobile/plugins/nested/helper.js', { repoRoot: tmpRoot }),
      [],
    );
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});
