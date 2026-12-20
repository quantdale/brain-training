import { describe, expect, it } from '@jest/globals';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

interface CatalogScreenEntry {
  readonly screenFile: string;
  readonly isStudio: boolean;
}

/**
 * Every catalog game owns its mechanics but shares the same async persistence
 * hazard: a late result from session A must not dispatch into restarted
 * session B. Keep this as a source-level tripwire so a future game migration
 * cannot silently omit the shared identity guard.
 */
describe('catalog session lifecycle guard', () => {
  const catalogScreens = (): CatalogScreenEntry[] => {
    const gamesDir = resolve(__dirname, '../../../games');
    return readdirSync(gamesDir)
      .map((gameId) => ({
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
  };

  it('guards every game screen persistence callback by the current session id', () => {
    const entries = catalogScreens();
    expect(entries.length).toBeGreaterThanOrEqual(35);
    for (const { screenFile, isStudio } of entries) {
      const source = readFileSync(screenFile, 'utf8');
      if (isStudio) {
        expect(source).toMatch(/session\.isCurrentSession\([A-Za-z0-9_.]+\)/);
      } else {
        expect(source).toContain('session.isCurrentSession(record.id)');
      }
    }
  });

  it('forwards each session-owned sessionId to its GameHost', () => {
    const entries = catalogScreens();
    expect(entries.length).toBeGreaterThanOrEqual(35);
    for (const { screenFile, isStudio } of entries) {
      const source = readFileSync(screenFile, 'utf8');
      if (isStudio) {
        expect(source).toMatch(
          /<GameHost\s+gameId=\{GAME_ID\}\s+sessionId=\{(?:state\.)?sessionId\}/,
        );
      } else {
        expect(source).toMatch(
          /<GameHost\s+gameId=\{GAME_ID\}\s+sessionId=\{state\.sessionId\}/,
        );
      }
    }
  });
});
