import { createRng, isDifficultyLevel, assertExhaustive } from "@/sdk";

import {
  nextItemMs,
  nextSignalCount,
  prospectiveCueParamsFromProfile,
  resolveProspectiveCueDifficulty,
} from "./difficulty";
import { generateRound } from "./generator";
import { itemPoints, perfectSessionScore } from "./scoring";
import {
  ownsContinuation,
  ownsItemCue,
  INITIAL_STATS,
  createInitialProspectiveCueState,
} from './types';
import type {
  ItemResponse,
  LastItemOutcome,
  ProspectiveCueAction,
  ProspectiveCueGameState,
  ProspectiveCueStats,
} from "./types";

export { createInitialProspectiveCueState };

function openRound(
  state: ProspectiveCueGameState,
  roundIndex: number,
  signalCount: number,
  itemMs: number,
): ProspectiveCueGameState {
  const rng = createRng(state.seed);
  const prevActive =
    roundIndex === 0 ? null : state.round?.activeSignalIds ?? null;
  const round = generateRound({
    rng,
    roundIndex,
    signalCount,
    streamLen: prospectiveCueParamsFromProfile(state.profile!).streamLen,
    prevActiveSignalIds: prevActive,
  });
  return {
    ...state,
    phase: "briefing",
    paused: false,
    roundIndex,
    signalCount,
    itemMs,
    round,
    prevActiveSignalIds: prevActive ?? [],
    itemIndex: 0,
    roundSignalTotal: 0,
    roundSignalHits: 0,
    roundFalseAlarms: 0,
    lastItem: null,
    roundScored: false,
    roundOutcome: null,
  };
}

function resolveItem(
  state: ProspectiveCueGameState,
  response: ItemResponse,
  elapsedFraction: number,
): ProspectiveCueGameState {
  const { round } = state;
  if (round === null || state.itemIndex >= round.items.length) {
    return state;
  }
  const item = round.items[state.itemIndex];
  const correct =
    (item.isSignal && response === "signal") ||
    (!item.isSignal && response === "go");
  const lastItem: LastItemOutcome = {
    itemIndex: state.itemIndex,
    wasSignal: item.isSignal,
    response,
    correct,
  };
  const points = itemPoints(item.isSignal, response, elapsedFraction);

  const roundSignalTotal = state.roundSignalTotal + (item.isSignal ? 1 : 0);
  const roundSignalHits =
    state.roundSignalHits + (item.isSignal && response === "signal" ? 1 : 0);
  const roundFalseAlarms =
    state.roundFalseAlarms +
    (!item.isSignal && response === "signal" ? 1 : 0);

  const stats: ProspectiveCueStats = {
    ...state.stats,
    score: Math.max(0, state.stats.score + points),
    totalItems: state.stats.totalItems + 1,
    totalSignals: state.stats.totalSignals + (item.isSignal ? 1 : 0),
    signalHits: state.stats.signalHits + (item.isSignal && response === "signal" ? 1 : 0),
    falseAlarms: state.stats.falseAlarms + (!item.isSignal && response === "signal" ? 1 : 0),
    correctResponses: state.stats.correctResponses + (correct ? 1 : 0),
    goMisses: state.stats.goMisses + (!item.isSignal && response === "timeout" ? 1 : 0),
  };

  if (state.itemIndex + 1 >= round.items.length) {
    const passed = roundSignalHits === roundSignalTotal && roundFalseAlarms === 0;
    const streak = passed ? state.stats.streak + 1 : 0;
    return {
      ...state,
      phase: "roundResult",
      roundSignalTotal,
      roundSignalHits,
      roundFalseAlarms,
      lastItem,
      roundScored: true,
      roundOutcome: passed ? "passed" : "failed",
      stats: {
        ...stats,
        roundsPlayed: stats.roundsPlayed + 1,
        roundsPassed: stats.roundsPassed + (passed ? 1 : 0),
        bestStreak: Math.max(stats.bestStreak, streak),
        streak,
      },
    };
  }

  return {
    ...state,
    itemIndex: state.itemIndex + 1,
    roundSignalTotal,
    roundSignalHits,
    roundFalseAlarms,
    lastItem,
    stats,
  };
}

