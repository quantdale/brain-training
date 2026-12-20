import { describe, expect, it } from '@jest/globals';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const repoRoot = path.resolve(__dirname, '../../../../..');
const mobileRoot = path.join(repoRoot, 'apps/mobile');
const script = path.join(repoRoot, 'scripts/validate-affected.mjs');

type AreaMatch = { impact: string; name: string; checks: string[] };
type PlanJson = { areas: AreaMatch[]; unmatched: string[] };

function runStrict(paths: string[], cwd = repoRoot) {
  const r = spawnSync(process.execPath, [script, '--strict', '--json', ...paths], { cwd, encoding: 'utf8' });
  const json = r.stdout ? (JSON.parse(r.stdout) as PlanJson) : null;
  return { status: r.status ?? 1, json, stdout: r.stdout, stderr: r.stderr };
}

describe('validate-affected strict mapping (3.5)', () => {
  it('maps workout paths to checks', () => {
    const r = runStrict(['apps/mobile/src/workout/today.ts']);
    expect(r.status).toBe(0);
    expect(r.json?.unmatched).toEqual([]);
    expect(r.json?.areas.some((m) => m.impact === 'workout')).toBe(true);
  });
  it('maps personalization/mastery/spotlight paths', () => {
    const r = runStrict(['apps/mobile/src/personalization/signals.ts', 'apps/mobile/src/mastery/engine.ts', 'apps/mobile/src/spotlight/spotlight.ts']);
    expect(r.status).toBe(0);
    expect(r.json?.unmatched).toEqual([]);
  });
  it('maps sync/data-portability paths', () => {
    const r = runStrict(['apps/mobile/src/sync/engine.ts', 'apps/mobile/src/data-portability/apply.ts']);
    expect(r.status).toBe(0);
    expect(r.json?.unmatched).toEqual([]);
  });
  it('maps content/registry/provenance paths', () => {
    const r = runStrict(['apps/mobile/src/content/registry.ts', 'scripts/generate-game-registry.mjs']);
    expect(r.status).toBe(0);
    expect(r.json?.unmatched).toEqual([]);
  });
  it('maps OpenSpec/governance paths', () => {
    const r = runStrict(['openspec/changes/015-governance-depth-convergence/tasks.md', '.agent/STATE.md']);
    expect(r.status).toBe(0);
    expect(r.json?.unmatched).toEqual([]);
  });
  it('still maps game modules and does not require full catalog for localized content edit (risk-based)', () => {
    const r = runStrict(['apps/mobile/src/games/language-word-chain/content.ts']);
    expect(r.status).toBe(0);
    // Localized content edit must map to game/content checks, not demand full 42-game certify
    const impacts = r.json?.areas.map((m) => m.impact) ?? [];
    expect(impacts).toEqual(expect.arrayContaining([expect.stringMatching(/game module|content/)]));
  });
  it('covers every top-level entry under apps/mobile/src/ and apps/mobile/src/components/', () => {
    const srcDir = path.join(mobileRoot, 'src');
    const srcEntries = fs.readdirSync(srcDir, { withFileTypes: true }).flatMap((entry) => {
      const rel = `apps/mobile/src/${entry.name}`;
      return entry.isDirectory() ? [rel, `${rel}/index.ts`] : [rel];
    });
    const compDir = path.join(srcDir, 'components');
    const compEntries = fs.readdirSync(compDir, { withFileTypes: true }).map((entry) =>
      entry.isDirectory() ? `apps/mobile/src/components/${entry.name}/index.ts` : `apps/mobile/src/components/${entry.name}`,
    );
    const r = runStrict([...srcEntries, ...compEntries]);
    expect(r.status).toBe(0);
    expect(r.json?.unmatched).toEqual([]);
  });
  it('maps Brio shell, artwork/world/audio assets, and scripts', () => {
    const r = runStrict([
      'apps/mobile/src/brio/screens/today-screen.tsx',
      'scripts/artwork/generate-covers.mjs',
      'scripts/audio/generate-sfx.mjs',
      'apps/mobile/assets/world/realm-memory.jpg',
      'apps/mobile/assets/game-covers/memory-grid-recall.png',
    ]);
    expect(r.status).toBe(0);
    expect(r.json?.unmatched).toEqual([]);
    const impacts = r.json?.areas.map((m) => m.impact) ?? [];
    expect(impacts).toContain('Brio shell and world surfaces');
    expect(impacts).toContain('artwork/covers/world/audio assets');
  });
  it('runs --check-sync identically from repo root and apps/mobile', () => {
    const fromRoot = spawnSync(process.execPath, [script, '--check-sync'], { cwd: repoRoot, encoding: 'utf8' });
    const fromMobile = spawnSync(process.execPath, [script, '--check-sync'], { cwd: mobileRoot, encoding: 'utf8' });
    expect(fromRoot.status).toBe(0);
    expect(fromMobile.status).toBe(0);
    expect(fromMobile.stdout).toBe(fromRoot.stdout);
  });
});
