// Jest globals imported explicitly (repo has no @types/jest).
import { beforeEach, describe, expect, it } from '@jest/globals';
import { clearSeenIds } from '@/sdk/seen-items';

import {
  CATEGORY_LIBRARY,
  CONNECTIONS_ADAPTIVE_PROFILES,
  CONNECTIONS_ADAPTIVE_START_LEVEL,
  CONTENT_VERSION,
  GAME_ID,
  GAME_VERSION,
  GENERATOR_VERSION,
  GROUP_SIZE,
  adaptiveLevelFromRating,
  buildConnectionsBoard,
  computeAdaptiveConnectionsChallengeRating,
  computeSessionScore,
  evaluateSubmission,
  markConnectionsCategoriesSeen,
  nextAdaptiveConnectionsLevel,
  type CategoryTier,
} from '../engine';
import gameJson from '../game.json';

describe('Fourfold Links category library invariants', () => {
  it('ships >= 160 unique categories with >= 40 per tier across T0, T1, T2, T3', () => {
    expect(CATEGORY_LIBRARY.length).toBeGreaterThanOrEqual(160);

    for (const tier of [0, 1, 2, 3] as const) {
      const tierCount = CATEGORY_LIBRARY.filter((c) => c.tier === tier).length;
      expect(tierCount).toBeGreaterThanOrEqual(40);
    }
  });

  it('enforces unique IDs, unique titles, and 4 unique uppercase words per category', () => {
    const ids = new Set<string>();
    const titles = new Set<string>();

    for (const cat of CATEGORY_LIBRARY) {
      expect(ids.has(cat.id)).toBe(false);
      ids.add(cat.id);

      const normalizedTitle = cat.title.trim().toUpperCase();
      expect(normalizedTitle.length).toBeGreaterThan(2);
      expect(titles.has(normalizedTitle)).toBe(false);
      titles.add(normalizedTitle);

      expect(cat.words).toHaveLength(GROUP_SIZE);
      const wordSet = new Set<string>();
      for (const word of cat.words) {
        expect(word).toMatch(/^[A-Z]{2,8}$/);
        expect(wordSet.has(word)).toBe(false);
        wordSet.add(word);
      }
    }
  });

  it('fixes misfiled tiers and removes weak legacy categories', () => {
    const cardSuits = CATEGORY_LIBRARY.find((c) => c.title === 'PLAYING CARD SUITS');
    expect(cardSuits).toBeDefined();
    expect(cardSuits?.tier).toBe(0);

    expect(CATEGORY_LIBRARY.find((c) => c.id === 't2-card-suits')).toBeUndefined();
    expect(CATEGORY_LIBRARY.find((c) => c.id === 't3-oon')).toBeUndefined();
    expect(CATEGORY_LIBRARY.find((c) => c.id === 't3-calendar')).toBeUndefined();
  });

  it('keeps engine version constants synchronized with game.json', () => {
    expect(GAME_ID).toBe(gameJson.id);
    expect(GAME_VERSION).toBe(gameJson.gameVersion);
    expect(GENERATOR_VERSION).toBe(gameJson.generatorVersion);
    expect(CONTENT_VERSION).toBe(gameJson.contentVersion);
  });
});

