/**
 * Pure game state machine for the Reaction Time game.
 *
 * Every transition is a pure function of `(state, action)` — no timers, no
 * side effects — so the whole loop (including the QA force paths) is unit
 * testable without a UI. The screen owns the side effects: the GO-signal and
 * timeout timers, the SDK `SessionLifecycle`, tutorial state, and persistence.
 *
 * Timing invariants:
 * - `delayMs` (wait before GO) is generated deterministically per round.
 * - `goAtMs` is the monotonic clock reading at the moment GO is displayed; the
 *   screen captures it when the GO timer fires. Reaction time is
 *   `clock.now() - goAtMs` at tap time, so timer jitter never distorts a
 *   measured reaction.
 *
 * Go/No-Go (v1.1): some rounds carry a NO-GO stimulus (`isNoGoRound`, drawn
 * from the seed). Tapping it is a false-start-class penalty — it consumes the
 * shared false-start budget and can abort the session — while surviving the
 * withhold window scores like a passed round (`withheld`). Withholds never
 * enter the reaction list, so median/best/mean stay pure GO-trial measures.
 *
 * QA force actions (`qa/*`) only reshape state; the screen gates their entry
 * points behind `isDevBuild()` and the hooks call `assertDevOnly()` (see
 * hooks.ts), so production builds never expose them.
 */
import { createRng, isDifficultyLevel, assertExhaustive } from '@/sdk';

import {
  nextDelayMinMs,
  resolveSpeedDifficulty,
  speedParamsFromProfile,
} from './difficulty';
import { generateRoundDelay, isNoGoRound } from './generator';
import { bestOf, meanOf, medianOf, perfectSessionScore, roundScore, WITHHELD_ROUND_SCORE } from './scoring';
import { INITIAL_STATS, createInitialSpeedState } from './types';
import type { SpeedAction, SpeedGameState, SpeedStats } from './types';

export { createInitialSpeedState };

