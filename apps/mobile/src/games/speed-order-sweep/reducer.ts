import { createRng, isDifficultyLevel, assertExhaustive } from '@/sdk';

import {
  adaptiveBoardForWindow,
  nextWindowMs,
  resolveOrderSweepDifficulty,
  orderSweepParamsFromProfile,
} from './difficulty';
import { generateRound } from './generator';
import { correctPoints, paceMs, perfectRoundBonus, perfectSessionScore } from './scoring';
import { INITIAL_STATS, createInitialOrderSweepState } from './types';
import type {
  OrderSweepAction,
  OrderSweepDifficultyParams,
  OrderSweepGameState,
  OrderSweepRound,
  OrderSweepStats,
} from './types';

export { createInitialOrderSweepState };

function requiredValue(round: OrderSweepRound, clearedCount: number): number | null {
  return clearedCount < round.order.length ? round.order[clearedCount] : null;
}

function finishRound(
  state: OrderSweepGameState,
  params: OrderSweepDifficultyParams,
  stats: OrderSweepStats,
): OrderSweepGameState {
  const perfect = state.roundWrongTaps === 0;
  const roundTokenCount = state.round?.order.length ?? params.count;
  return {
    ...state,
    phase: 'roundResult',
    roundStartedAtMs: null,
    deadlineMs: null,
    lastClearAtMs: null,
    roundOutcome: perfect ? 'perfect' : 'cleared',
    stats: {
      ...stats,
      score: stats.score + (perfect ? perfectRoundBonus(roundTokenCount) : 0),
      roundsPlayed: stats.roundsPlayed + 1,
      roundsCleared: stats.roundsCleared + 1,
      perfectRounds: stats.perfectRounds + (perfect ? 1 : 0),
    },
  };
}

export function orderSweepGameReducer(state: OrderSweepGameState, action: OrderSweepAction): OrderSweepGameState {
  if ('cue' in action && action.cue !== undefined && (action.cue.sessionId !== state.sessionId || action.cue.roundIndex !== state.roundIndex || action.cue.inputEpoch !== state.inputEpoch)) return state;
  const next = reduceGameState(state, action);
  if (next !== state && (next.phase !== state.phase || next.paused !== state.paused || next.sessionId !== state.sessionId || next.roundIndex !== state.roundIndex)) return { ...next, inputEpoch: state.inputEpoch + 1 };
  return next;
}

