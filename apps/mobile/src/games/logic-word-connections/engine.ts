/**
 * Fourfold Links — pure puzzle engine, curated category library,
 * deterministic board assembly with seen-item LRU anti-repeat, submission
 * evaluation, and scoring.
 *
 * Inspired by NYT Connections: 168 curated, unambiguous 4-word semantic
 * categories organized into 4 difficulty tiers (Straightforward, Medium,
 * Tricky, Wordplay). Board assembly enforces zero duplicate words on any
 * board, avoids same-theme collisions on Easy boards, and prioritizes unseen
 * categories via the shared seen-item LRU deck before recycling oldest-seen
 * categories.
 */
import { createRng, type DifficultyLevel } from '@/sdk';
import { getSeenIds, markSeenIds, orderUnseenFirst } from '@/sdk/seen-items';

import {
  CATEGORY_LIBRARY,
  type CategoryDefinition,
  type CategoryTheme,
  type CategoryTier,
} from './content';

export { CATEGORY_LIBRARY };
export type { CategoryDefinition, CategoryTheme, CategoryTier };

export const GAME_ID = 'logic-word-connections';
export const GAME_VERSION = '1.2.0';
export const GENERATOR_VERSION = '1.2.0';
export const CONTENT_VERSION = '2.0.0';
export { SCORING_VERSION } from './versions';
export const GROUP_SIZE = 4;

export interface DifficultyConfig {
  readonly level: DifficultyLevel;
  readonly label: string;
  readonly groupCount: number;
  readonly maxMistakes: number;
  readonly tierPlan: readonly CategoryTier[];
}

export interface BoardTile {
  readonly id: string;
  readonly word: string;
  readonly groupId: string;
  readonly tier: CategoryTier;
}

export interface BoardGroup {
  readonly id: string;
  readonly title: string;
  readonly tier: CategoryTier;
  readonly words: readonly [string, string, string, string];
  readonly tileIds: readonly [string, string, string, string];
}

export interface ConnectionsBoard {
  readonly seed: string;
  readonly difficulty: DifficultyLevel;
  readonly groups: readonly BoardGroup[];
  readonly tiles: readonly BoardTile[];
  readonly maxMistakes: number;
  readonly adaptiveLevel?: number;
}

export interface AdaptiveConnectionsProfile {
  readonly level: number;
  readonly groupCount: number;
  readonly maxMistakes: number;
  readonly tierPlan: readonly CategoryTier[];
  readonly challengeRating: number;
}

export const CONNECTIONS_ADAPTIVE_START_LEVEL = 2;

/**
 * 5-step adaptive category-tier & mistake-budget ladder for Fourfold Links.
 * Distinct from fixed `normal` ([0,1,2,3], 4 mistakes) and adapts smoothly
 * from supportive 5-mistake boards up to tight 3-mistake Wordplay boards.
 */
export const CONNECTIONS_ADAPTIVE_PROFILES: readonly AdaptiveConnectionsProfile[] = Object.freeze([
  { level: 0, groupCount: 4, maxMistakes: 5, tierPlan: [0, 0, 1, 1], challengeRating: 0.22 },
  { level: 1, groupCount: 4, maxMistakes: 5, tierPlan: [0, 1, 1, 2], challengeRating: 0.38 },
  { level: 2, groupCount: 4, maxMistakes: 4, tierPlan: [0, 1, 2, 2], challengeRating: 0.54 },
  { level: 3, groupCount: 4, maxMistakes: 4, tierPlan: [1, 2, 2, 3], challengeRating: 0.74 },
  { level: 4, groupCount: 4, maxMistakes: 3, tierPlan: [2, 2, 3, 3], challengeRating: 0.94 },
]);

export function getAdaptiveConnectionsProfile(level: number): AdaptiveConnectionsProfile {
  const clamped = Math.max(
    0,
    Math.min(CONNECTIONS_ADAPTIVE_PROFILES.length - 1, Math.round(level)),
  );
  return CONNECTIONS_ADAPTIVE_PROFILES[clamped];
}

export function adaptiveLevelFromRating(rating: number | undefined): number {
  if (rating === undefined || !Number.isFinite(rating)) {
    return CONNECTIONS_ADAPTIVE_START_LEVEL;
  }
  const clamped = Math.max(0, Math.min(1, rating));
  return Math.round(clamped * (CONNECTIONS_ADAPTIVE_PROFILES.length - 1));
}

