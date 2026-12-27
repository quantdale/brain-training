import { createRng, isDifficultyLevel, assertExhaustive } from '@/sdk';
import type { DifficultyProfile } from '@/sdk';

import {
  nextTolerancePct,
  numberLineParamsFromProfile,
  resolveNumberLineDifficulty,
} from './difficulty';
import { generateRound } from './generator';
import { closenessOf, isHit, perfectSessionScore, roundScore, toleranceSpan } from './scoring';
import { INITIAL_STATS, createInitialNumberLineState } from './types';
import type {
  NumberLineAction,
  NumberLineGameState,
  NumberLineStats,
} from './types';

export { createInitialNumberLineState };

function currentParams(state: NumberLineGameState): ReturnType<typeof numberLineParamsFromProfile> {
  const base = numberLineParamsFromProfile(state.profile as DifficultyProfile);
  if (state.difficulty !== 'adaptive') {
    return base;
  }
  return { ...base, tolerancePct: state.tolerancePct };
}

function applyRoundOutcome(
  stats: NumberLineStats,
  outcome: 'hit' | 'miss' | 'timeout',
  absoluteError: number,
  tolSpan: number,
): NumberLineStats {
  const closeness = outcome === 'timeout' ? 0 : closenessOf(absoluteError, tolSpan);
  const hit = outcome === 'hit';
  const streak = hit ? stats.streak + 1 : 0;
  return {
    score: stats.score + (hit ? roundScore(absoluteError, tolSpan) : 0),
    roundsPlayed: stats.roundsPlayed + 1,
    roundsHit: stats.roundsHit + (hit ? 1 : 0),
    bestStreak: Math.max(stats.bestStreak, streak),
    streak,
    totalCloseness: stats.totalCloseness + closeness,
    bestCloseness: Math.max(stats.bestCloseness, closeness),
    totalAbsoluteError: stats.totalAbsoluteError + Math.abs(absoluteError),
    timeouts: stats.timeouts + (outcome === 'timeout' ? 1 : 0),
  };
}

function resolveEstimate(
  state: NumberLineGameState,
  estimateValue: number | null,
  elapsedMs: number,
): NumberLineGameState {
  const params = currentParams(state);
  const round = state.round;
  if (round === null) {
    return state;
  }
  const tolSpan = toleranceSpan(params);
  const timedOut =
    estimateValue === null || (params.budgetMs > 0 && elapsedMs >= params.budgetMs);
  const outcome = timedOut ? 'timeout' : isHit(Math.abs(estimateValue - round.target), tolSpan)
    ? 'hit'
    : 'miss';
  const absoluteError = timedOut ? 0 : Math.abs(estimateValue - round.target);

  return {
    ...state,
    phase: 'feedback',
    estimateValue: timedOut ? null : estimateValue,
    outcome,
    roundElapsedMs: Math.min(elapsedMs, params.budgetMs),
    stats: applyRoundOutcome(state.stats, outcome, absoluteError, tolSpan),
  };
}

