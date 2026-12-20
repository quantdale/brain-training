import { describe, expect, it } from '@jest/globals';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

interface CatalogScreenEntry {
  readonly gameId: string;
  readonly screenFile: string;
  readonly isStudio: boolean;
}

function loadCatalogScreens(): CatalogScreenEntry[] {
  const gamesDir = resolve(__dirname, '../../../games');
  return readdirSync(gamesDir)
    .map((gameId) => ({
      gameId,
      screenFile: resolve(gamesDir, gameId, 'screen.tsx'),
      isStudio: existsSync(resolve(gamesDir, gameId, 'engine.ts')),
    }))
    .filter(({ screenFile }) => {
      try {
        return readFileSync(screenFile, 'utf8').length > 0;
      } catch {
        return false;
      }
    });
}

/**
 * Adaptive contract 006r: the record's structured difficulty must carry the
 * final computed challenge rating, so the rating pipeline never reads the SDK
 * adaptive baseline (0.5). Keep this as a source-level tripwire so a future
 * game migration cannot silently omit the final rating.
 */
describe('catalog adaptive challenge rating wiring', () => {
  it('passes the computed challenge rating into every session persistence call', () => {
    const entries = loadCatalogScreens();
    expect(entries.length).toBeGreaterThanOrEqual(35);

    // Classic games persist via buildSessionRecord({ difficulty: { ...state.profile, challengeRating } }).
    const adaptiveDifficulty =
      /difficulty:\s*\{\s*\.\.\.state\.profile,\s*challengeRating\b/;
    // Studio games persist via persistStudioGameSession({ ..., challengeRating: ... }).
    const studioChallengeRating = /persistStudioGameSession\([\s\S]*?\bchallengeRating\b/;

    const studioPersistSource = readFileSync(resolve(__dirname, '../studio-persist.ts'), 'utf8');
    expect(studioPersistSource).toContain('challengeRating: input.challengeRating');

    for (const { screenFile, isStudio } of entries) {
      const source = readFileSync(screenFile, 'utf8');
      if (isStudio) {
        expect(source).toMatch(studioChallengeRating);
      } else {
        expect(source).toMatch(adaptiveDifficulty);
      }
    }
  });

  it('passes the authoritative reward outcome into every GameResults', () => {
    const entries = loadCatalogScreens();
    expect(entries.length).toBeGreaterThanOrEqual(35);

    // Campaign 023: the reward moment only appears when the results view is
    // given the authoritative XP/coin outcome, so every game screen must wire
    // the prop from persisted state.
    const classicRewardProp =
      /reward=\{\{\s*xp:\s*state\.authoritativeXp \?\? state\.xp,\s*coins:\s*state\.authoritativeCurrency \?\? 0,\s*\}\}/;
    const studioRewardProp = /<\s*GameResults\b[\s\S]*?\breward=\{/;

    for (const { screenFile, isStudio } of entries) {
      const source = readFileSync(screenFile, 'utf8');
      if (isStudio) {
        expect(source).toMatch(studioRewardProp);
        expect(source).toContain('outcome.xp');
        expect(source).toContain('outcome.coins');
      } else {
        expect(source).toMatch(classicRewardProp);
      }
    }
  });
});
