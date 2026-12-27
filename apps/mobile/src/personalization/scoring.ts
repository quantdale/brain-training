import { clamp01 } from '@/rating/pipeline';
import type { GameDefinition } from '@/sdk';

import {
  formatCompositionFitDetail,
  formatDifficultyFitDetail,
  formatNoveltyDetail,
  formatOverexposureDetail,
  formatPersonalBestProximityDetail,
  formatStaleDomainDetail,
  formatTrendDetail,
  formatUndertrainedDetail,
  formatWeakDomainDetail,
} from './explain';
import {
  computeDomainSignals,
  computeGameEvidence,
  difficultyFitValue,
  fatigueValue,
  FATIGUE_RECENT_SESSIONS,
  noveltyValue,
  personalBestProximityValue,
  trendValue,
  undertrainingValue,
  type DomainSignalSummary,
} from './signals';
import type {
  PersonalizationContext,
  SignalKey,
} from './types';
import {
  MAX_NEGATIVE_SCORE,
  MAX_POSITIVE_SCORE,
  SIGNAL_WEIGHTS,
} from './weights';

export interface RecommendationComponent {
  key: SignalKey;
  weight: number;
  value: number;
  contribution: number;
  reason: string;
}

export interface ScoredRecommendation {
  game: GameDefinition;
  score: number;
  score01: number;
  components: RecommendationComponent[];
}

export function scoreGame(
  game: GameDefinition,
  context: PersonalizationContext,
  domainSignals?: ReadonlyMap<string, DomainSignalSummary>,
): ScoredRecommendation {
  const signals =
    domainSignals ??
    computeDomainSignals([...context.ratingByDomain.values()], {
      nowMs: context.nowMs ?? undefined,
      staleDays: context.staleDays,
    });
  const summary = signals.get(game.primaryCategory);
  const evidence = computeGameEvidence(game.id, context);

  const components: RecommendationComponent[] = [];
  const push = (
    key: SignalKey,
    value: number,
    reason: string,
  ): void => {
    if (value <= 0) {
      return;
    }
    const weight = SIGNAL_WEIGHTS[key];
    components.push({
      key,
      weight,
      value,
      contribution: weight * value,
      reason,
    });
  };

  if (summary?.weak) {
    push('weak-domain', summary.weakness, formatWeakDomainDetail(
      summary.domain,
      summary.rating,
    ));
  }
  push(
    'undertrained-domain',
    undertrainingValue(summary),
    formatUndertrainedDetail(
      game.primaryCategory,
      summary ? summary.sessions : 0,
    ),
  );
  if (summary?.stale) {
    push('stale-domain', summary.staleness, formatStaleDomainDetail(
      summary.domain,
      summary.rating,
      summary.daysSinceUpdate ?? 0,
    ));
  }
  const novelty = noveltyValue(evidence);
  if (novelty > 0) {
    push('novelty', novelty, formatNoveltyDetail(evidence.lifetimeSessions));
  }
  const trend = trendValue(evidence);
  if (trend > 0 && evidence.recentFormNormalized !== null && evidence.lifetimeAvgNormalized !== null) {
    push('performance-trend', trend, formatTrendDetail(
      evidence.recentFormNormalized,
      evidence.lifetimeAvgNormalized,
    ));
  }
  const proximity = personalBestProximityValue(evidence);
  if (proximity > 0 && evidence.bestNormalized !== null && evidence.recentBestNormalized !== null) {
    push('personal-best-proximity', proximity, formatPersonalBestProximityDetail(
      evidence.bestNormalized - evidence.recentBestNormalized,
    ));
  }
  const fit = difficultyFitValue(evidence);
  if (fit > 0 && evidence.recentFormNormalized !== null) {
    push('difficulty-fit', fit, formatDifficultyFitDetail(
      evidence.recentFormNormalized,
    ));
  }
  const fatigue = fatigueValue(evidence);
  if (fatigue > 0) {
    push('overexposure', fatigue, formatOverexposureDetail(
      evidence.recentPlays,
      Math.min(FATIGUE_RECENT_SESSIONS, context.recentSessions.length),
    ));
  }

  const score = components.reduce((sum, c) => sum + c.contribution, 0);
  const score01 = clamp01(
    (score + MAX_NEGATIVE_SCORE) / (MAX_POSITIVE_SCORE + MAX_NEGATIVE_SCORE),
  );

  return { game, score, score01, components };
}

export function scoreGames(
  games: readonly GameDefinition[],
  context: PersonalizationContext,
): ScoredRecommendation[] {
  const domainSignals = computeDomainSignals(
    [...context.ratingByDomain.values()],
    { nowMs: context.nowMs ?? undefined, staleDays: context.staleDays },
  );
  return games.map((game) => scoreGame(game, context, domainSignals));
}

export function rankRecommendations(
  games: readonly GameDefinition[],
  context: PersonalizationContext,
): ScoredRecommendation[] {
  return scoreGames(games, context)
    .map((entry, index) => ({ entry, index }))
    .sort((a, b) => b.entry.score - a.entry.score || a.index - b.index)
    .map(({ entry }) => entry);
}

export const COMPOSITION_REPEAT_PENALTY = SIGNAL_WEIGHTS['composition-fit'];

export function selectRecommendations(
  games: readonly GameDefinition[],
  context: PersonalizationContext,
  count: number,
): ScoredRecommendation[] {
  if (count <= 0 || games.length === 0) {
    return [];
  }

  const pool = scoreGames(games, context);
  const picked: ScoredRecommendation[] = [];
  const categoryCounts = new Map<string, number>();

  while (picked.length < Math.min(count, pool.length)) {
    let bestIndex = -1;
    let bestEffective = -Infinity;
    let bestRepeats = 0;
    for (let i = 0; i < pool.length; i += 1) {
      const candidate = pool[i];
      if (!candidate || picked.some((p) => p.game === candidate.game)) {
        continue;
      }
      const repeats = categoryCounts.get(candidate.game.primaryCategory) ?? 0;
      const effective = candidate.score + COMPOSITION_REPEAT_PENALTY * repeats;
      if (effective > bestEffective) {
        bestEffective = effective;
        bestIndex = i;
        bestRepeats = repeats;
      }
    }
    if (bestIndex === -1) {
      break;
    }
    const winner = pool[bestIndex];
    if (!winner) {
      break;
    }
    const components = winner.components.slice();
    let score = winner.score;
    if (bestRepeats > 0) {
      const weight = SIGNAL_WEIGHTS['composition-fit'];
      const contribution = weight * bestRepeats;
      components.push({
        key: 'composition-fit',
        weight,
        value: bestRepeats,
        contribution,
        reason: formatCompositionFitDetail(bestRepeats),
      });
      score += contribution;
    }
    picked.push({
      game: winner.game,
      score,
      score01: clamp01(
        (score + MAX_NEGATIVE_SCORE) /
          (MAX_POSITIVE_SCORE + MAX_NEGATIVE_SCORE),
      ),
      components,
    });
    categoryCounts.set(
      winner.game.primaryCategory,
      (categoryCounts.get(winner.game.primaryCategory) ?? 0) + 1,
    );
  }

  return picked;
}
