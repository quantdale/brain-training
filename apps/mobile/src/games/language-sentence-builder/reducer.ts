/**
 * Pure game state machine for the Sentence Builder game.
 *
 * Every transition is a pure function of `(state, action)` — no timers, no
 * side effects — so the whole loop (including the QA force paths) is unit
 * testable without a UI. The screen owns the side effects: the SDK
 * `SessionLifecycle`, auto-pause on backgrounding, tutorial state, and
 * persistence.
 *
 * QA force actions (`qa/*`) only reshape state; the screen gates their entry
 * points behind `isDevBuild()` and the hooks call `assertDevOnly()`.
 */
import { createRng, isDifficultyLevel, assertExhaustive } from "@/sdk";

import { generateRound } from "./generator";
import { SENTENCE_BANK } from "./content/sentence-bank";
import {
  nextWordRange,
  paramsFromProfile,
  resolveSentenceBuilderDifficulty,
} from "./difficulty";
import { bestPositionAccuracy, computeRoundScoreForOrders } from "./scoring";
import { INITIAL_STATS, createInitialState } from "./types";
import type {
  SentenceBuilderAction,
  SentenceBuilderDifficultyParams,
  SentenceBuilderState,
  SentenceBuilderStats,
} from "./types";

export { createInitialState };

/**
 * Advance a stat object by a completed round.
 */
function advanceStats(
  prev: SentenceBuilderStats,
  points: number,
  passed: boolean,
  wordCount: number,
  tapCount: number,
  positionAccuracy: number,
): SentenceBuilderStats {
  const streak = passed ? prev.streak + 1 : 0;
  return {
    score: prev.score + points,
    roundsPlayed: prev.roundsPlayed + 1,
    roundsPassed: prev.roundsPassed + (passed ? 1 : 0),
    bestStreak: Math.max(prev.bestStreak, streak),
    streak,
    longestSentence: Math.max(prev.longestSentence, wordCount),
    totalWords: prev.totalWords + wordCount,
    totalTaps: prev.totalTaps + tapCount,
    correctTaps: prev.correctTaps + Math.round(positionAccuracy * wordCount),
    accuracySum: prev.accuracySum + positionAccuracy,
  };
}