export function nextAdaptiveConnectionsLevel(
  currentLevel: number,
  params: {
    readonly won: boolean;
    readonly mistakesUsed: number;
    readonly maxMistakes: number;
    readonly groupsSolved: number;
    readonly totalGroups: number;
  },
): number {
  const clamped = Math.max(
    0,
    Math.min(CONNECTIONS_ADAPTIVE_PROFILES.length - 1, Math.round(currentLevel)),
  );
  if (params.won && params.mistakesUsed <= 1) {
    return Math.min(CONNECTIONS_ADAPTIVE_PROFILES.length - 1, clamped + 1);
  }
  if (!params.won || params.groupsSolved < Math.max(1, params.totalGroups - 1)) {
    return Math.max(0, clamped - 1);
  }
  return clamped;
}

export function computeAdaptiveConnectionsChallengeRating(params: {
  readonly adaptiveLevel: number;
  readonly board: ConnectionsBoard;
  readonly solvedGroups: readonly BoardGroup[];
  readonly mistakesRemaining: number;
  readonly maxMistakes: number;
  readonly lifelineGranted: boolean;
}): number {
  const profile = getAdaptiveConnectionsProfile(params.adaptiveLevel);
  const avgTierNorm =
    params.board.groups.length > 0
      ? params.board.groups.reduce((sum, g) => sum + g.tier, 0) /
        (params.board.groups.length * 3)
      : 0.5;
  const totalGroups = Math.max(1, params.board.groups.length);
  const won = params.solvedGroups.length >= totalGroups;
  const mistakesUsed = Math.max(0, params.maxMistakes - params.mistakesRemaining);
  const performanceDelta = won
    ? mistakesUsed === 0
      ? 0.08
      : mistakesUsed === 1
        ? 0.04
        : 0
    : -0.08;
  const lifelinePenalty = params.lifelineGranted ? -0.06 : 0;
  const blended =
    profile.challengeRating * 0.65 +
    avgTierNorm * 0.35 +
    performanceDelta +
    lifelinePenalty;
  return Math.max(0.15, Math.min(1, Math.round(blended * 1000) / 1000));
}

export type SubmissionOutcome =
  | { readonly kind: 'incomplete' }
  | { readonly kind: 'duplicate'; readonly combinationKey: string }
  | { readonly kind: 'solved'; readonly group: BoardGroup; readonly combinationKey: string }
  | { readonly kind: 'one-away'; readonly combinationKey: string; readonly matchingGroupId: string }
  | { readonly kind: 'wrong'; readonly combinationKey: string };

export interface SessionScoreSummary {
  readonly scorePoints: number;
  readonly normalizedResult: number;
  readonly perfectBoard: boolean;
}

export const TIER_LABELS: Readonly<Record<CategoryTier, string>> = {
  0: 'Straightforward',
  1: 'Medium',
  2: 'Tricky',
  3: 'Wordplay',
};

/** Record drawn category IDs in the shared LRU deck so subsequent runs stay fresh. */
export function markConnectionsCategoriesSeen(
  categoryIds: readonly string[],
): readonly string[] {
  return markSeenIds(GAME_ID, categoryIds, CATEGORY_LIBRARY.length);
}

export function difficultyConfigFor(
  difficulty: DifficultyLevel,
  adaptiveLevel: number = CONNECTIONS_ADAPTIVE_START_LEVEL,
): DifficultyConfig {
  switch (difficulty) {
    case 'easy':
      return {
        level: 'easy',
        label: 'Easy',
        groupCount: 3,
        maxMistakes: 5,
        tierPlan: [0, 0, 1],
      };
    case 'hard':
      return {
        level: 'hard',
        label: 'Hard',
        groupCount: 4,
        maxMistakes: 4,
        tierPlan: [1, 2, 2, 3],
      };
    case 'expert':
      return {
        level: 'expert',
        label: 'Expert',
        groupCount: 4,
        maxMistakes: 3,
        tierPlan: [2, 2, 3, 3],
      };
    case 'adaptive': {
      const profile = getAdaptiveConnectionsProfile(adaptiveLevel);
      return {
        level: 'adaptive',
        label: 'Adaptive',
        groupCount: profile.groupCount,
        maxMistakes: profile.maxMistakes,
        tierPlan: profile.tierPlan,
      };
    }
    case 'normal':
    default:
      return {
        level: 'normal',
        label: 'Normal',
        groupCount: 4,
        maxMistakes: 4,
        tierPlan: [0, 1, 2, 3],
      };
  }
}