describe('Fourfold Links board generation across 50 seeds', () => {
  beforeEach(() => {
    clearSeenIds(GAME_ID);
  });

  it('builds 16-word boards with zero cross-category word collisions across 50 seeds', () => {
    for (const difficulty of ['normal', 'hard', 'expert', 'adaptive'] as const) {
      for (let i = 0; i < 50; i += 1) {
        const board = buildConnectionsBoard(
          `seed-${difficulty}-${i}`,
          difficulty,
          CONNECTIONS_ADAPTIVE_START_LEVEL,
          [],
        );

        expect(board.groups).toHaveLength(4);
        expect(board.tiles).toHaveLength(16);

        const groupIds = new Set(board.groups.map((g) => g.id));
        expect(groupIds.size).toBe(4);

        const words = new Set(board.tiles.map((t) => t.word.toUpperCase()));
        expect(words.size).toBe(16);

        const tileIds = new Set(board.tiles.map((t) => t.id));
        expect(tileIds.size).toBe(16);
      }
    }
  });

  it('never pairs two same-theme categories on Easy boards across 50 seeds', () => {
    const themeById = new Map(CATEGORY_LIBRARY.map((c) => [c.id, c.theme] as const));

    for (let i = 0; i < 50; i += 1) {
      const board = buildConnectionsBoard(`easy-seed-${i}`, 'easy', 0, []);
      expect(board.groups).toHaveLength(3);
      expect(board.tiles).toHaveLength(12);

      const words = new Set(board.tiles.map((t) => t.word.toUpperCase()));
      expect(words.size).toBe(12);

      const themes = board.groups.map((g) => themeById.get(g.id));
      expect(new Set(themes).size).toBe(3);
    }
  });

  it('evaluates solved, one-away, duplicate, wrong, and incomplete submissions accurately', () => {
    const board = buildConnectionsBoard('eval-seed', 'normal', 2, []);
    const group0 = board.groups[0];
    const group1 = board.groups[1];

    expect(evaluateSubmission(board, [], group0.tileIds.slice(0, 3), [])).toEqual({
      kind: 'incomplete',
    });

    const solved = evaluateSubmission(board, [], group0.tileIds, []);
    expect(solved.kind).toBe('solved');

    const oneAwaySelection = [...group0.tileIds.slice(0, 3), group1.tileIds[0]];
    const oneAway = evaluateSubmission(board, [], oneAwaySelection, []);
    expect(oneAway.kind).toBe('one-away');

    if (oneAway.kind === 'one-away') {
      const duplicate = evaluateSubmission(board, [], oneAwaySelection, [oneAway.combinationKey]);
      expect(duplicate.kind).toBe('duplicate');
    }

    const wrongSelection = [
      board.groups[0].tileIds[0],
      board.groups[1].tileIds[0],
      board.groups[2].tileIds[0],
      board.groups[3].tileIds[0],
    ];
    expect(evaluateSubmission(board, [], wrongSelection, []).kind).toBe('wrong');
  });
});

describe('Fourfold Links adaptive ladder & LRU anti-repeat behavior', () => {
  beforeEach(() => {
    clearSeenIds(GAME_ID);
  });

  it('steps the adaptive ladder smoothly and computes bounded challenge ratings', () => {
    expect(adaptiveLevelFromRating(undefined)).toBe(CONNECTIONS_ADAPTIVE_START_LEVEL);
    expect(adaptiveLevelFromRating(0)).toBe(0);
    expect(adaptiveLevelFromRating(1)).toBe(CONNECTIONS_ADAPTIVE_PROFILES.length - 1);

    // Clean win steps up
    expect(
      nextAdaptiveConnectionsLevel(2, {
        won: true,
        mistakesUsed: 1,
        maxMistakes: 4,
        groupsSolved: 4,
        totalGroups: 4,
      }),
    ).toBe(3);

    // Loss steps down
    expect(
      nextAdaptiveConnectionsLevel(2, {
        won: false,
        mistakesUsed: 4,
        maxMistakes: 4,
        groupsSolved: 2,
        totalGroups: 4,
      }),
    ).toBe(1);

    // Scrappy win (2+ mistakes) holds steady
    expect(
      nextAdaptiveConnectionsLevel(2, {
        won: true,
        mistakesUsed: 3,
        maxMistakes: 4,
        groupsSolved: 4,
        totalGroups: 4,
      }),
    ).toBe(2);

    const board = buildConnectionsBoard('rating-seed', 'adaptive', 3, []);
    const rating = computeAdaptiveConnectionsChallengeRating({
      adaptiveLevel: 3,
      board,
      solvedGroups: board.groups,
      mistakesRemaining: 4,
      maxMistakes: 4,
      lifelineGranted: false,
    });
    expect(rating).toBeGreaterThan(0.5);
    expect(rating).toBeLessThanOrEqual(1);

    const score = computeSessionScore({
      solvedGroups: board.groups,
      totalGroups: board.groups.length,
      mistakesRemaining: 4,
      maxMistakes: 4,
    });
    expect(score.perfectBoard).toBe(true);
    expect(score.normalizedResult).toBe(1);
  });

  it('draws zero repeated categories across 10 consecutive Normal boards (40 categories)', () => {
    const seenCategories = new Set<string>();
    const tierCounts: Record<CategoryTier, number> = { 0: 0, 1: 0, 2: 0, 3: 0 };

    for (let run = 0; run < 10; run += 1) {
      const board = buildConnectionsBoard(`daily-board-${run}`, 'normal');
      expect(board.groups).toHaveLength(4);
      for (const group of board.groups) {
        expect(seenCategories.has(group.id)).toBe(false);
        seenCategories.add(group.id);
        tierCounts[group.tier] += 1;
      }
      markConnectionsCategoriesSeen(board.groups.map((g) => g.id));
    }

    expect(seenCategories.size).toBe(40);
    expect(tierCounts).toEqual({ 0: 10, 1: 10, 2: 10, 3: 10 });
  });
});
