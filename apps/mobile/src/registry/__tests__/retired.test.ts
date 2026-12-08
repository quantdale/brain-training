import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';

import {
  getPlayableGames,
  RETIRED_GAME_METADATA,
  registerGameDefinitions,
  resolveGameMetadata,
  setRetiredGameMetadataForTests,
  type RetiredGameMetadata,
} from '@/registry/registry';
import type { GameDefinition } from '@/sdk';

const ACTIVE_MEMORY: GameDefinition = {
  id: 'memory',
  name: 'Memory',
  primaryCategory: 'Memory',
  secondaryDomains: ['Attention'],
  sdkVersion: '0.1.0',
  gameVersion: '1.1.0',
  generatorVersion: '1.0.0',
  contentVersion: null,
  hasTutorial: true,
};

const RETIRED_MERGED: RetiredGameMetadata = {
  id: 'memory-sequence-memory',
  name: 'Sequence Memory',
  primaryCategory: 'Memory',
  secondaryDomains: ['Attention'],
  retiredAtVersion: '1.2.0',
  supersededByGameId: 'memory',
};

const RETIRED_STANDALONE: RetiredGameMetadata = {
  id: 'speed-color-match',
  name: 'Color Match',
  primaryCategory: 'Speed',
  retiredAtVersion: '1.2.0',
};

describe('retired game tombstone registry (AT-14)', () => {
  beforeEach(() => {
    registerGameDefinitions([ACTIVE_MEMORY]);
    setRetiredGameMetadataForTests(null);
  });

  afterEach(() => {
    setRetiredGameMetadataForTests(null);
    registerGameDefinitions([]);
  });

  it('exports a frozen append-only RETIRED_GAME_METADATA table', () => {
    expect(Object.isFrozen(RETIRED_GAME_METADATA)).toBe(true);
  });

  it('separates getPlayableGames() from historical resolveGameMetadata()', () => {
    setRetiredGameMetadataForTests({
      [RETIRED_MERGED.id]: RETIRED_MERGED,
      [RETIRED_STANDALONE.id]: RETIRED_STANDALONE,
    });

    // Playable catalog only contains active games.
    const playableIds = getPlayableGames().map((g) => g.id);
    expect(playableIds).toEqual(['memory']);
    expect(playableIds).not.toContain(RETIRED_MERGED.id);
    expect(playableIds).not.toContain(RETIRED_STANDALONE.id);

    // Active games resolve with retired: false and definition attached.
    const active = resolveGameMetadata('memory');
    expect(active).toEqual({
      id: 'memory',
      name: 'Memory',
      primaryCategory: 'Memory',
      secondaryDomains: ['Attention'],
      retired: false,
      definition: expect.objectContaining({ id: 'memory', name: 'Memory' }),
    });

    // Merged retired games preserve name, primary/secondary domains, and successor.
    const merged = resolveGameMetadata(RETIRED_MERGED.id);
    expect(merged).toEqual({
      id: 'memory-sequence-memory',
      name: 'Sequence Memory',
      primaryCategory: 'Memory',
      secondaryDomains: ['Attention'],
      retired: true,
      retiredAtVersion: '1.2.0',
      supersededByGameId: 'memory',
    });
    expect(merged?.definition).toBeUndefined();

    // Standalone retired games resolve without a successor.
    const retired = resolveGameMetadata(RETIRED_STANDALONE.id);
    expect(retired).toEqual({
      id: 'speed-color-match',
      name: 'Color Match',
      primaryCategory: 'Speed',
      secondaryDomains: [],
      retired: true,
      retiredAtVersion: '1.2.0',
      supersededByGameId: undefined,
    });
  });

  it('supports explicit override map without mutating global test state', () => {
    const synthetic = {
      id: 'retired-synthetic-game',
      name: 'Synthetic Retired',
      primaryCategory: 'Memory' as const,
      retiredAtVersion: '2.0.0',
    };
    const resolved = resolveGameMetadata(synthetic.id, {
      [synthetic.id]: synthetic,
    });
    expect(resolved?.name).toBe('Synthetic Retired');
    expect(resolved?.retired).toBe(true);
    expect(resolveGameMetadata(synthetic.id)).toBeUndefined();
  });

  it('prefers active game metadata if an id exists in both active and retired maps', () => {
    const resolved = resolveGameMetadata('memory', {
      memory: {
        id: 'memory',
        name: 'Old Memory',
        primaryCategory: 'Attention',
        retiredAtVersion: '1.0.0',
      },
    });
    expect(resolved?.retired).toBe(false);
    expect(resolved?.name).toBe('Memory');
    expect(resolved?.primaryCategory).toBe('Memory');
  });

  it('returns undefined for completely unknown game ids', () => {
    expect(resolveGameMetadata('nonexistent-game-id')).toBeUndefined();
  });
});
