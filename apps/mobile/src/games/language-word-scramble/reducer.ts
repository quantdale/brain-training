/**
 * Pure game state machine for the Word Scramble game.
 *
 * Every transition is a pure function of `(state, action)` — no timers, no
 * side effects — so the whole loop (including the QA force paths) is unit
 * testable without a UI. The screen owns the side effects: the SDK
 * `SessionLifecycle`, tutorial state, and persistence.
 *
 * QA force actions (`qa/*`) only reshape state; the screen gates their entry
 * points behind `isDevBuild()` and the hooks call `assertDevOnly()`.
 */
import { createRng, isDifficultyLevel, assertExhaustive } from '@/sdk';

import {
  adaptiveRoundParams,
  wordScrambleParamsFromProfile,
  resolveWordScrambleDifficulty,
} from './difficulty';
import { generateRound } from './generator';
import { roundScore } from './scoring';
import { ownsContinuation, INITIAL_STATS, createInitialWordScrambleState } from './types';
import type {
  WordScrambleAction,
  WordScrambleGameState,
  WordScrambleStats,
} from './types';

export { createInitialWordScrambleState };

export function wordScrambleGameReducer(
  state: WordScrambleGameState,
  action: WordScrambleAction,
): WordScrambleGameState {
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
      const profile = resolveWordScrambleDifficulty(state.difficulty);
      const params = wordScrambleParamsFromProfile(profile);
      const rng = createRng(action.seed);
      const round = generateRound({
        rng,
        roundIndex: 0,
        optionsCount: params.optionsCount,
        minWordLength: params.minWordLength,
        maxWordLength: params.maxWordLength,
        prevAnswer: null,
      });
      return {
        ...state,
        continuationEpoch: state.continuationEpoch + 1,
        phase: 'play',
        paused: false,
        profile,
        seed: action.seed,
        sessionId: action.sessionId,
        startedAtMs: action.startedAtMs,
        completedAtMs: null,
        activeDurationMs: 0,
        pausedDurationMs: 0,
        roundIndex: 0,
        currentRound: round,
        placedTileIndices: [],
        selectedIndex: -1,
        submitted: false,
        roundOutcome: null,
        prevAnswer: null,
        stats: { ...INITIAL_STATS },
        forced: false,
        xp: 0,
        normalized: null,
        persistState: 'idle',
        // A previous session's server-authoritative outcome must not bleed
        // into the new one: the results row prefers `authoritativeXp`, so
        // stale values would show old numbers until (or unless) the new
        // persistence round completes.
        lastError: null,
        authoritativeXp: null,
        authoritativeCurrency: null,
        authoritativeDeltas: [],
      };
    }

    case 'place-letter': {
      if (
        state.phase !== 'play' ||
        state.paused ||
        state.submitted ||
        state.currentRound === null
      ) {
        return state;
      }
      const { tileIndex } = action;
      if (
        !Number.isInteger(tileIndex) ||
        tileIndex < 0 ||
        tileIndex >= state.currentRound.scrambled.length ||
        state.placedTileIndices.includes(tileIndex)
      ) {
        return state;
      }
      return {
        ...state,
        placedTileIndices: [...state.placedTileIndices, tileIndex],
      };
    }

    case 'unplace-letter': {
      if (state.phase !== 'play' || state.paused || state.submitted) {
        return state;
      }
      const { slotIndex } = action;
      if (
        !Number.isInteger(slotIndex) ||
        slotIndex < 0 ||
        slotIndex >= state.placedTileIndices.length
      ) {
        return state;
      }
      return {
        ...state,
        placedTileIndices: [
          ...state.placedTileIndices.slice(0, slotIndex),
          ...state.placedTileIndices.slice(slotIndex + 1),
        ],
      };
    }

    case 'backspace-letter': {
      if (
        state.phase !== 'play' ||
        state.paused ||
        state.submitted ||
        state.placedTileIndices.length === 0
      ) {
        return state;
      }
      return {
        ...state,
        placedTileIndices: state.placedTileIndices.slice(0, -1),
      };
    }

    case 'clear-letters': {
      if (
        state.phase !== 'play' ||
        state.paused ||
        state.submitted ||
        state.placedTileIndices.length === 0
      ) {
        return state;
      }
      return {
        ...state,
        placedTileIndices: [],
      };
    }

    case 'select-option': {
      if (state.phase !== 'play' || state.paused || state.submitted) {
        return state;
      }
      return { ...state, selectedIndex: action.index };
    }

    case 'submit-answer': {
      if (state.phase !== 'play' || state.paused || state.profile === null) {
        return state;
      }
      if (state.currentRound === null) {
        return state;
      }
      const hasFullTiles =
        state.placedTileIndices.length === state.currentRound.scrambled.length;
      if (!hasFullTiles && state.selectedIndex < 0) {
        return state;
      }
      const correct = hasFullTiles
        ? state.placedTileIndices
            .map((i) => state.currentRound!.scrambled[i])
            .join('') === state.currentRound.answer
        : state.selectedIndex === state.currentRound.correctIndex;
      const totalTaps = state.stats.totalTaps + 1;

      if (correct) {
        const wordLength = state.currentRound.wordLength;
        const streak = state.stats.streak + 1;
        const stats: WordScrambleStats = {
          score: state.stats.score + roundScore(wordLength),
          roundsPlayed: state.stats.roundsPlayed + 1,
          roundsPassed: state.stats.roundsPassed + 1,
          bestStreak: Math.max(state.stats.bestStreak, streak),
          streak,
          longestWord: Math.max(state.stats.longestWord, wordLength),
          totalTaps,
          correctTaps: state.stats.correctTaps + 1,
        };
        return {
          ...state,
          phase: 'roundResult',
          submitted: true,
          roundOutcome: 'passed',
          stats,
        };
      }

      // Wrong answer: the round fails immediately.
      return {
        ...state,
        phase: 'roundResult',
        submitted: true,
        roundOutcome: 'failed',
        stats: {
          ...state.stats,
          roundsPlayed: state.stats.roundsPlayed + 1,
          streak: 0,
          totalTaps,
        },
      };
    }

    case 'next-round': {
      if (!ownsContinuation(state, action.stamp)) {
        return state;
      }
      if (state.phase !== 'roundResult' || state.profile === null || state.difficulty === null) {
        return state;
      }
      const params = wordScrambleParamsFromProfile(state.profile);
      const nextIndex = state.roundIndex + 1;

      if (nextIndex >= params.rounds) {
        // Last round played: the session finishes.
        return { ...state, phase: 'results', roundOutcome: null };
      }

      const passed = state.roundOutcome === 'passed';
      const adaptive = adaptiveRoundParams(state.difficulty, params, passed);
      const rng = createRng(state.seed);
      const round = generateRound({
        rng,
        roundIndex: nextIndex,
        optionsCount: adaptive.optionsCount,
        minWordLength: adaptive.minWordLength,
        maxWordLength: adaptive.maxWordLength,
        prevAnswer: state.currentRound?.answer ?? null,
      });

      return {
        ...state,
        phase: 'play',
        roundIndex: nextIndex,
        currentRound: round,
        placedTileIndices: [],
        selectedIndex: -1,
        submitted: false,
        roundOutcome: null,
        prevAnswer: state.currentRound?.answer ?? null,
        // Update params in profile for adaptive escalation.
        ...(state.difficulty === 'adaptive'
          ? {
              profile: {
                ...state.profile,
                parameters: {
                  ...state.profile.parameters,
                  optionsCount: adaptive.optionsCount,
                  minWordLength: adaptive.minWordLength,
                  maxWordLength: adaptive.maxWordLength,
                },
              },
            }
          : {}),
      };
    }

    case 'pause': {
      if (state.paused || state.phase === 'results' || state.phase === 'intro') {
        return state;
      }
      return { ...state, continuationEpoch: state.continuationEpoch + 1, paused: true };
    }

    case 'resume': {
      return state.paused ? { ...state, continuationEpoch: state.continuationEpoch + 1, paused: false } : state;
    }

    case 'tutorial-open': {
      return state.tutorialOpen === true ? state : { ...state, tutorialOpen: true, continuationEpoch: state.continuationEpoch + 1 };
    }

    case 'tutorial-close': {
      return state.tutorialOpen === false ? state : { ...state, tutorialOpen: false, continuationEpoch: state.continuationEpoch + 1 };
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
      const params = wordScrambleParamsFromProfile(state.profile);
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
          longestWord: Math.max(state.stats.longestWord, params.maxWordLength),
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
      return { ...state, difficulty, seedOverride };
    }

    default: {
      // 075: the switch above has narrowed `action` to the members with
      // no `case`, so passing it here IS the exhaustiveness ASSERTION —
      // add a case and this stops compiling, naming the member. At
      // runtime the branch is reachable only for a value outside the
      // declared union, and it throws rather than silently returning the
      // current state: a dropped transition with no symptom at all is
      // worse than a loud construction bug.
      return assertExhaustive(action, 'language-word-scramble');

    }
  }
}

/** Helper: compute the perfect session score from params. */
function perfectSessionScore(params: { rounds: number; maxWordLength: number }): number {
  let total = 0;
  for (let i = 0; i < params.rounds; i += 1) {
    total += roundScore(params.maxWordLength);
  }
  return total;
}