export function sentenceBuilderReducer(
  state: SentenceBuilderState,
  action: SentenceBuilderAction,
): SentenceBuilderState {
  switch (action.type) {
    case "select-difficulty": {
      if (state.phase !== "intro") {
        return state;
      }
      return { ...state, difficulty: action.level };
    }

    case "start-session": {
      if (state.difficulty === null) {
        return state;
      }
      const profile = resolveSentenceBuilderDifficulty(state.difficulty);
      const params = paramsFromProfile(profile);
      const rng = createRng(action.seed);
      const { scrambled, sentence } = generateRound({
        rng,
        roundIndex: 0,
        bank: SENTENCE_BANK,
        minWords: params.minWords,
        maxWords: params.maxWords,
        prevCategory: null,
        usedCategories: [],
      });

      return {
        ...state,
        phase: "puzzle",
        paused: false,
        profile,
        seed: action.seed,
        sessionId: action.sessionId,
        startedAtMs: action.startedAtMs,
        completedAtMs: null,
        activeDurationMs: 0,
        pausedDurationMs: 0,
        roundIndex: 0,
        roundStartActiveMs: 0,
        scrambled,
        taps: [],
        inputIndex: 0,
        roundOutcome: null,
        roundPoints: 0,
        prevCategory: sentence.category,
        usedSentenceTexts: [sentence.text],
        stats: { ...INITIAL_STATS },
        forced: false,
        xp: 0,
        normalized: null,
        persistState: "idle",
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

    case "tap-word": {
      if (
        state.phase !== "puzzle" ||
        state.paused ||
        state.profile === null ||
        state.scrambled === null
      ) {
        return state;
      }
      // Native input may arrive before an overdue JS timeout. Only lifecycle
      // active time owns the deadline; never award a tap at or after it.
      if (action.atActiveMs - state.roundStartActiveMs >= paramsFromProfile(state.profile).timeBudgetMs) {
        return sentenceBuilderReducer(state, { type: "timer-expired", atActiveMs: action.atActiveMs });
      }
      const { scrambled } = state;

      const tappedScrambledIndex = action.index;
      if (
        !Number.isInteger(tappedScrambledIndex) ||
        tappedScrambledIndex < 0 ||
        tappedScrambledIndex >= scrambled.scrambled.length ||
        state.taps.includes(tappedScrambledIndex)
      ) {
        return state;
      }

      // Recoverable magnetic rail: never instant-fail on a single mis-tap.
      // Append the word to the sentence rail; if all words are placed AND the
      // completed order matches an accepted order, auto-complete as passed.
      // Otherwise remain in puzzle phase so the player can tap-to-return,
      // Undo, Clear, or explicitly submit via Check.
      const newTaps = [...state.taps, tappedScrambledIndex];
      const nextInputIndex = newTaps.length;

      if (nextInputIndex === scrambled.original.length) {
        const playerOrder = newTaps.map((i) => scrambled.scrambled[i]);
        const { points, passed } = computeRoundScoreForOrders(
          scrambled.acceptedOrders,
          playerOrder,
        );
        if (passed) {
          const accuracy = bestPositionAccuracy(scrambled.acceptedOrders, playerOrder);
          const wordCount = scrambled.original.length;
          const stats = advanceStats(
            state.stats,
            points,
            true,
            wordCount,
            newTaps.length,
            accuracy,
          );
          return {
            ...state,
            phase: "roundResult",
            roundOutcome: "passed",
            roundPoints: points,
            taps: newTaps,
            inputIndex: nextInputIndex,
            stats,
          };
        }
      }

      return {
        ...state,
        taps: newTaps,
        inputIndex: nextInputIndex,
      };
    }

    case "unplace-word": {
      if (state.phase !== "puzzle" || state.paused || state.scrambled === null) {
        return state;
      }
      if (
        !Number.isInteger(action.railIndex) ||
        action.railIndex < 0 ||
        action.railIndex >= state.taps.length
      ) {
        return state;
      }
      const nextTaps = [
        ...state.taps.slice(0, action.railIndex),
        ...state.taps.slice(action.railIndex + 1),
      ];
      return {
        ...state,
        taps: nextTaps,
        inputIndex: nextTaps.length,
      };
    }

    case "undo-word": {
      if (state.phase !== "puzzle" || state.paused || state.taps.length === 0) {
        return state;
      }
      const nextTaps = state.taps.slice(0, -1);
      return {
        ...state,
        taps: nextTaps,
        inputIndex: nextTaps.length,
      };
    }

    case "clear-words": {
      if (state.phase !== "puzzle" || state.paused || state.taps.length === 0) {
        return state;
      }
      return {
        ...state,
        taps: [],
        inputIndex: 0,
      };
    }

    case "submit-sentence": {
      if (
        state.phase !== "puzzle" ||
        state.paused ||
        state.profile === null ||
        state.scrambled === null ||
        state.taps.length === 0
      ) {
        return state;
      }
      if (action.atActiveMs - state.roundStartActiveMs >= paramsFromProfile(state.profile).timeBudgetMs) {
        return sentenceBuilderReducer(state, { type: "timer-expired", atActiveMs: action.atActiveMs });
      }
      const { scrambled } = state;
      const playerOrder = state.taps.map((i) => scrambled.scrambled[i]);
      const { points, passed } = computeRoundScoreForOrders(
        scrambled.acceptedOrders,
        playerOrder,
      );
      const accuracy = bestPositionAccuracy(scrambled.acceptedOrders, playerOrder);
      const wordCount = scrambled.original.length;
      const stats = advanceStats(
        state.stats,
        points,
        passed,
        wordCount,
        state.taps.length,
        accuracy,
      );
      return {
        ...state,
        phase: "roundResult",
        roundOutcome: passed ? "passed" : points > 0 ? "partial" : "failed",
        roundPoints: points,
        stats,
      };
    }

    case "timer-expired": {
      if (state.phase !== "puzzle" || state.paused || state.scrambled === null || state.profile === null) {
        return state;
      }
      if (action.atActiveMs - state.roundStartActiveMs < paramsFromProfile(state.profile).timeBudgetMs) {
        return state;
      }
      // Timer expired: round fails.
      const wordCount = state.scrambled.original.length;
      const playerOrder = state.taps.map((index) => state.scrambled!.scrambled[index]);
      const accuracy = bestPositionAccuracy(state.scrambled.acceptedOrders, playerOrder);
      const stats = advanceStats(state.stats, 0, false, wordCount, state.taps.length, accuracy);
      return {
        ...state,
        phase: "roundResult",
        roundOutcome: "failed",
        roundPoints: 0,
        stats,
      };
    }

    case "next-round": {
      if (
        state.phase !== "roundResult" ||
        state.paused ||
        state.profile === null ||
        state.difficulty === null
      ) {
        return state;
      }
      const params = paramsFromProfile(state.profile);
      const nextIndex = state.roundIndex + 1;

      if (nextIndex >= params.rounds) {
        return { ...state, phase: "results", roundOutcome: null };
      }

      const rng = createRng(state.seed);
      const usedCategories =
        state.prevCategory !== null ? [state.prevCategory] : [];

      // Adaptive escalation: a passed round tightens the word range upward for
      // the next sentence (fixed levels keep their range).
      const nextRange = nextWordRange(
        params.minWords,
        params.maxWords,
        state.roundOutcome === "passed",
        state.difficulty,
      );

      const { scrambled: newScrambled, sentence: newSentence } = generateRound({
        rng,
        roundIndex: nextIndex,
        bank: SENTENCE_BANK,
        minWords: nextRange.minWords,
        maxWords: nextRange.maxWords,
        prevCategory: state.prevCategory,
        usedCategories,
        usedSentenceTexts: state.usedSentenceTexts,
      });

      return {
        ...state,
        phase: "puzzle",
        roundIndex: nextIndex,
        roundStartActiveMs: action.startActiveMs,
        scrambled: newScrambled,
        taps: [],
        inputIndex: 0,
        roundOutcome: null,
        roundPoints: 0,
        prevCategory: newSentence.category,
        usedSentenceTexts: [...state.usedSentenceTexts, newSentence.text],
        // Persist the escalated range on the profile so the session's raw
        // result records the difficulty actually reached.
        ...(state.difficulty === "adaptive"
          ? {
              profile: {
                ...state.profile,
                parameters: {
                  ...state.profile.parameters,
                  minWords: nextRange.minWords,
                  maxWords: nextRange.maxWords,
                },
              },
            }
          : {}),
      };
    }

    case "pause": {
      if (
        state.paused ||
        state.phase === "results" ||
        state.phase === "intro"
      ) {
        return state;
      }
      return { ...state, paused: true };
    }

    case "resume": {
      return state.paused ? { ...state, paused: false } : state;
    }

    case "tutorial-open": {
      return { ...state, tutorialOpen: true };
    }

    case "tutorial-close": {
      return { ...state, tutorialOpen: false };
    }

    case "session-finalized": {
      return {
        ...state,
        xp: action.xp,
        normalized: action.normalized,
        activeDurationMs: action.activeDurationMs,
        pausedDurationMs: action.pausedDurationMs,
        completedAtMs: action.completedAtMs,
      };
    }

    case "persistence-started": {
      return { ...state, persistState: "started" };
    }

    case "persistence-succeeded": {
      return { ...state, persistState: "succeeded" };
    }

    case "persistence-failed": {
      return { ...state, persistState: "failed", lastError: action.message };
    }

    case "completion-outcome-received": {
      return {
        ...state,
        authoritativeXp: action.xp,
        authoritativeCurrency: action.currency,
        authoritativeDeltas: action.deltas,
      };
    }

    case "qa/force-win": {
      if (
        state.phase === "results" ||
        state.phase === "intro" ||
        state.profile === null
      ) {
        return state;
      }
      const params = paramsFromProfile(state.profile);
      const rounds = params.rounds;
      return {
        ...state,
        phase: "results",
        paused: false,
        roundOutcome: null,
        forced: true,
        stats: {
          ...state.stats,
          score: perfectSessionScoreFromParams(params),
          roundsPlayed: rounds,
          roundsPassed: rounds,
          bestStreak: rounds,
          streak: rounds,
        },
      };
    }

    case "qa/force-lose": {
      if (
        state.phase === "results" ||
        state.phase === "intro" ||
        state.profile === null
      ) {
        return state;
      }
      const currentRoundCounted = state.phase === "roundResult" ? 0 : 1;
      return {
        ...state,
        phase: "results",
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

    case "qa/force-state": {
      if (state.phase !== "intro") {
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
      return assertExhaustive(action, 'language-sentence-builder');

    }
  }
}

/** Helper: perfect session score from params. */
function perfectSessionScoreFromParams(
  params: SentenceBuilderDifficultyParams,
): number {
  let total = 0;
  for (let i = 0; i < params.rounds; i += 1) {
    const avgWords = Math.round((params.minWords + params.maxWords) / 2);
    total += 100 + 10 * avgWords;
  }
  return total;
}