export function numberLineGameReducer(
  state: NumberLineGameState,
  action: NumberLineAction,
): NumberLineGameState {
  switch (action.type) {
    case 'select-difficulty': {
      if (state.phase !== 'intro') {
        return state;
      }
      return { ...state, difficulty: action.level };
    }

    case 'start-session': {
      if (state.difficulty === null) {
        return state;
      }
      const profile = resolveNumberLineDifficulty(state.difficulty);
      const params = numberLineParamsFromProfile(profile);
      const round = generateRound(createRng(action.seed), 0, params, null);
      return {
        ...state,
        phase: 'estimating',
        paused: false,
        profile,
        seed: action.seed,
        sessionId: action.sessionId,
        startedAtMs: action.startedAtMs,
        completedAtMs: null,
        activeDurationMs: 0,
        pausedDurationMs: 0,
        roundIndex: 0,
        round,
        tolerancePct: params.tolerancePct,
        roundBudgetMs: params.budgetMs,
        roundStartActiveMs: 0,
        roundElapsedMs: 0,
        estimateValue: null,
        outcome: null,
        stats: { ...INITIAL_STATS },
        forced: false,
        xp: 0,
        normalized: null,
        persistState: 'idle',
        authoritativeXp: null,
        authoritativeCurrency: null,
        authoritativeDeltas: [],
      };
    }

    case 'round-tick': {
      if (state.phase !== 'estimating' || state.paused || state.roundBudgetMs <= 0) {
        return state;
      }
      const elapsed = Math.max(0, action.atActiveMs - state.roundStartActiveMs);
      if (elapsed >= state.roundBudgetMs) {
        return resolveEstimate(state, null, elapsed);
      }
      return { ...state, roundElapsedMs: elapsed };
    }

    case 'estimate': {
      if (state.phase !== 'estimating' || state.paused || state.round === null) {
        return state;
      }
      const round = state.round;
      if (
        !Number.isFinite(action.value) ||
        !Number.isInteger(action.value) ||
        action.value < round.lineMin ||
        action.value > round.lineMax
      ) {
        return state;
      }
      const elapsed = Math.max(0, action.atActiveMs - state.roundStartActiveMs);
      const params = currentParams(state);
      if (params.budgetMs > 0 && elapsed >= params.budgetMs) {
        return resolveEstimate(state, null, elapsed);
      }
      return resolveEstimate(state, action.value, elapsed);
    }

    case 'next-round': {
      if (state.phase !== 'feedback' || state.profile === null || state.difficulty === null) {
        return state;
      }
      const baseParams = numberLineParamsFromProfile(state.profile);
      const nextIndex = state.roundIndex + 1;
      if (nextIndex >= baseParams.rounds) {
        return { ...state, phase: 'results', round: null, outcome: null };
      }
      const roundHit = state.outcome === 'hit';
      const tolerancePct = nextTolerancePct(state.tolerancePct, roundHit, state.difficulty, baseParams);
      const round = generateRound(createRng(state.seed), nextIndex, baseParams, state.round?.target ?? null);
      return {
        ...state,
        phase: 'estimating',
        roundIndex: nextIndex,
        round,
        tolerancePct,
        roundStartActiveMs: action.startActiveMs,
        roundElapsedMs: 0,
        estimateValue: null,
        outcome: null,
      };
    }

    case 'pause': {
      if (state.paused || state.phase === 'results' || state.phase === 'intro') {
        return state;
      }
      return { ...state, paused: true };
    }

    case 'resume': {
      return state.paused ? { ...state, paused: false } : state;
    }

    case 'tutorial-open': {
      return { ...state, tutorialOpen: true };
    }

    case 'tutorial-close': {
      return { ...state, tutorialOpen: false };
    }

    case 'session-finalized': {
      return {
        ...state,
        xp: action.xp,
        normalized: action.normalized,
        activeDurationMs: action.activeDurationMs,
        pausedDurationMs: action.pausedDurationMs,
        completedAtMs: action.completedAtMs,
      };
    }

    case 'persistence-started': {
      return { ...state, persistState: 'started' };
    }

    case 'persistence-succeeded': {
      return { ...state, persistState: 'succeeded' };
    }

    case 'persistence-failed': {
      return { ...state, persistState: 'failed', lastError: action.message };
    }

    case 'completion-outcome-received': {
      return {
        ...state,
        authoritativeXp: action.xp,
        authoritativeCurrency: action.currency,
        authoritativeDeltas: action.deltas,
      };
    }

    case 'qa/force-win': {
      if (state.phase === 'results' || state.phase === 'intro' || state.profile === null) {
        return state;
      }
      const params = numberLineParamsFromProfile(state.profile);
      const total = params.rounds;
      const stats: NumberLineStats = {
        score: perfectSessionScore(params),
        roundsPlayed: total,
        roundsHit: total,
        bestStreak: total,
        streak: total,
        totalCloseness: total,
        bestCloseness: 1,
        totalAbsoluteError: 0,
        timeouts: 0,
      };
      return {
        ...state,
        phase: 'results',
        paused: false,
        round: null,
        estimateValue: null,
        outcome: null,
        forced: true,
        stats,
      };
    }

    case 'qa/force-lose': {
      if (state.phase === 'results' || state.phase === 'intro' || state.profile === null) {
        return state;
      }
      const params = numberLineParamsFromProfile(state.profile);
      const total = params.rounds;
      const stats: NumberLineStats = {
        ...INITIAL_STATS,
        roundsPlayed: total,
        totalAbsoluteError: total * (params.lineMax - params.lineMin),
      };
      return {
        ...state,
        phase: 'results',
        paused: false,
        round: null,
        estimateValue: null,
        outcome: null,
        forced: true,
        stats,
      };
    }

    case 'qa/force-state': {
      if (state.phase !== 'intro') {
        return state;
      }
      const patch = action.patch;
      const difficulty =
        patch.difficulty !== undefined && isDifficultyLevel(patch.difficulty)
          ? patch.difficulty
          : state.difficulty;
      const seedOverride = patch.seed !== undefined ? String(patch.seed) : state.seedOverride;
      return { ...state, difficulty, seedOverride };
    }

    default: {
      return assertExhaustive(action, 'math-number-line-estimation');

    }
  }
}
