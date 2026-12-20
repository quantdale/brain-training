import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const { validateTaskOwnership, globOverlap } = require('./validate-task-ownership.cjs');

const governance = JSON.parse(
  fs.readFileSync(path.join(REPO_ROOT, '.agent', 'GOVERNANCE.json'), 'utf8'),
);
const boundCampaign = governance.activeCampaign ?? governance.lastCampaign;

const shippedConfig = JSON.parse(
  fs.readFileSync(path.join(REPO_ROOT, '.agent', 'task-ownership.json'), 'utf8'),
);

test('rejects packet whose coderWriteSurfaces matches a top-level prohibitedSurface', () => {
  const res = validateTaskOwnership({
    change: boundCampaign,
    orchestratorOnlySurfaces: [],
    generatedFilePatterns: [],
    prohibitedSurfaces: ['apps/mobile/src/db/schema.ts', 'apps/mobile/src/rating/**'],
    parallelPackets: [
      {
        id: 'pkt-db',
        coderWriteSurfaces: ['apps/mobile/src/db/schema.ts'],
        validation: 'npm run typecheck',
      },
      {
        id: 'pkt-rating',
        coderWriteSurfaces: ['apps/mobile/src/rating/elo.ts'],
        validation: 'npm run typecheck',
      },
    ],
  });

  assert.equal(res.valid, false);
  assert.ok(
    res.errors.some(
      (e) => e.includes('pkt-db') && e.includes('prohibited surface') && e.includes('apps/mobile/src/db/schema.ts'),
    ),
    `expected pkt-db prohibited error, got: ${JSON.stringify(res.errors)}`,
  );
  assert.ok(
    res.errors.some(
      (e) => e.includes('pkt-rating') && e.includes('prohibited surface') && e.includes('apps/mobile/src/rating/**'),
    ),
    `expected pkt-rating prohibited error, got: ${JSON.stringify(res.errors)}`,
  );
});

test('rejects broad or nested glob overlapping top-level prohibitedSurfaces', () => {
  const res = validateTaskOwnership({
    change: boundCampaign,
    orchestratorOnlySurfaces: [],
    generatedFilePatterns: [],
    prohibitedSurfaces: ['apps/mobile/src/db/schema.ts', 'apps/mobile/src/rating/**'],
    parallelPackets: [
      {
        id: 'pkt-broad',
        coderWriteSurfaces: ['apps/mobile/src/db/**'],
        validation: 'npm run typecheck',
      },
      {
        id: 'pkt-nested-glob',
        coderWriteSurfaces: ['apps/mobile/src/rating/sub/*.ts'],
        validation: 'npm run typecheck',
      },
    ],
  });

  assert.equal(res.valid, false);
  assert.ok(
    res.errors.some(
      (e) => e.includes('pkt-broad') && e.includes('apps/mobile/src/db/schema.ts'),
    ),
    `expected pkt-broad error, got: ${JSON.stringify(res.errors)}`,
  );
  assert.ok(
    res.errors.some(
      (e) => e.includes('pkt-nested-glob') && e.includes('apps/mobile/src/rating/**'),
    ),
    `expected pkt-nested-glob error, got: ${JSON.stringify(res.errors)}`,
  );
});

test('rejects packet whose coderWriteSurfaces overlaps its own packet-level prohibitedSurfaces', () => {
  const res = validateTaskOwnership({
    change: boundCampaign,
    orchestratorOnlySurfaces: [],
    generatedFilePatterns: [],
    prohibitedSurfaces: [],
    parallelPackets: [
      {
        id: 'pkt-self-prohibited',
        coderWriteSurfaces: ['apps/mobile/src/games/foo/engine.ts'],
        prohibitedSurfaces: ['apps/mobile/src/games/foo/**'],
        validation: 'npm run typecheck',
      },
    ],
  });

  assert.equal(res.valid, false);
  assert.ok(
    res.errors.some(
      (e) =>
        e.includes('pkt-self-prohibited') &&
        e.includes('packet-prohibited surface') &&
        e.includes('apps/mobile/src/games/foo/**'),
    ),
    `expected packet-prohibited error, got: ${JSON.stringify(res.errors)}`,
  );
});

test('accepts disjoint packets that do not overlap top-level or per-packet prohibitedSurfaces', () => {
  const res = validateTaskOwnership({
    change: boundCampaign,
    orchestratorOnlySurfaces: [],
    generatedFilePatterns: [],
    prohibitedSurfaces: ['apps/mobile/src/db/schema.ts', 'apps/mobile/src/rating/**'],
    parallelPackets: [
      {
        id: 'pkt-safe',
        coderWriteSurfaces: ['apps/mobile/src/games/attention-flanker-arrows/**'],
        prohibitedSurfaces: ['apps/mobile/src/games/math-deal-hunter/**'],
        validation: 'npm run typecheck',
      },
    ],
  });

  assert.equal(res.valid, true, `unexpected errors: ${JSON.stringify(res.errors)}`);
});

test('globOverlap distinguishes recursive parent vs single-level wildcard correctly', () => {
  assert.equal(globOverlap('apps/mobile/src/rating/**', 'apps/mobile/src/rating/sub/*.ts'), true);
  assert.equal(globOverlap('apps/mobile/src/rating/*.ts', 'apps/mobile/src/rating/sub/**'), false);
});

test('shipped .agent/task-ownership.json passes and protects brio, cover artwork, and generated specs', () => {
  const shippedResult = validateTaskOwnership(shippedConfig);
  assert.equal(shippedResult.valid, true, `shipped config errors: ${JSON.stringify(shippedResult.errors)}`);

  const guardedPaths = [
    'apps/mobile/src/brio/theme.ts',
    'apps/mobile/src/components/discovery/game-cover-artwork.generated.ts',
    'apps/mobile/assets/game-covers/attention-flanker-arrows.png',
    'openspec/specs/catalog/spec.md',
  ];

  for (const guarded of guardedPaths) {
    const res = validateTaskOwnership({
      ...shippedConfig,
      parallelPackets: [
        {
          id: 'probe-guarded',
          coderWriteSurfaces: [guarded],
          validation: 'npm run typecheck',
        },
      ],
    });
    assert.equal(res.valid, false, `expected '${guarded}' to be rejected by shipped protection rules`);
  }
});

test('CLI validates shipped config independently of caller CWD', () => {
  const scriptPath = path.join(REPO_ROOT, 'scripts', 'validate-task-ownership.cjs');
  const result = spawnSync(process.execPath, [scriptPath], {
    cwd: os.tmpdir(),
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, `expected exit 0 from tmpdir, got ${result.status}: ${result.stderr}`);
  assert.match(result.stdout, /Task-ownership validation passed/);
});