function hasAnyPreGroupedRow(tiles: readonly BoardTile[]): boolean {
  for (let rowStart = 0; rowStart + GROUP_SIZE <= tiles.length; rowStart += GROUP_SIZE) {
    const firstGroupId = tiles[rowStart].groupId;
    let allSame = true;
    for (let offset = 1; offset < GROUP_SIZE; offset += 1) {
      if (tiles[rowStart + offset].groupId !== firstGroupId) {
        allSame = false;
        break;
      }
    }
    if (allSame) return true;
  }
  return false;
}

/**
 * Assemble a deterministic, collision-free Connections board from
 * `(seed, difficulty, adaptiveLevel, seenIds)`.
 *
 * Guarantees:
 * - Zero duplicate words across the assembled board.
 * - Zero same-theme category collisions on Easy (and preferred distinct themes
 *   across all difficulties).
 * - Unseen categories are drawn first (via the shared LRU deck) before
 *   recycling oldest-seen categories.
 * - No trivial pre-grouped rows in the initial tile layout.
 */
export function buildConnectionsBoard(
  seed: string,
  difficulty: DifficultyLevel,
  adaptiveLevel: number = CONNECTIONS_ADAPTIVE_START_LEVEL,
  seenIds: readonly string[] = getSeenIds(GAME_ID),
): ConnectionsBoard {
  const config = difficultyConfigFor(difficulty, adaptiveLevel);
  const resolvedAdaptiveLevel =
    difficulty === 'adaptive' ? getAdaptiveConnectionsProfile(adaptiveLevel).level : undefined;
  const rng = createRng(
    `${seed}::${difficulty}${resolvedAdaptiveLevel !== undefined ? `::lvl${resolvedAdaptiveLevel}` : ''}::${GENERATOR_VERSION}`,
  );

  const chosen: CategoryDefinition[] = [];
  const usedCategoryIds = new Set<string>();
  const usedWords = new Set<string>();
  const usedThemes = new Set<CategoryTheme>();
  const enforceDistinctThemes =
    difficulty === 'easy' || (difficulty === 'adaptive' && resolvedAdaptiveLevel === 0);

  const canUseCategory = (cat: CategoryDefinition, requireDistinctTheme: boolean): boolean => {
    if (usedCategoryIds.has(cat.id)) return false;
    if (requireDistinctTheme && usedThemes.has(cat.theme)) return false;
    for (const word of cat.words) {
      if (usedWords.has(word.toUpperCase())) return false;
    }
    return true;
  };

  const acceptCategory = (cat: CategoryDefinition): void => {
    chosen.push(cat);
    usedCategoryIds.add(cat.id);
    usedThemes.add(cat.theme);
    for (const word of cat.words) {
      usedWords.add(word.toUpperCase());
    }
  };

  for (let slot = 0; slot < config.groupCount; slot += 1) {
    const targetTier = config.tierPlan[slot] ?? 0;
    const tierPool = CATEGORY_LIBRARY.filter((c) => c.tier === targetTier);
    const orderedTier = orderUnseenFirst(tierPool, seenIds, rng.fork(`tier-${slot}-${targetTier}`));

    // Prefer distinct themes first (and enforce strictly on Easy / Adaptive L0).
    const distinctThemePick = orderedTier.find((c) => canUseCategory(c, true));
    if (distinctThemePick) {
      acceptCategory(distinctThemePick);
      continue;
    }

    if (!enforceDistinctThemes) {
      const anyThemePick = orderedTier.find((c) => canUseCategory(c, false));
      if (anyThemePick) {
        acceptCategory(anyThemePick);
        continue;
      }
    }

    // Fallback across any remaining non-overlapping category if a tier pool is exhausted.
    const orderedFallback = orderUnseenFirst(CATEGORY_LIBRARY, seenIds, rng.fork(`fallback-${slot}`));
    const fallbackDistinct = orderedFallback.find((c) => canUseCategory(c, true));
    if (fallbackDistinct) {
      acceptCategory(fallbackDistinct);
      continue;
    }
    const fallbackAny = orderedFallback.find((c) => canUseCategory(c, false));
    if (fallbackAny) {
      acceptCategory(fallbackAny);
    }
  }

  // Sort groups by tier ascending so revealed banners progress smoothly from Gold → Amethyst.
  chosen.sort((a, b) => a.tier - b.tier);

  const groups: BoardGroup[] = chosen.map((cat) => {
    const tileIds = cat.words.map((word) => `${cat.id}::${word}`) as [
      string,
      string,
      string,
      string,
    ];
    return {
      id: cat.id,
      title: cat.title,
      tier: cat.tier,
      words: cat.words,
      tileIds,
    };
  });

  const rawTiles: BoardTile[] = [];
  for (const group of groups) {
    for (let i = 0; i < GROUP_SIZE; i += 1) {
      rawTiles.push({
        id: group.tileIds[i],
        word: group.words[i],
        groupId: group.id,
        tier: group.tier,
      });
    }
  }

  let shuffledTiles = rng.fork('initial-layout-0').shuffle(rawTiles);
  for (let attempt = 1; attempt <= 6 && hasAnyPreGroupedRow(shuffledTiles); attempt += 1) {
    shuffledTiles = rng.fork(`initial-layout-${attempt}`).shuffle(rawTiles);
  }

  return {
    seed,
    difficulty,
    groups,
    tiles: shuffledTiles,
    maxMistakes: config.maxMistakes,
    adaptiveLevel: resolvedAdaptiveLevel,
  };
}

