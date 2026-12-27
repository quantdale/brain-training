import { useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useRef, useState } from 'react';

import type { AppDatabase } from '@/db';
import { useDbData } from '@/hooks/use-db-data';
import { computeMastery, type MasteryInput, type MasterySummary } from '@/mastery';
import { buildPersonalizationContext } from '@/personalization/context';
import {
  computeDomainSignals,
  computeGameEvidence,
  personalBestProximityValue,
  undertrainingValue,
} from '@/personalization/signals';
import { scoreGames, type ScoredRecommendation } from '@/personalization/scoring';
import { getPlayableGames, type GameDefinition } from '@/registry/registry';

export interface ShelfEvidence {
  ratings: {
    domain: string;
    rating: number;
    sessions?: number;
    updatedAt?: number;
  }[];
  aggregates: {
    gameId: string;
    count: number;
    avgNormalized: number;
    bestNormalized: number;
    lastCompletedAt: number;
  }[];
  recentSessions: {
    gameId: string;
    normalizedResult: number;
    completedAt: number;
  }[];
  nowMs: number;
}

export interface Shelves {
  recommended: ScoredRecommendation[];
  nearBest: GameDefinition[];
  rusty: GameDefinition[];
}

const RECOMMENDED_CAP = 6;
const NEAR_BEST_CAP = 6;
const RUSTY_CAP = 6;

export function computeShelves(
  games: readonly GameDefinition[],
  evidence: ShelfEvidence,
): Shelves {
  const context = buildPersonalizationContext({
    ratings: evidence.ratings,
    aggregates: evidence.aggregates,
    recentSessions: evidence.recentSessions,
    nowMs: evidence.nowMs,
  });
  const scored = new Map(
    scoreGames(games, context).map((entry) => [entry.game.id, entry]),
  );

  const recommended = [...scored.values()]
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, RECOMMENDED_CAP);

  const nearBest = games
    .filter((game) => {
      const gameEvidence = computeGameEvidence(game.id, context);
      return (
        personalBestProximityValue(gameEvidence) > 0 &&
        gameEvidence.bestNormalized !== null &&
        gameEvidence.recentBestNormalized !== null &&
        gameEvidence.bestNormalized - gameEvidence.recentBestNormalized <= 0.1 &&
        gameEvidence.bestNormalized > gameEvidence.recentBestNormalized
      );
    })
    .slice(0, NEAR_BEST_CAP);

  const signals = computeDomainSignals(evidence.ratings, {
    nowMs: evidence.nowMs,
  });
  const rustyDomains = new Set<string>();
  for (const [domain, summary] of signals) {
    if (summary.stale || undertrainingValue(summary) > 0) {
      rustyDomains.add(domain);
    }
  }
  const rusty =
    rustyDomains.size === 0
      ? []
      : games
          .filter((game) => rustyDomains.has(game.primaryCategory))
          .slice(0, RUSTY_CAP);

  return { recommended, nearBest, rusty };
}

export interface DiscoverySnapshot extends Shelves {
  favorites: Set<string>;
  masteryByGame: Map<string, MasterySummary>;
}

function summarizeMastery(
  games: readonly GameDefinition[],
  inputs: MasteryInput[],
): Map<string, MasterySummary> {
  const byId = new Map(inputs.map((row) => [row.gameId, row]));
  const out = new Map<string, MasterySummary>();
  for (const game of games) {
    out.set(
      game.id,
      computeMastery(
        byId.get(game.id) ?? {
          gameId: game.id,
          sessions: 0,
          bestNormalized: 0,
          avgNormalized: 0,
          hardStrong: 0,
          expertStrong: 0,
          lastCompletedAt: 0,
        },
      ),
    );
  }
  return out;
}

async function loadDiscovery(db: AppDatabase): Promise<DiscoverySnapshot> {
  const games = getPlayableGames();
  const nowMs = Date.now();
  const [ratings, aggregates, recentSessions, favoriteIds, masteryInputs] =
    await Promise.all([
      db.ratings.getRatings(),
      db.sessions.getAggregates(nowMs),
      db.sessions.listSummaries({ limit: 30, toMs: nowMs }),
      db.favorites.listFavoriteGameIds(),
      db.sessions.getMasteryInputs(nowMs),
    ]);
  return {
    ...computeShelves(games, { ratings, aggregates, recentSessions, nowMs }),
    favorites: new Set(favoriteIds),
    masteryByGame: summarizeMastery(games, masteryInputs),
  };
}

function fallbackSnapshot(): DiscoverySnapshot {
  const games = getPlayableGames();
  return {
    ...computeShelves(games, { ratings: [], aggregates: [], recentSessions: [], nowMs: 0 }),
    favorites: new Set<string>(),
    masteryByGame: summarizeMastery(games, []),
  };
}

export interface DiscoveryData extends DiscoverySnapshot {
  loaded: boolean;
  error: unknown;
  retry: () => void;
}

// INVARIANT: Reuse structurally equal per-game mastery objects and favorites Sets without mutating snapshots so memoized catalog tiles avoid full-grid re-renders on focus.
export function stabilizeDiscoverySnapshot(
  prev: DiscoverySnapshot | null,
  next: DiscoverySnapshot,
): DiscoverySnapshot {
  if (prev === null) {
    return next;
  }
  const masteryByGame = new Map<string, MasterySummary>();
  for (const [id, summary] of next.masteryByGame) {
    const old = prev.masteryByGame.get(id);
    masteryByGame.set(
      id,
      old !== undefined && JSON.stringify(old) === JSON.stringify(summary) ? old : summary,
    );
  }
  const favorites = sameMembers(prev.favorites, next.favorites) ? prev.favorites : next.favorites;
  return { ...next, masteryByGame, favorites };
}

export function useDiscoveryData(): DiscoveryData {
  const [token, setToken] = useState(0);
  useFocusEffect(useCallback(() => setToken((t) => t + 1), []));
  const { data, loaded, error } = useDbData(loadDiscovery, [token], fallbackSnapshot(), { label: 'game activity' });
  const retry = useCallback(() => setToken((t) => t + 1), []);
  const prevRef = useRef<DiscoverySnapshot | null>(null);
  const stable = useMemo(() => {
    // eslint-disable-next-line react-hooks/refs -- render-time snapshot stabilization avoids double paint while remaining pure on the prior ref
    const next = stabilizeDiscoverySnapshot(prevRef.current, data);
    // eslint-disable-next-line react-hooks/refs -- persist stabilized snapshot reference for next render comparison
    prevRef.current = next;
    return next;
  }, [data]);
  return { ...stable, loaded, error, retry };
}

function sameMembers(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  if (a.size !== b.size) {
    return false;
  }
  for (const member of a) {
    if (!b.has(member)) {
      return false;
    }
  }
  return true;
}
