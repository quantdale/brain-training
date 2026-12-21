/**
 * Pure game state machine for the Color Stroop game.
 *
 * Every transition is a pure function of `(state, action)` — no timers, no
 * side effects — so the whole loop is unit testable without a UI.
 */
import { createRng, isDifficultyLevel, assertExhaustive } from '@/sdk';

import {
  adaptiveIncongruentRatio,
  adaptiveStimulusMs,
  colorStroopParamsFromProfile,
  resolveColorStroopDifficulty,
} from './difficulty';
import { generateAdaptiveTrial, generateTrials } from './generator';
import { perfectSessionScore, speedBonus, trialScore } from './scoring';
import { FLIP_CUE_MS, INITIAL_STATS, createInitialColorStroopState, isCurrentInput } from './types';
import type { ColorStroopAction, ColorStroopGameState, ColorStroopStats } from './types';

export { createInitialColorStroopState };

export function colorStroopGameReducer(
  state: ColorStroopGameState,
  action: ColorStroopAction,
): ColorStroopGameState {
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
      const profile = resolveColorStroopDifficulty(state.difficulty);
      const params = colorStroopParamsFromProfile(profile);
      const rng = createRng(action.seed);
      const trials = generateTrials({ rng, params });

      return {
        ...state,
        phase: 'stimulus',
        paused: false,
        profile,
        inputEpoch: state.inputEpoch + 1,
        roundStartedAtMs: action.nowMs,
        deadlineMs: action.nowMs + params.stimulusMs,
        remainingMs: params.stimulusMs,
        seed: action.seed,
        sessionId: action.sessionId,
        startedAtMs: action.startedAtMs,
        completedAtMs: null,
        activeDurationMs: 0,
        pausedDurationMs: 0,
        trialIndex: 0,
        trials,
        currentRule: 'ink',
        trialsSinceFlip: 0,
        showingFlipCue: false,
        currentAnswer: null,
        currentResponseTimeMs: null,
        currentCorrect: null,
        previousCorrect: null,
        currentIncongruentRatio: params.incongruentRatio,
        currentStimulusMs: params.stimulusMs,
        recentOutcomes: [],
        stats: { ...INITIAL_STATS },
        forced: false,
        xp: 0,
        normalized: null,
        persistState: 'idle',
        // A previous session's server-authoritative outcome must not bleed
        // into the new one: the results row prefers `authoritativeXp`, so
        // stale values would show old numbers until (or unless) the new
        // persistence round completes.
        authoritativeXp: null,
        authoritativeCurrency: null,
        authoritativeDeltas: [],
      };
    }

    case 'submit-answer': {
      if (state.phase !== 'stimulus' || state.paused || state.profile === null ||
          !isCurrentInput(state, action.stamp) || !Number.isFinite(action.nowMs) || action.nowMs < state.roundStartedAtMs) {
        return state;
      }

      const trial = state.trials[state.trialIndex];
      if (!trial) {
        return state;
      }

      if (action.nowMs >= state.deadlineMs) {
        return colorStroopGameReducer(state, { type: 'trial-timeout', nowMs: action.nowMs, stamp: action.stamp });
      }
      const responseTimeMs = action.nowMs - state.roundStartedAtMs;

      const correct = action.answer === trial.correctAnswer;
      const isPostFlip = trial.isFlipPoint && state.trialsSinceFlip <= 1;
      // Speed bonus is normalized against the trial's active stimulus window
      // (live-adjusted in adaptive mode) so scoring stays comparable across difficulties.
      const points = correct
        ? trialScore(responseTimeMs, state.currentStimulusMs, isPostFlip)
        : 0;

      const totalTries = state.stats.trialsPlayed + 1;
      const newCorrectStreak = correct ? state.stats.streak + 1 : 0;
      const newPostFlipCorrect = state.stats.postFlipCorrect + (correct && isPostFlip ? 1 : 0);

      const trialSpeedBonus = correct ? speedBonus(responseTimeMs, state.currentStimulusMs) : 0;
      const isCongruentSample = correct && trial.trialType === 'congruent';
      const isIncongruentSample = correct && trial.trialType === 'incongruent';

      const stats: ColorStroopStats = {
        score: state.stats.score + points,
        trialsPlayed: totalTries,
        correctTrials: state.stats.correctTrials + (correct ? 1 : 0),
        bestStreak: Math.max(state.stats.bestStreak, newCorrectStreak),
        streak: newCorrectStreak,
        postFlipCorrect: newPostFlipCorrect,
        correctResponseSamples: state.stats.correctResponseSamples + (correct ? 1 : 0),
        totalResponseTimeMs: state.stats.totalResponseTimeMs + (correct ? responseTimeMs : 0),
        fastestResponseMs: correct ? Math.min(state.stats.fastestResponseMs, responseTimeMs) : state.stats.fastestResponseMs,
        totalTrialSpeedBonus: state.stats.totalTrialSpeedBonus + trialSpeedBonus,
        congruentResponseSamples: state.stats.congruentResponseSamples + (isCongruentSample ? 1 : 0),
        congruentTotalResponseMs: state.stats.congruentTotalResponseMs + (isCongruentSample ? responseTimeMs : 0),
        incongruentResponseSamples: state.stats.incongruentResponseSamples + (isIncongruentSample ? 1 : 0),
        incongruentTotalResponseMs: state.stats.incongruentTotalResponseMs + (isIncongruentSample ? responseTimeMs : 0),
      };

      return {
        ...state,
        phase: 'feedback',
        currentAnswer: action.answer,
        currentResponseTimeMs: responseTimeMs,
        currentCorrect: correct,
        previousCorrect: correct,
        recentOutcomes: [...state.recentOutcomes.slice(-3), correct],
        stats,
      };
    }

    case 'dismiss-flip-cue': {
      if (state.phase !== 'flipCue' || state.paused || state.profile === null ||
          !isCurrentInput(state, action.stamp) || !Number.isFinite(action.nowMs) || action.nowMs < state.deadlineMs) {
        return state;
      }
      return {
        ...state,
        phase: 'stimulus',
        showingFlipCue: false,
        roundStartedAtMs: action.nowMs,
        deadlineMs: action.nowMs + state.currentStimulusMs,
        remainingMs: state.currentStimulusMs,
      };
    }

    case 'next-trial': {
      if (state.phase !== 'feedback' || state.paused || state.profile === null ||
          !isCurrentInput(state, action.stamp) || !Number.isFinite(action.nowMs)) {
        return state;
      }
      const params = colorStroopParamsFromProfile(state.profile);
      const nextIndex = state.trialIndex + 1;
      const newTrialsSinceFlip = state.trialsSinceFlip + 1;

      if (nextIndex >= params.trials) {
        // Session complete.
        return { ...state, phase: 'results' };
      }

      // Check if we need a rule flip (only when not at the end).
      const needsFlip = newTrialsSinceFlip >= params.flipFrequency;
      const nextRule = needsFlip
        ? (state.currentRule === 'ink' ? 'word' : 'ink')
        : state.currentRule;

      // Live Adaptive scaling (PR-13): step incongruent ratio and response
      // window dynamically from rolling recent accuracy, then regenerate the
      // incoming trial deterministically under the updated ratio.
      let nextIncongruentRatio = state.currentIncongruentRatio;
      let nextStimulusMs = state.currentStimulusMs;
      let nextTrials = state.trials;
      if (state.difficulty === 'adaptive' && state.recentOutcomes.length >= 2) {
        const recentAcc =
          state.recentOutcomes.filter(Boolean).length / state.recentOutcomes.length;
        nextIncongruentRatio = adaptiveIncongruentRatio(
          state.currentIncongruentRatio,
          recentAcc,
          params,
        );
        nextStimulusMs = adaptiveStimulusMs(nextIncongruentRatio, params);
        const adaptiveTrial = generateAdaptiveTrial(
          createRng(state.seed),
          nextIndex,
          nextRule,
          needsFlip,
          nextIncongruentRatio,
        );
        nextTrials = state.trials.map((t, idx) => (idx === nextIndex ? adaptiveTrial : t));
      }

      if (needsFlip) {
        return {
          ...state,
          trialIndex: nextIndex,
          trials: nextTrials,
          trialsSinceFlip: 0,
          showingFlipCue: true,
          phase: 'flipCue',
          roundStartedAtMs: action.nowMs,
          deadlineMs: action.nowMs + FLIP_CUE_MS,
          remainingMs: FLIP_CUE_MS,
          currentRule: nextRule,
          currentIncongruentRatio: nextIncongruentRatio,
          currentStimulusMs: nextStimulusMs,
        };
      }

      return {
        ...state,
        phase: 'stimulus',
        trialIndex: nextIndex,
        trials: nextTrials,
        trialsSinceFlip: newTrialsSinceFlip,
        currentAnswer: null,
        currentResponseTimeMs: null,
        currentCorrect: null,
        currentIncongruentRatio: nextIncongruentRatio,
        currentStimulusMs: nextStimulusMs,
        roundStartedAtMs: action.nowMs,
        deadlineMs: action.nowMs + nextStimulusMs,
        remainingMs: nextStimulusMs,
      };
    }

    case 'trial-timeout': {
      // A timeout counts as wrong, but is not a correct-response timing sample.
      // Full-window feedback remains visible without entering the speed metrics.
      if (state.phase !== 'stimulus' || state.paused || state.profile === null ||
          !isCurrentInput(state, action.stamp) || !Number.isFinite(action.nowMs) || action.nowMs < state.deadlineMs) {
        return state;
      }
      const trial = state.trials[state.trialIndex];
      if (!trial) {
        return state;
      }
      const responseTimeMs = state.currentStimulusMs;
      const stats: ColorStroopStats = {
        ...state.stats,
        trialsPlayed: state.stats.trialsPlayed + 1,
        streak: 0,
      };
      return {
        ...state,
        phase: 'feedback',
        currentAnswer: null,
        currentResponseTimeMs: responseTimeMs,
        currentCorrect: false,
        previousCorrect: false,
        recentOutcomes: [...state.recentOutcomes.slice(-3), false],
        stats,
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
        remainingMs: state.phase === 'stimulus' || state.phase === 'flipCue'
          ? Math.max(0, state.deadlineMs - action.nowMs)
          : state.remainingMs,
      };
    }

    case 'resume': {
      if (!state.paused || !Number.isFinite(action.nowMs)) return state;
      const deadlineMs = state.phase === 'stimulus' || state.phase === 'flipCue'
        ? action.nowMs + state.remainingMs
        : state.deadlineMs;
      return {
        ...state,
        paused: false,
        deadlineMs,
        roundStartedAtMs: state.roundStartedAtMs + deadlineMs - state.deadlineMs,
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
      const params = colorStroopParamsFromProfile(state.profile);
      // Perfect run: every trial correct and instant, including every
      // rule-flip trial (counted from the actual generated sequence).
      const totalFlips = state.trials.filter((t) => t.isFlipPoint).length;
      const forcedStats: ColorStroopStats = {
        ...state.stats,
        score: perfectSessionScore(params, totalFlips),
        trialsPlayed: params.trials,
        correctTrials: params.trials,
        bestStreak: params.trials,
        streak: params.trials,
        postFlipCorrect: totalFlips,
        // A perfect run is wholly instant: any response times accrued before
        // the force hook must not leak into the recorded speed diagnostic.
        correctResponseSamples: params.trials,
        totalResponseTimeMs: 0,
        fastestResponseMs: 0,
        totalTrialSpeedBonus: params.trials,
        congruentResponseSamples: 0,
        congruentTotalResponseMs: 0,
        incongruentResponseSamples: 0,
        incongruentTotalResponseMs: 0,
      };
      return {
        ...state,
        phase: 'results',
        paused: false,
        forced: true,
        stats: forcedStats,
      };
    }

    case 'qa/force-lose': {
      if (state.phase === 'results' || state.phase === 'intro' || state.profile === null) {
        return state;
      }
      // Only a stimulus in flight is an answerable trial; feedback (already
      // counted) and the flip cue (nothing answerable on screen) count zero.
      const currentTrialCounted = state.phase === 'stimulus' ? 1 : 0;
      return {
        ...state,
        phase: 'results',
        paused: false,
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
      return assertExhaustive(action, 'flexibility-color-stroop');

    }
  }
}