/** Order-independent key for a 4-tile selection so duplicate guesses are caught reliably. */
export function canonicalSelectionKey(tileIds: readonly string[]): string {
  return [...tileIds].sort().join('|');
}

export function evaluateSubmission(
  board: ConnectionsBoard,
  solvedGroupIds: readonly string[],
  selectedTileIds: readonly string[],
  previousWrongKeys: readonly string[],
): SubmissionOutcome {
  if (selectedTileIds.length !== GROUP_SIZE) {
    return { kind: 'incomplete' };
  }

  const combinationKey = canonicalSelectionKey(selectedTileIds);
  if (previousWrongKeys.includes(combinationKey)) {
    return { kind: 'duplicate', combinationKey };
  }

  const solvedSet = new Set(solvedGroupIds);
  const tileById = new Map(board.tiles.map((tile) => [tile.id, tile] as const));
  const countsByGroup = new Map<string, number>();

  for (const tileId of selectedTileIds) {
    const tile = tileById.get(tileId);
    if (!tile || solvedSet.has(tile.groupId)) {
      return { kind: 'wrong', combinationKey };
    }
    countsByGroup.set(tile.groupId, (countsByGroup.get(tile.groupId) ?? 0) + 1);
  }

  let bestGroupId: string | null = null;
  let bestCount = 0;
  for (const [groupId, count] of countsByGroup.entries()) {
    if (count > bestCount) {
      bestCount = count;
      bestGroupId = groupId;
    }
  }

  if (bestCount === GROUP_SIZE && bestGroupId !== null) {
    const matchedGroup = board.groups.find((g) => g.id === bestGroupId);
    if (matchedGroup) {
      return { kind: 'solved', group: matchedGroup, combinationKey };
    }
  }

  if (bestCount === GROUP_SIZE - 1 && bestGroupId !== null) {
    return { kind: 'one-away', combinationKey, matchingGroupId: bestGroupId };
  }

  return { kind: 'wrong', combinationKey };
}

/** Deterministic Fisher–Yates shuffle for remaining tiles that always moves at least one tile. */
export function shuffleRemainingTiles(
  tiles: readonly BoardTile[],
  seed: string,
  shuffleCount: number,
): readonly BoardTile[] {
  if (tiles.length <= 1) return tiles;
  const rng = createRng(`${seed}::shuffle::${shuffleCount}`);
  const next = rng.shuffle(tiles);
  const unchanged = next.every((tile, index) => tile.id === tiles[index]?.id);
  if (unchanged) {
    return [...next.slice(1), next[0]];
  }
  return next;
}

export function pointsForSolvedGroup(tier: CategoryTier): number {
  return 250 + tier * 50;
}

export function computeSessionScore(params: {
  readonly solvedGroups: readonly BoardGroup[];
  readonly totalGroups: number;
  readonly mistakesRemaining: number;
  readonly maxMistakes: number;
}): SessionScoreSummary {
  const { solvedGroups, totalGroups, mistakesRemaining, maxMistakes } = params;
  const solvedCount = solvedGroups.length;
  const won = totalGroups > 0 && solvedCount >= totalGroups;
  const lifeRatio = maxMistakes > 0 ? Math.max(0, Math.min(1, mistakesRemaining / maxMistakes)) : 0;

  const baseGroupPoints = solvedGroups.reduce(
    (sum, group) => sum + pointsForSolvedGroup(group.tier),
    0,
  );
  const victoryLifeBonus = won ? mistakesRemaining * 100 : 0;
  const scorePoints = baseGroupPoints + victoryLifeBonus;

  const normalizedRaw = won
    ? 0.72 + 0.28 * lifeRatio
    : totalGroups > 0
      ? 0.62 * (solvedCount / totalGroups)
      : 0;

  return {
    scorePoints,
    normalizedResult: Math.max(0, Math.min(1, normalizedRaw)),
    perfectBoard: won && mistakesRemaining === maxMistakes,
  };
}