function reduceGameState(
  state: OrderSweepGameState,
  action: OrderSweepAction,
): OrderSweepGameState {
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
      const profile = resolveOrderSweepDifficulty(state.difficulty);
      const params = orderSweepParamsFromProfile(profile);
      const round = generateRound({
        rng: createRng(action.seed),
        roundIndex: 0,
        count: params.count,
        columns: params.columns,
        maxValue: params.maxValue,
      });
      return {
        ...state,
        phase: 'active',
        paused: false,
        profile,
        seed: action.seed,
        sessionId: action.sessionId,
        startedAtMs: action.startedAtMs,
        completedAtMs: null,
        activeDurationMs: 0,
        pausedDurationMs: 0,
        roundIndex: 0,
        windowMs: params.initialWindowMs,
        round,
        clearedCount: 0,
        roundStartedAtMs: action.roundStartedAtMs,
        onsetCommitted: false,
        deadlineMs: action.roundStartedAtMs + params.initialWindowMs,
        lastClearAtMs: action.roundStartedAtMs,
        lastVerdict: null,
        roundOutcome: null,
        roundWrongTaps: 0,
        stats: { ...INITIAL_STATS },
        forced: false,
        xp: 0,
        normalized: null,
        persistState: 'idle',
        lastError: null,
        authoritativeXp: null,
        authoritativeCurrency: null,
        authoritativeDeltas: [],
      };
    }

    case 'commit-round-onset': {
      if (
        state.phase !== 'active' ||
        state.paused ||
        state.onsetCommitted ||
        state.clearedCount > 0 ||
        state.round === null
      ) {
        return state;
      }
      return {
        ...state,
        roundStartedAtMs: action.roundStartedAtMs,
        deadlineMs: action.roundStartedAtMs + state.windowMs,
        lastClearAtMs: action.roundStartedAtMs,
        onsetCommitted: true,
      };
    }

    case 'tap': {
      if (state.phase !== 'active' || state.paused || state.profile === null) {
        return state;
      }
      if (state.deadlineMs !== null && action.nowMs >= state.deadlineMs) {
        return state;
      }
      const round = state.round;
      if (round === null || state.lastClearAtMs === null) {
        return state;
      }
      const token = round.tokens.find((candidate) => candidate.id === action.tokenId);
      if (token === undefined) {
        return state;
      }
      if (round.order.slice(0, state.clearedCount).includes(token.value)) return state;
      const required = requiredValue(round, state.clearedCount);
      if (required === null) {
        return state;
      }
      const params = orderSweepParamsFromProfile(state.profile);

      if (token.value === required) {
        const gapMs = Math.max(0, action.nowMs - state.lastClearAtMs);
        const referencePace = paceMs(state.windowMs, round.order.length);
        const factor = speedFactorOf(referencePace, gapMs);
        const streak = state.stats.streak + 1;
        const clearedCount = state.clearedCount + 1;
        const stats: OrderSweepStats = {
          ...state.stats,
          score: state.stats.score + correctPoints(referencePace, gapMs),
          tokensCleared: state.stats.tokensCleared + 1,
          gaps: [...state.stats.gaps, gapMs],
          speedFactors: [...state.stats.speedFactors, factor],
          bestStreak: Math.max(state.stats.bestStreak, streak),
          streak,
        };
        const advanced: OrderSweepGameState = {
          ...state,
          clearedCount,
          lastClearAtMs: action.nowMs,
          lastVerdict: 'correct',
          stats,
        };
        if (clearedCount >= round.order.length) {
          return finishRound(advanced, params, stats);
        }
        return advanced;
      }

      const stats: OrderSweepStats = {
        ...state.stats,
        wrongTaps: state.stats.wrongTaps + 1,
        streak: 0,
      };
      return {
        ...state,
        lastVerdict: 'wrong',
        roundWrongTaps: state.roundWrongTaps + 1,
        stats,
      };
    }

    case 'round-expired': {
      if (state.phase !== 'active' || state.paused || state.profile === null) {
        return state;
      }
      if (state.deadlineMs === null || action.nowMs < state.deadlineMs) return state;
      const expired = state.round !== null ? state.round.order.length - state.clearedCount : 0;
      return {
        ...state,
        phase: 'roundResult',
        roundStartedAtMs: null,
        deadlineMs: null,
        lastClearAtMs: null,
        roundOutcome: 'expired',
        stats: {
          ...state.stats,
          tokensExpired: state.stats.tokensExpired + expired,
          roundsPlayed: state.stats.roundsPlayed + 1,
          streak: 0,
        },
      };
    }

    case 'next-round': {
      if (state.phase !== 'roundResult' || state.paused || state.profile === null || state.difficulty === null) {
        return state;
      }
      const params = orderSweepParamsFromProfile(state.profile);
      const nextIndex = state.roundIndex + 1;
      if (nextIndex >= params.rounds) {
        return { ...state, phase: 'results', roundOutcome: null, lastVerdict: null };
      }
      const perfect = state.roundOutcome === 'perfect';
      const windowMs = nextWindowMs(state.windowMs, perfect, state.difficulty, params);
      const boardSpec =
        state.difficulty === 'adaptive'
          ? adaptiveBoardForWindow(windowMs, params)
          : { count: params.count, columns: params.columns, maxValue: params.maxValue };
      const round = generateRound({
        rng: createRng(state.seed),
        roundIndex: nextIndex,
        count: boardSpec.count,
        columns: boardSpec.columns,
        maxValue: boardSpec.maxValue,
      });
      return {
        ...state,
        phase: 'active',
        roundIndex: nextIndex,
        windowMs,
        round,
        clearedCount: 0,
        roundStartedAtMs: action.roundStartedAtMs,
        onsetCommitted: false,
        deadlineMs: action.roundStartedAtMs + windowMs,
        lastClearAtMs: action.roundStartedAtMs,
        lastVerdict: null,
        roundOutcome: null,
        roundWrongTaps: 0,
      };
    }

    case 'pause': {
      if (state.paused || state.phase === 'results' || state.phase === 'intro') {
        return state;
      }
      return { ...state, paused: true };
    }

    case 'resume': {
      if (!state.paused) {
        return state;
      }
      if (state.roundStartedAtMs === null || state.deadlineMs === null) {
        return { ...state, paused: false };
      }
      const remaining = Math.max(0, Math.min(action.remainingMs, state.windowMs));
      const newDeadline = action.nowMs + remaining;
      const shift = newDeadline - state.deadlineMs;
      return {
        ...state,
        paused: false,
        roundStartedAtMs: state.roundStartedAtMs + shift,
        deadlineMs: newDeadline,
        lastClearAtMs: state.lastClearAtMs !== null ? state.lastClearAtMs + shift : null,
      };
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
      const params = orderSweepParamsFromProfile(state.profile);
      const totalTokens = params.count * params.rounds;
      return {
        ...state,
        phase: 'results',
        paused: false,
        roundOutcome: null,
        lastVerdict: null,
        forced: true,
        stats: {
          score: perfectSessionScore(params),
          tokensCleared: totalTokens,
          tokensExpired: 0,
          wrongTaps: 0,
          gaps: Array.from({ length: totalTokens }, () => 0),
          speedFactors: Array.from({ length: totalTokens }, () => 1),
          bestStreak: totalTokens,
          streak: totalTokens,
          roundsPlayed: params.rounds,
          roundsCleared: params.rounds,
          perfectRounds: params.rounds,
        },
      };
    }

    case 'qa/force-lose': {
      if (state.phase === 'results' || state.phase === 'intro' || state.profile === null) {
        return state;
      }
      const unswept =
        state.round !== null ? state.round.order.length - state.clearedCount : 0;
      const currentRoundUnscored = state.phase === 'active' ? 1 : 0;
      return {
        ...state,
        phase: 'results',
        paused: false,
        roundOutcome: null,
        lastVerdict: null,
        forced: true,
        stats: {
          ...state.stats,
          tokensExpired: state.stats.tokensExpired + unswept,
          streak: 0,
          roundsPlayed: state.stats.roundsPlayed + currentRoundUnscored,
        },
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
      return assertExhaustive(action, 'speed-order-sweep');

    }
  }
}

function speedFactorOf(referencePaceMs: number, gapMs: number): number {
  return Math.min(1, Math.max(0, (referencePaceMs - gapMs) / referencePaceMs));
}
