/**
 * Pure game state machine for the Speed Color Match game.
 *
 * Every transition is a pure function of `(state, action)` — no timers, no
 * side effects — so the whole loop (including the QA force paths) is unit
 * testable without a UI. The screen owns the side effects: stimulus timeout
 * timers, the SDK `SessionLifecycle`, tutorial state, and persistence.
 *
 * QA force actions (`qa/*`) only reshape state; the screen gates their entry
 * points behind `isDevBuild()` and the hooks call `assertDevOnly()` (see
 * hooks.ts), so production builds never expose them.
 */
import { createRng, isDifficultyLevel, assertExhaustive } from '@/sdk';

import {
  nextIncongruentRatio,
  resolveSpeedColorMatchDifficulty,
  speedColorMatchParamsFromProfile,
} from './difficulty';
import { generateTrials } from './generator';
import { trialScore, streakBonus } from './scoring';
import {
  INITIAL_STATS,
  createInitialSpeedColorMatchState,
} from './types';
import type {
  SpeedColorMatchAction,
  SpeedColorMatchGameState,
  SpeedColorMatchStats,
} from './types';

export { createInitialSpeedColorMatchState };

export function speedColorMatchReducer(
  state: SpeedColorMatchGameState,
  action: SpeedColorMatchAction,
): SpeedColorMatchGameState {
  if ('stamp' in action && action.stamp !== undefined && (
    action.stamp.sessionId !== state.sessionId ||
    action.stamp.trialIndex !== state.trialIndex ||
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
      const profile = resolveSpeedColorMatchDifficulty(state.difficulty);
      const params = speedColorMatchParamsFromProfile(profile);
      const rng = createRng(action.seed);
      const incongruentCount = Math.round(params.trials * params.incongruentRatio);
      const trials = generateTrials({
        rng,
        totalTrials: params.trials,
        incongruentCount,
      });
      return {
        ...state,
        phase: 'trial',
        paused: false,
        profile,
        seed: action.seed,
        sessionId: action.sessionId,
        startedAtMs: action.startedAtMs,
        completedAtMs: null,
        activeDurationMs: 0,
        pausedDurationMs: 0,
        trialIndex: 0,
        inputEpoch: state.inputEpoch + 1,
        trials,
        trialShownAtMs: null,
        currentTrialOutcome: null,
        currentReactionMs: null,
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

    case 'trial-shown': {
      if (state.phase !== 'trial' || state.paused || state.trialShownAtMs !== null) {
        return state;
      }
      return {
        ...state,
        trialShownAtMs: action.shownAtMs,
        currentTrialOutcome: null,
        currentReactionMs: null,
      };
    }

    case 'tap-color': {
      if (state.phase !== 'trial' || state.paused || state.profile === null || state.trialShownAtMs === null) {
        return state;
      }
      const trial = state.trials[state.trialIndex];
      if (!trial) return state;

      const correct = action.color === trial.swatchColor;
      const reactionMs = action.tappedAtMs - state.trialShownAtMs;

      // Monotonic-clock invariant (mirrors speed-reaction-time): a negative
      // reading can only come from a clock contract violation — reject it
      // instead of corrupting score/average stats with a bogus reaction.
      if (reactionMs < 0 || !Number.isFinite(reactionMs)) {
        return state;
      }

      const params = speedColorMatchParamsFromProfile(state.profile);
      // A reading at/after the stimulus window is not a valid response: the
      // expiry timer owns the resolution (trial-timeout). Mirrors the deadline
      // guard in the other timed games so an overdue timer callback can never
      // let a late tap score or corrupt the reaction statistics.
      if (reactionMs >= params.stimulusTimeoutMs) {
        return state;
      }

      if (correct) {
        const scoreGain = trialScore(reactionMs, params.stimulusTimeoutMs);
        const streakGain = streakBonus(state.stats.streak + 1);
        const totalScore = state.stats.score + scoreGain + streakGain;
        const newStreak = state.stats.streak + 1;
        const trialsPlayed = state.stats.trialsPlayed + 1;
        const trialsCorrect = state.stats.trialsCorrect + 1;
        const totalReactionMs =
          state.stats.avgReactionMs * state.stats.trialsCorrect + reactionMs;
        // Wrong and missed trials do not contribute reaction samples. Weight
        // by correct responses so their placement cannot alter the speed term.
        const avgReactionMs = totalReactionMs / trialsCorrect;

        const stats: SpeedColorMatchStats = {
          score: totalScore,
          trialsPlayed,
          trialsCorrect,
          bestStreak: Math.max(state.stats.bestStreak, newStreak),
          streak: newStreak,
          avgReactionMs,
          fastestReactionMs: Math.min(state.stats.fastestReactionMs, reactionMs),
          slowestReactionMs: Math.max(state.stats.slowestReactionMs, reactionMs),
        };

        return {
          ...state,
          phase: 'roundResult',
          currentTrialOutcome: 'correct',
          currentReactionMs: reactionMs,
          stats,
        };
      }

      // Wrong color: the trial fails.
      const trialsPlayed = state.stats.trialsPlayed + 1;
      return {
        ...state,
        phase: 'roundResult',
        currentTrialOutcome: 'timeout',
        currentReactionMs: reactionMs,
        stats: {
          ...state.stats,
          trialsPlayed,
          streak: 0,
        },
      };
    }

    case 'trial-timeout': {
      if (state.phase !== 'trial' || state.paused || state.profile === null || state.trialShownAtMs === null) {
        return state;
      }
      const deadline = state.trialShownAtMs + speedColorMatchParamsFromProfile(state.profile).stimulusTimeoutMs;
      if (!Number.isFinite(action.timedOutAtMs) || action.timedOutAtMs < deadline) return state;
      const trialsPlayed = state.stats.trialsPlayed + 1;
      return {
        ...state,
        phase: 'roundResult',
        currentTrialOutcome: 'timeout',
        currentReactionMs: null,
        stats: {
          ...state.stats,
          trialsPlayed,
          streak: 0,
        },
      };
    }

    case 'next-trial': {
      if (state.phase !== 'roundResult' || state.paused || state.profile === null || state.difficulty === null) {
        return state;
      }
      const params = speedColorMatchParamsFromProfile(state.profile);
      const nextIndex = state.trialIndex + 1;
      if (nextIndex >= params.trials) {
        return { ...state, phase: 'results', currentTrialOutcome: null };
      }

      // For adaptive difficulty, update the incongruent ratio. The adapted
      // value must be persisted onto the profile: the next round's params are
      // re-read from it, so consecutive passes/fails escalate/de-escalate
      // cumulatively instead of always stepping off the base ratio.
      let incongruentRatio = params.incongruentRatio;
      let profile = state.profile;
      if (state.difficulty === 'adaptive') {
        const lastCorrect = state.currentTrialOutcome === 'correct';
        incongruentRatio = nextIncongruentRatio(
          params.incongruentRatio,
          lastCorrect,
          params,
        );
        if (incongruentRatio !== params.incongruentRatio) {
          profile = {
            ...state.profile,
            parameters: { ...state.profile.parameters, incongruentRatio },
          };
        }
      }

      // Plan only the unshown cues; preserve the played prefix across ratios.
      let trials = state.trials;
      if (state.difficulty === 'adaptive' && incongruentRatio !== params.incongruentRatio) {
        const rng = createRng(state.seed);
        const incongruentCount = Math.round(params.trials * incongruentRatio);
        trials = generateTrials({
          rng,
          totalTrials: params.trials,
          incongruentCount,
          playedTrials: state.trials.slice(0, nextIndex),
        });
      }

      return {
        ...state,
        profile,
        phase: 'trial',
        trialIndex: nextIndex,
        inputEpoch: state.inputEpoch + 1,
        trials,
        trialShownAtMs: null,
        currentTrialOutcome: null,
        currentReactionMs: null,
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
        // Preserve the original stimulus and exclude the paused span from
        // the monotonic reaction-time measurement.
        trialShownAtMs:
          state.trialShownAtMs === null
            ? null
            : state.trialShownAtMs + pausedMs,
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
      const params = speedColorMatchParamsFromProfile(state.profile);
      // Theoretical maximum: every trial instant (100 base + 50 speed bonus)
      // plus the full triangular streak-bonus sum 10·(1+…+trials).
      const forcedStats: SpeedColorMatchStats = {
        score: 150 * params.trials + 5 * params.trials * (params.trials + 1),
        trialsPlayed: params.trials,
        trialsCorrect: params.trials,
        bestStreak: params.trials,
        streak: params.trials,
        avgReactionMs: 1,
        fastestReactionMs: 1,
        slowestReactionMs: 1,
      };
      return {
        ...state,
        phase: 'results',
        paused: false,
        currentTrialOutcome: null,
        forced: true,
        stats: forcedStats,
      };
    }

    case 'qa/force-lose': {
      if (state.phase === 'results' || state.phase === 'intro' || state.profile === null) {
        return state;
      }
      const currentTrialCounted = state.phase === 'roundResult' ? 0 : 1;
      return {
        ...state,
        phase: 'results',
        paused: false,
        currentTrialOutcome: null,
        forced: true,
        stats: {
          ...state.stats,
          trialsPlayed: state.stats.trialsPlayed + currentTrialCounted,
          streak: currentTrialCounted === 1 ? 0 : state.stats.streak,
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
      return assertExhaustive(action, 'speed-color-match');

    }
  }
}
