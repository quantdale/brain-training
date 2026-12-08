import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { computeSha256, loadBuildManifest } from '../artifact-integrity.mjs';

function git(cwd, args) {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    windowsHide: true,
  }).trim();
}

function createTempRepoFixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'artifact-integrity-commit-tree-'));
  git(dir, ['init']);
  git(dir, ['config', 'user.email', 'qa@example.com']);
  git(dir, ['config', 'user.name', 'QA Bot']);

  const appFileRel = 'apps/mobile/src/sample.ts';
  const appFileAbs = path.join(dir, appFileRel);
  fs.mkdirSync(path.dirname(appFileAbs), { recursive: true });
  const committedContent = Buffer.from('export const VERSION = 1;\n', 'utf8');
  fs.writeFileSync(appFileAbs, committedContent);

  git(dir, ['add', appFileRel]);
  git(dir, ['commit', '-m', 'initial committed app input']);
  const sourceSha = git(dir, ['rev-parse', 'HEAD']);

  const apkRel = 'qa-artifacts/test.apk';
  const apkAbs = path.join(dir, apkRel);
  fs.mkdirSync(path.dirname(apkAbs), { recursive: true });
  const apkBytes = Buffer.from('PK\x03\x04fake-apk-bytes', 'utf8');
  fs.writeFileSync(apkAbs, apkBytes);

  const manifestAbs = path.join(dir, 'qa-artifacts', 'manifest.json');
  const writeManifest = (overrides = {}) => {
    const manifest = {
      sourceSha,
      trackedStatus: '',
      inputPolicy: 'all-tracked-app-files-v1',
      buildType: 'debug',
      apk: {
        file: apkRel,
        bytes: apkBytes.length,
        sha256: computeSha256(apkBytes),
      },
      files: [
        {
          file: appFileRel,
          sha256: computeSha256(committedContent),
        },
      ],
      ...overrides,
    };
    fs.writeFileSync(manifestAbs, JSON.stringify(manifest, null, 2));
    return manifestAbs;
  };

  return {
    dir,
    appFileRel,
    appFileAbs,
    sourceSha,
    manifestAbs,
    committedContent,
    writeManifest,
    cleanup: () => fs.rmSync(dir, { recursive: true, force: true }),
  };
}

test('loadBuildManifest verifies committed tree blobs even if working tree is modified', () => {
  const fixture = createTempRepoFixture();
  try {
    const manifestPath = fixture.writeManifest();
    // Modify working-tree file after commit; committed tree still matches manifest.
    fs.writeFileSync(fixture.appFileAbs, 'export const VERSION = 999;\n', 'utf8');

    const loaded = loadBuildManifest(manifestPath, fixture.dir);
    assert.equal(loaded.sourceSha, fixture.sourceSha.toLowerCase());
    assert.equal(loaded.resolvedCommitSha, fixture.sourceSha.toLowerCase());
    assert.equal(loaded.verifiedAgainstCommitTree, true);
    assert.equal(loaded.inputCount, 1);
  } finally {
    fixture.cleanup();
  }
});

test('loadBuildManifest rejects working-tree tampering spoofed into manifest.files', () => {
  const fixture = createTempRepoFixture();
  try {
    const tampered = Buffer.from('export const VERSION = 999; // tampered\n', 'utf8');
    fs.writeFileSync(fixture.appFileAbs, tampered);

    // Spoofed manifest claims original sourceSha but hashes the tampered working-tree file.
    const manifestPath = fixture.writeManifest({
      files: [
        {
          file: fixture.appFileRel,
          sha256: computeSha256(tampered),
        },
      ],
    });

    assert.throws(
      () => loadBuildManifest(manifestPath, fixture.dir),
      /committed-tree input drift/i,
    );
  } finally {
    fixture.cleanup();
  }
});

test('loadBuildManifest rejects unresolvable or fabricated sourceSha', () => {
  const fixture = createTempRepoFixture();
  try {
    const manifestPath = fixture.writeManifest({
      sourceSha: 'f'.repeat(40),
    });

    assert.throws(
      () => loadBuildManifest(manifestPath, fixture.dir),
      /not a resolvable Git commit/i,
    );
  } finally {
    fixture.cleanup();
  }
});

test('loadBuildManifest rejects incomplete coverage of committed apps/mobile tree', () => {
  const fixture = createTempRepoFixture();
  try {
    // Commit a second file under apps/mobile and omit it from manifest.files.
    const extraRel = 'apps/mobile/src/extra.ts';
    fs.writeFileSync(path.join(fixture.dir, extraRel), 'export const EXTRA = true;\n', 'utf8');
    git(fixture.dir, ['add', extraRel]);
    git(fixture.dir, ['commit', '-m', 'add second app input']);
    const headSha = git(fixture.dir, ['rev-parse', 'HEAD']);

    const manifestPath = fixture.writeManifest({
      sourceSha: headSha,
    });

    assert.throws(
      () => loadBuildManifest(manifestPath, fixture.dir),
      /input coverage is incomplete/i,
    );
  } finally {
    fixture.cleanup();
  }
});