export function prospectiveCueGameReducer(
  state: ProspectiveCueGameState,
  action: ProspectiveCueAction,
): ProspectiveCueGameState {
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
      const profile = resolveProspectiveCueDifficulty(state.difficulty);
      const params = prospectiveCueParamsFromProfile(profile);
      return openRound(
        {
          ...state,
          continuationEpoch: state.continuationEpoch + 1,
          profile,
          seed: action.seed,
          sessionId: action.sessionId,
          startedAtMs: action.startedAtMs,
          completedAtMs: null,
          activeDurationMs: 0,
          pausedDurationMs: 0,
          stats: { ...INITIAL_STATS },
          forced: false,
          xp: 0,
          normalized: null,
          persistState: "idle",
          lastError: null,
          authoritativeXp: null,
          authoritativeCurrency: null,
          authoritativeDeltas: [],
        },
        0,
        params.initialSignalCount,
        params.initialItemMs,
      );
    }

    case "briefing-done": {
      if (state.phase !== "briefing" || state.paused || state.tutorialOpen) {
        return state;
      }
      return { ...state, phase: "stream", itemIndex: 0, lastItem: null };
    }

    case "respond": {
      if (
        state.phase !== "stream" ||
        state.paused ||
        state.tutorialOpen ||
        state.roundScored ||
        action.itemIndex !== state.itemIndex ||
        (action.stamp !== undefined && !ownsItemCue(state, action.stamp))
      ) {
        return state;
      }
      return resolveItem(state, action.kind, action.elapsedFraction);
    }

    case "item-timeout": {
      if (
        state.phase !== "stream" ||
        state.paused ||
        state.tutorialOpen ||
        state.roundScored ||
        action.itemIndex !== state.itemIndex ||
        (action.stamp !== undefined && !ownsItemCue(state, action.stamp))
      ) {
        return state;
      }
      return resolveItem(state, "timeout", 1);
    }

    case "next-round": {
      if (!ownsContinuation(state, action.stamp)) {
        return state;
      }
      if (
        state.phase !== "roundResult" ||
        state.profile === null ||
        state.difficulty === null
      ) {
        return state;
      }
      const params = prospectiveCueParamsFromProfile(state.profile);
      const nextIndex = state.roundIndex + 1;
      if (nextIndex >= params.rounds) {
        return { ...state, phase: "results", roundOutcome: null };
      }
      const passed = state.roundOutcome === "passed";
      return openRound(
        state,
        nextIndex,
        nextSignalCount(
          state.signalCount,
          passed,
          state.difficulty,
          params,
        ),
        nextItemMs(state.itemMs, passed, params),
      );
    }

    case "pause": {
      if (
        state.paused ||
        state.phase === "results" ||
        state.phase === "intro"
      ) {
        return state;
      }
      return { ...state, continuationEpoch: state.continuationEpoch + 1, paused: true };
    }

    case "resume": {
      return state.paused ? { ...state, continuationEpoch: state.continuationEpoch + 1, paused: false } : state;
    }

    case "tutorial-open": {
      return state.tutorialOpen ? state : { ...state, continuationEpoch: state.continuationEpoch + 1, tutorialOpen: true };
    }

    case "tutorial-close": {
      return !state.tutorialOpen ? state : { ...state, continuationEpoch: state.continuationEpoch + 1, tutorialOpen: false };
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
      const params = prospectiveCueParamsFromProfile(state.profile);
      let totalSignals = 0;
      let totalItems = 0;
      for (let round = 0; round < params.rounds; round += 1) {
        const count = Math.min(
          params.maxSignalCount,
          params.initialSignalCount + round,
        );
        totalSignals += count;
        totalItems += params.streamLen;
      }
      return {
        ...state,
        phase: "results",
        paused: false,
        roundOutcome: null,
        roundScored: true,
        forced: true,
        stats: {
          ...state.stats,
          score: perfectSessionScore(params),
          roundsPlayed: params.rounds,
          roundsPassed: params.rounds,
          bestStreak: params.rounds,
          streak: params.rounds,
          totalSignals,
          signalHits: totalSignals,
          falseAlarms: 0,
          totalItems,
          correctResponses: totalItems,
          goMisses: 0,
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
      return assertExhaustive(action, 'memory-prospective-cue');

    }
  }
}
