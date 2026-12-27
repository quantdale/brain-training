import { createRng, isDifficultyLevel, assertExhaustive } from '@/sdk';

import {
  memoryParamsFromProfile,
  nextSequenceLength,
  recallBudgetMs,
  resolveMemoryDifficulty,
  resolveRoundMode,
} from './difficulty';
import { expectedSequenceForMode, generateRoundSequence } from './generator';
import { perfectSessionScore, roundScore } from './scoring';
import {
  INITIAL_STATS,
  createInitialMemoryState,
  isCurrentWindow,
  isMemorySessionMode,
} from './types';
import type { MemoryAction, MemoryGameState, MemoryStats } from './types';

export { createInitialMemoryState };

export function memoryGameReducer(
  state: MemoryGameState,
  action: MemoryAction,
): MemoryGameState {
  switch (action.type) {
    case 'select-difficulty': {
      if (state.phase !== 'intro') {
        return state;
      }
      return { ...state, difficulty: action.level };
    }

    case 'select-mode': {
      if (state.phase !== 'intro') {
        return state;
      }
      return { ...state, sessionMode: action.mode };
    }

    case 'start-session': {
      if (state.difficulty === null) {
        return state;
      }
      const profile = resolveMemoryDifficulty(state.difficulty);
      const params = memoryParamsFromProfile(profile);
      const roundMode = resolveRoundMode(0, state.difficulty, state.sessionMode);
      const rng = createRng(action.seed);
      const sequence = generateRoundSequence({
        rng,
        roundIndex: 0,
        length: params.initialSequenceLength,
        gridSize: params.gridSize,
        prevSequence: null,
        mode: roundMode,
      });
      return {
        ...state,
        phase: 'reveal',
        paused: false,
        profile,
        roundMode,
        modesPlayed: [roundMode],
        inputEpoch: state.inputEpoch + 1,
        seed: action.seed,
        sessionId: action.sessionId,
        startedAtMs: action.startedAtMs,
        completedAtMs: null,
        activeDurationMs: 0,
        pausedDurationMs: 0,
        roundIndex: 0,
        length: params.initialSequenceLength,
        sequence,
        revealedIndex: 0,
        revealDeadlineMs: action.nowMs + params.revealMs,
        revealRemainingMs: params.revealMs,
        recallOnsetMs: null,
        recallDeadlineMs: 0,
        recallRemainingMs: 0,
        timedOut: false,
        inputIndex: 0,
        taps: [],
        roundOutcome: null,
        prevSequence: null,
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

    case 'reveal-tick': {
      if (state.phase !== 'reveal' || state.paused || state.profile === null ||
          !isCurrentWindow(state, action.stamp) || action.stamp.revealedIndex !== state.revealedIndex ||
          !Number.isFinite(action.nowMs) || action.nowMs < state.revealDeadlineMs) {
        return state;
      }
      const params = memoryParamsFromProfile(state.profile);
      const next = state.revealedIndex + 1;
      if (next >= state.length) {
        return {
          ...state,
          phase: 'input',
          revealedIndex: -1,
          recallOnsetMs: null,
          recallDeadlineMs: 0,
          recallRemainingMs: state.roundMode === 'timed' ? recallBudgetMs(state.length, params) : 0,
          timedOut: false,
        };
      }
      return {
        ...state,
        revealedIndex: next,
        revealDeadlineMs: action.nowMs + params.revealMs,
        revealRemainingMs: params.revealMs,
      };
    }

    case 'commit-recall-onset': {
      if (
        state.phase !== 'input' ||
        state.paused ||
        state.recallOnsetMs !== null ||
        !isCurrentWindow(state, action.stamp) ||
        !Number.isFinite(action.nowMs)
      ) {
        return state;
      }
      return {
        ...state,
        recallOnsetMs: action.nowMs,
        recallDeadlineMs:
          state.roundMode === 'timed' ? action.nowMs + state.recallRemainingMs : 0,
      };
    }

    case 'recall-timeout': {
      if (
        state.phase !== 'input' ||
        state.paused ||
        state.roundMode !== 'timed' ||
        state.recallOnsetMs === null ||
        !isCurrentWindow(state, action.stamp) ||
        !Number.isFinite(action.nowMs) ||
        action.nowMs < state.recallDeadlineMs
      ) {
        return state;
      }
      return {
        ...state,
        phase: 'roundResult',
        roundOutcome: 'failed',
        timedOut: true,
        recallRemainingMs: 0,
        stats: {
          ...state.stats,
          roundsPlayed: state.stats.roundsPlayed + 1,
          streak: 0,
        },
      };
    }

    case 'tap-tile': {
      if (state.phase !== 'input' || state.paused || state.profile === null ||
          !isCurrentWindow(state, action.stamp) || action.stamp.inputIndex !== state.inputIndex) {
        return state;
      }
      const expectedSequence = expectedSequenceForMode(state.sequence, state.roundMode);
      const expected = expectedSequence[state.inputIndex];
      const correct = action.index === expected;
      const totalTaps = state.stats.totalTaps + 1;

      if (correct) {
        const inputIndex = state.inputIndex + 1;
        if (inputIndex < state.length) {
          return {
            ...state,
            taps: [...state.taps, action.index],
            inputIndex,
            stats: {
              ...state.stats,
              totalTaps,
              correctTaps: state.stats.correctTaps + 1,
            },
          };
        }
        const params = memoryParamsFromProfile(state.profile);
        const streak = state.stats.streak + 1;
        const stats: MemoryStats = {
          score: state.stats.score + roundScore(state.length, params.initialSequenceLength),
          roundsPlayed: state.stats.roundsPlayed + 1,
          roundsPassed: state.stats.roundsPassed + 1,
          bestStreak: Math.max(state.stats.bestStreak, streak),
          streak,
          longestSequence: Math.max(state.stats.longestSequence, state.length),
          totalTaps,
          correctTaps: state.stats.correctTaps + 1,
        };
        return {
          ...state,
          phase: 'roundResult',
          roundOutcome: 'passed',
          taps: [...state.taps, action.index],
          inputIndex,
          stats,
        };
      }

      return {
        ...state,
        phase: 'roundResult',
        roundOutcome: 'failed',
        taps: [...state.taps, action.index],
        inputIndex: state.inputIndex + 1,
        stats: {
          ...state.stats,
          roundsPlayed: state.stats.roundsPlayed + 1,
          streak: 0,
          totalTaps,
        },
      };
    }

    case 'next-round': {
      if (state.phase !== 'roundResult' || state.paused || state.profile === null || state.difficulty === null ||
          !isCurrentWindow(state, action.stamp) || !Number.isFinite(action.nowMs)) {
        return state;
      }
      const params = memoryParamsFromProfile(state.profile);
      const nextIndex = state.roundIndex + 1;
      if (nextIndex >= params.rounds) {
        return { ...state, phase: 'results', roundOutcome: null };
      }
      const passed = state.roundOutcome === 'passed';
      const length = nextSequenceLength(state.length, passed, state.difficulty, params);
      const roundMode = resolveRoundMode(nextIndex, state.difficulty, state.sessionMode);
      const rng = createRng(state.seed);
      const sequence = generateRoundSequence({
        rng,
        roundIndex: nextIndex,
        length,
        gridSize: params.gridSize,
        prevSequence: state.sequence,
        mode: roundMode,
      });
      return {
        ...state,
        phase: 'reveal',
        roundIndex: nextIndex,
        roundMode,
        modesPlayed: [...state.modesPlayed, roundMode],
        length,
        sequence,
        revealedIndex: 0,
        revealDeadlineMs: action.nowMs + params.revealMs,
        revealRemainingMs: params.revealMs,
        recallOnsetMs: null,
        recallDeadlineMs: 0,
        recallRemainingMs: 0,
        timedOut: false,
        inputIndex: 0,
        taps: [],
        roundOutcome: null,
        prevSequence: state.sequence,
      };
    }

    case 'pause': {
      if (state.paused || state.phase === 'results' || state.phase === 'intro' || !Number.isFinite(action.nowMs)) {
        return state;
      }
      return {
        ...state,
        paused: true,
        inputEpoch: state.inputEpoch + 1,
        revealRemainingMs: state.phase === 'reveal'
          ? Math.max(0, state.revealDeadlineMs - action.nowMs)
          : state.revealRemainingMs,
        recallRemainingMs:
          state.phase === 'input' && state.roundMode === 'timed' && state.recallOnsetMs !== null
            ? Math.max(0, state.recallDeadlineMs - action.nowMs)
            : state.recallRemainingMs,
      };
    }

    case 'resume': {
      if (!state.paused || !Number.isFinite(action.nowMs)) return state;
      return {
        ...state,
        paused: false,
        inputEpoch: state.inputEpoch + 1,
        revealDeadlineMs: state.phase === 'reveal'
          ? action.nowMs + state.revealRemainingMs
          : state.revealDeadlineMs,
        recallDeadlineMs:
          state.phase === 'input' && state.roundMode === 'timed' && state.recallOnsetMs !== null
            ? action.nowMs + state.recallRemainingMs
            : state.recallDeadlineMs,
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
      const params = memoryParamsFromProfile(state.profile);
      const rounds = params.rounds;
      return {
        ...state,
        phase: 'results',
        paused: false,
        roundOutcome: null,
        forced: true,
        stats: {
          ...state.stats,
          score: perfectSessionScore(params),
          roundsPlayed: rounds,
          roundsPassed: rounds,
          bestStreak: rounds,
          streak: rounds,
          longestSequence: Math.max(state.stats.longestSequence, params.gridSize),
        },
      };
    }

    case 'qa/force-lose': {
      if (state.phase === 'results' || state.phase === 'intro' || state.profile === null) {
        return state;
      }
      const currentRoundCounted = state.phase === 'roundResult' ? 0 : 1;
      return {
        ...state,
        phase: 'results',
        paused: false,
        roundOutcome: null,
        forced: true,
        stats: {
          ...state.stats,
          roundsPlayed: state.stats.roundsPlayed + currentRoundCounted,
          streak: currentRoundCounted === 1 ? 0 : state.stats.streak,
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
      const seedOverride =
        patch.seed !== undefined ? String(patch.seed) : state.seedOverride;
      const sessionMode =
        patch.mode !== undefined && isMemorySessionMode(patch.mode)
          ? patch.mode
          : state.sessionMode;
      return { ...state, difficulty, seedOverride, sessionMode };
    }

    default: {
      return assertExhaustive(action, 'memory');

    }
  }
}