export function speedGameReducer(
  state: SpeedGameState,
  action: SpeedAction,
): SpeedGameState {
  if ('stamp' in action && action.stamp !== undefined && (
    action.stamp.sessionId !== state.sessionId ||
    action.stamp.roundIndex !== state.roundIndex ||
    action.stamp.inputEpoch !== state.inputEpoch
  )) return state;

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
      const profile = resolveSpeedDifficulty(state.difficulty);
      const params = speedParamsFromProfile(profile);
      const rng = createRng(action.seed);
      const delayMinMs = params.minDelayMs;
      const delayMs = generateRoundDelay({
        rng,
        roundIndex: 0,
        minDelayMs: delayMinMs,
        maxDelayMs: params.maxDelayMs,
      });
      const isNoGo = isNoGoRound({
        rng: createRng(action.seed),
        roundIndex: 0,
        noGoProbability: params.noGoProbability,
      });
      return {
        ...state,
        phase: 'wait',
        paused: false,
        profile,
        seed: action.seed,
        sessionId: action.sessionId,
        startedAtMs: action.startedAtMs,
        completedAtMs: null,
        activeDurationMs: 0,
        pausedDurationMs: 0,
        roundIndex: 0,
        inputEpoch: state.inputEpoch + 1,
        waitAtMs: action.nowMs ?? null,
        delayMinMs,
        delayMs,
        isNoGoRound: isNoGo,
        goAtMs: null,
        goOnsetCommitted: false,
        roundOutcome: null,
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

    case 'go': {
      if (state.paused || state.phase !== 'wait') {
        return state;
      }
      if (state.waitAtMs !== null && action.goAtMs < state.waitAtMs + state.delayMs) return state;
      // The waiting trigger's queued press must not become a reaction to a
      // signal the player had not seen when that handler was rendered.
      return {
        ...state,
        phase: 'go',
        goAtMs: action.goAtMs,
        goOnsetCommitted: false,
        inputEpoch: state.inputEpoch + 1,
      };
    }

    case 'commit-go-onset': {
      if (state.paused || state.phase !== 'go' || state.goOnsetCommitted) {
        return state;
      }
      return {
        ...state,
        goAtMs: action.goAtMs,
        goOnsetCommitted: true,
      };
    }

    case 'tap': {
      if (state.paused || state.phase !== 'go' || state.profile === null || state.goAtMs === null) {
        return state;
      }
      const params = speedParamsFromProfile(state.profile);
      // A reading at/after the response window is not a reaction: the expiry
      // timer owns the resolution (timeout on a GO round, a correct withhold on
      // a NO-GO round). Mirrors the deadline guard in the other timed games
      // (tap-rush/order-sweep/quick-compare) so an overdue timer callback can
      // never let a late tap corrupt the reaction statistics.
      if (action.rtMs < 0 || action.rtMs >= params.timeoutMs || !Number.isFinite(action.rtMs)) {
        return state;
      }
      // NO-GO stimulus displayed: tapping it is a false-start-class penalty.
      // It consumes the shared budget (and can abort the session); no reaction
      // is recorded because inhibition, not speed, is what is scored here.
      if (state.isNoGoRound) {
        const falseStarts = state.stats.falseStarts + 1;
        const baseStats: SpeedStats = {
          ...state.stats,
          roundsPlayed: state.stats.roundsPlayed + 1,
          falseStarts,
          noGoTrials: state.stats.noGoTrials + 1,
          noGoHits: state.stats.noGoHits + 1,
        };
        if (falseStarts > params.falseStartBudget) {
          // Budget exhausted: the session ends immediately (early abort),
          // mirroring the pre-GO false-start contract.
          return {
            ...state,
            phase: 'results',
            paused: false,
            roundOutcome: null,
            stats: { ...baseStats, falseStartAborted: true },
          };
        }
        return {
          ...state,
          phase: 'roundResult',
          roundOutcome: 'no-go-false-start',
          stats: baseStats,
        };
      }
      const reactions = [...state.stats.reactions, action.rtMs];
      const passed = action.rtMs <= params.passMs;
      const stats: SpeedStats = {
        ...state.stats,
        reactions,
        roundsPlayed: state.stats.roundsPlayed + 1,
        roundsPassed: state.stats.roundsPassed + (passed ? 1 : 0),
        falseStarts: state.stats.falseStarts,
        timeouts: state.stats.timeouts,
        bestReactionMs: bestOf(reactions),
        medianReactionMs: medianOf(reactions),
        meanReactionMs: meanOf(reactions),
        falseStartAborted: state.stats.falseStartAborted,
        score: state.stats.score + roundScore(action.rtMs, params.targetMs, params.passMs),
      };
      return {
        ...state,
        phase: 'roundResult',
        roundOutcome: passed ? 'passed' : 'failed',
        stats,
      };
    }

    case 'false-start': {
      if (state.paused || state.phase !== 'wait' || state.profile === null) {
        return state;
      }
      const params = speedParamsFromProfile(state.profile);
      const falseStarts = state.stats.falseStarts + 1;
      if (falseStarts > params.falseStartBudget) {
        // Budget exhausted: the session ends immediately (early abort).
        return {
          ...state,
          phase: 'results',
          paused: false,
          roundOutcome: null,
          stats: {
            ...state.stats,
            roundsPlayed: state.stats.roundsPlayed + 1,
            falseStarts,
            falseStartAborted: true,
          },
        };
      }
      return {
        ...state,
        phase: 'roundResult',
        roundOutcome: 'false-start',
        stats: {
          ...state.stats,
          roundsPlayed: state.stats.roundsPlayed + 1,
          falseStarts,
        },
      };
    }

    case 'round-timeout': {
      if (state.paused || state.phase !== 'go') {
        return state;
      }
      if (action.nowMs !== undefined && (state.goAtMs === null || state.profile === null ||
        action.nowMs < state.goAtMs + speedParamsFromProfile(state.profile).timeoutMs)) return state;
      // On a NO-GO round the withhold window expiring without a tap is
      // SUCCESS: score it like a passed round (no reaction sample).
      if (state.isNoGoRound) {
        return {
          ...state,
          phase: 'roundResult',
          roundOutcome: 'withheld',
          stats: {
            ...state.stats,
            roundsPlayed: state.stats.roundsPlayed + 1,
            roundsPassed: state.stats.roundsPassed + 1,
            score: state.stats.score + WITHHELD_ROUND_SCORE,
            noGoTrials: state.stats.noGoTrials + 1,
            noGoWithheld: state.stats.noGoWithheld + 1,
          },
        };
      }
      return {
        ...state,
        phase: 'roundResult',
        roundOutcome: 'timeout',
        stats: {
          ...state.stats,
          roundsPlayed: state.stats.roundsPlayed + 1,
          timeouts: state.stats.timeouts + 1,
        },
      };
    }

    case 'next-round': {
      if (state.paused || state.phase !== 'roundResult' || state.profile === null || state.difficulty === null) {
        return state;
      }
      const params = speedParamsFromProfile(state.profile);
      const nextIndex = state.roundIndex + 1;
      if (nextIndex >= params.rounds) {
        // Last round played: the session finishes; the screen completes the
        // lifecycle and persists in an effect watching the `results` phase.
        return { ...state, phase: 'results', roundOutcome: null };
      }
      // A correctly withheld NO-GO is a success (scored as a pass): counting it
      // as a failure made correct inhibition loosen adaptive difficulty.
      const passed = state.roundOutcome === 'passed' || state.roundOutcome === 'withheld';
      const delayMinMs = nextDelayMinMs(state.delayMinMs, passed, state.difficulty, params);
      const delayMs = generateRoundDelay({
        rng: createRng(state.seed),
        roundIndex: nextIndex,
        minDelayMs: delayMinMs,
        maxDelayMs: params.maxDelayMs,
      });
      return {
        ...state,
        phase: 'wait',
        roundIndex: nextIndex,
        inputEpoch: state.inputEpoch + 1,
        waitAtMs: action.nowMs ?? null,
        delayMinMs,
        delayMs,
        isNoGoRound: isNoGoRound({
          rng: createRng(state.seed),
          roundIndex: nextIndex,
          noGoProbability: params.noGoProbability,
        }),
        goAtMs: null,
        goOnsetCommitted: false,
        roundOutcome: null,
      };
    }

    case 'pause': {
      if (state.paused || state.phase === 'results' || state.phase === 'intro') {
        return state;
      }
      return { ...state, paused: true, inputEpoch: state.inputEpoch + 1 };
    }

    case 'resume': {
      if (!state.paused) return state;
      const pausedMs = Math.max(0, action.pausedMs ?? 0);
      return {
        ...state,
        paused: false,
        // `goAtMs` is a monotonic timestamp. Shift it by the paused span so
        // the response measurement excludes background/overlay time while
        // preserving the remaining reaction budget.
        goAtMs: state.goAtMs === null ? null : state.goAtMs + pausedMs,
        waitAtMs: state.waitAtMs === null ? null : state.waitAtMs + pausedMs,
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
      // Dev-only entry point (screen gates it); the reducer only shapes state.
      if (state.phase === 'results' || state.phase === 'intro' || state.profile === null) {
        return state;
      }
      const params = speedParamsFromProfile(state.profile);
      // "All perfect reactions": every round reacted at target speed.
      const reactions = Array.from({ length: params.rounds }, () => params.targetMs);
      return {
        ...state,
        phase: 'results',
        paused: false,
        delayMinMs:
          state.difficulty === 'adaptive'
            ? (params.minDelayBoundMs ?? params.minDelayMs)
            : state.delayMinMs,
        roundOutcome: null,
        forced: true,
        stats: {
          reactions,
          roundsPlayed: params.rounds,
          roundsPassed: params.rounds,
          falseStarts: 0,
          timeouts: 0,
          noGoTrials: 0,
          noGoWithheld: 0,
          noGoHits: 0,
          bestReactionMs: params.targetMs,
          medianReactionMs: params.targetMs,
          meanReactionMs: params.targetMs,
          falseStartAborted: false,
          score: perfectSessionScore(params),
        },
      };
    }

    case 'qa/force-lose': {
      if (state.phase === 'results' || state.phase === 'intro' || state.profile === null) {
        return state;
      }
      // False-start storm: the session ends aborted with no valid reactions.
      const params = speedParamsFromProfile(state.profile);
      return {
        ...state,
        phase: 'results',
        paused: false,
        delayMinMs:
          state.difficulty === 'adaptive'
            ? (params.minDelayBoundMs ?? params.minDelayMs)
            : state.delayMinMs,
        roundOutcome: null,
        forced: true,
        stats: {
          reactions: [],
          roundsPlayed: params.rounds,
          roundsPassed: 0,
          falseStarts: params.falseStartBudget + 1,
          timeouts: 0,
          noGoTrials: 0,
          noGoWithheld: 0,
          noGoHits: 0,
          bestReactionMs: null,
          medianReactionMs: null,
          meanReactionMs: null,
          falseStartAborted: true,
          score: 0,
        },
      };
    }

    case 'qa/force-timeout': {
      // Dev-only per-round shortcut: the current wait/go round fails as a
      // timeout. Does not end the session, so `forced` stays untouched.
      if (state.phase !== 'wait' && state.phase !== 'go') {
        return state;
      }
      return {
        ...state,
        phase: 'roundResult',
        roundOutcome: 'timeout',
        stats: {
          ...state.stats,
          roundsPlayed: state.stats.roundsPlayed + 1,
          timeouts: state.stats.timeouts + 1,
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
      return assertExhaustive(action, 'speed-reaction-time');

    }
  }
}
