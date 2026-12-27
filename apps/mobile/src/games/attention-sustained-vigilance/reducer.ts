import { createRng, isDifficultyLevel, assertExhaustive } from '@/sdk';
import type { DifficultyProfile } from '@/sdk';

import {
  nextResponseWindowMs,
  vigilanceParamsFromProfile,
  resolveVigilanceDifficulty,
} from './difficulty';
import { generateStream } from './generator';
import {
  COMMISSION_PENALTY,
  HOLD_SCORE,
  applyScoreDelta,
  hitScore,
  perfectSessionScore,
  speedFactorOf,
} from './scoring';
import {
  INITIAL_STATS,
  createInitialVigilanceState,
} from './types';
import type {
  TrialVerdict,
  VigilanceAction,
  VigilanceDifficultyParams,
  VigilanceGameState,
  VigilanceStats,
  VigilanceTrialStamp,
} from './types';

export { createInitialVigilanceState };

export function trialSlotMs(stimulusOnMs: number, isiMs: number): number {
  return stimulusOnMs + isiMs;
}

export interface PhaseDeadline {
  readonly phase: 'stimulus-off' | 'response-window' | 'slot-end';
  readonly targetElapsedMs: number;
  readonly delayMs: number;
}

export function computeNextPhaseDeadline(
  state: Pick<VigilanceGameState, 'outcome' | 'responseWindowMs'>,
  params: Pick<VigilanceDifficultyParams, 'stimulusOnMs' | 'isiMs'>,
  elapsedMs: number,
): PhaseDeadline {
  const safeElapsed = Math.max(0, elapsedMs);
  const slotMs = trialSlotMs(params.stimulusOnMs, params.isiMs);
  if (state.outcome === null) {
    if (safeElapsed < params.stimulusOnMs && params.stimulusOnMs < state.responseWindowMs) {
      return {
        phase: 'stimulus-off',
        targetElapsedMs: params.stimulusOnMs,
        delayMs: Math.max(0, params.stimulusOnMs - safeElapsed),
      };
    }
    return {
      phase: 'response-window',
      targetElapsedMs: state.responseWindowMs,
      delayMs: Math.max(0, state.responseWindowMs - safeElapsed),
    };
  }
  return {
    phase: 'slot-end',
    targetElapsedMs: slotMs,
    delayMs: Math.max(0, slotMs - safeElapsed),
  };
}

function isCurrentTrial(state: VigilanceGameState, trial?: VigilanceTrialStamp): boolean {
  return trial === undefined || (
    trial.sessionId === state.sessionId &&
    trial.trialIndex === state.trialIndex &&
    trial.inputEpoch === state.inputEpoch
  );
}

function isCurrentTime(state: VigilanceGameState, atActiveMs: number): boolean {
  return Number.isFinite(atActiveMs) &&
    atActiveMs >= state.trialStartActiveMs + state.trialElapsedMs;
}

function isCleanVerdict(verdict: TrialVerdict): boolean {
  return verdict === 'hit' || verdict === 'correct-hold';
}

function applyTrialOutcome(
  stats: VigilanceStats,
  verdict: TrialVerdict,
  rtMs: number | null,
  speedFactor: number,
): VigilanceStats {
  const clean = isCleanVerdict(verdict);
  const streak = clean ? stats.streak + 1 : 0;
  const reactions =
    verdict === 'hit' && rtMs !== null ? [...stats.reactions, rtMs] : stats.reactions;
  return {
    score: stats.score,
    trialsPlayed: stats.trialsPlayed + 1,
    hits: stats.hits + (verdict === 'hit' ? 1 : 0),
    commissions: stats.commissions + (verdict === 'commission' ? 1 : 0),
    omissions: stats.omissions + (verdict === 'omission' ? 1 : 0),
    correctHolds: stats.correctHolds + (verdict === 'correct-hold' ? 1 : 0),
    streak,
    bestStreak: Math.max(stats.bestStreak, streak),
    reactions,
    totalSpeed:
      stats.totalSpeed + (verdict === 'hit' && rtMs !== null ? speedFactor : 0),
    bestReactionMs:
      verdict === 'hit' && rtMs !== null
        ? stats.bestReactionMs === null
          ? rtMs
          : Math.min(stats.bestReactionMs, rtMs)
        : stats.bestReactionMs,
  };
}

function resolveTrial(
  state: VigilanceGameState,
  tapRtMs: number | null,
  elapsedMs: number,
  slotMsValue: number,
): VigilanceGameState {
  const trial = state.stream[state.trialIndex];
  if (trial === undefined) {
    return state;
  }
  const params = vigilanceParamsFromProfile(state.profile as DifficultyProfile);
  const timedOut = tapRtMs === null;
  const verdict: TrialVerdict = timedOut
    ? trial.isTarget
      ? 'correct-hold'
      : 'omission'
    : trial.isTarget
      ? 'commission'
      : 'hit';

  let scoreDelta = 0;
  let speedFactor = 0;
  if (verdict === 'hit') {
    speedFactor = speedFactorOf(tapRtMs as number, params);
    scoreDelta = hitScore(tapRtMs as number, params);
  } else if (verdict === 'correct-hold') {
    scoreDelta = HOLD_SCORE;
  } else if (verdict === 'commission') {
    scoreDelta = -COMMISSION_PENALTY;
  }

  return {
    ...state,
    responded: !timedOut,
    responseRtMs: timedOut ? null : (tapRtMs as number),
    outcome: verdict,
    trialElapsedMs: Math.min(elapsedMs, slotMsValue),
    stats: {
      ...applyTrialOutcome(state.stats, verdict, timedOut ? null : (tapRtMs as number), speedFactor),
      score: applyScoreDelta(state.stats.score, scoreDelta),
    },
  };
}

export function vigilanceGameReducer(
  state: VigilanceGameState,
  action: VigilanceAction,
): VigilanceGameState {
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
      const profile = resolveVigilanceDifficulty(state.difficulty);
      const params = vigilanceParamsFromProfile(profile);
      const generated = generateStream(createRng(action.seed), params);
      return {
        ...state,
        phase: 'stream',
        paused: false,
        profile,
        seed: action.seed,
        sessionId: action.sessionId,
        startedAtMs: action.startedAtMs,
        completedAtMs: null,
        activeDurationMs: 0,
        pausedDurationMs: 0,
        stream: generated.trials,
        stopDigit: generated.stopDigit,
        trialIndex: 0,
        inputEpoch: state.inputEpoch + 1,
        trialPresented: false,
        responseWindowMs: params.responseWindowMs,
        trialStartActiveMs: 0,
        trialElapsedMs: 0,
        responded: false,
        responseRtMs: null,
        outcome: null,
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

    case 'trial-presented': {
      if (
        state.phase !== 'stream' || state.paused || state.trialPresented ||
        !isCurrentTrial(state, action.trial) || !isCurrentTime(state, action.atActiveMs)
      ) {
        return state;
      }
      return { ...state, trialPresented: true, trialStartActiveMs: action.atActiveMs };
    }

    case 'trial-tick': {
      if (
        state.phase !== 'stream' || state.paused || state.profile === null ||
        !state.trialPresented || !isCurrentTrial(state, action.trial) ||
        !isCurrentTime(state, action.atActiveMs)
      ) {
        return state;
      }
      const params = vigilanceParamsFromProfile(state.profile);
      const slotMsValue = trialSlotMs(params.stimulusOnMs, params.isiMs);
      const elapsed = action.atActiveMs - state.trialStartActiveMs;

      if (state.outcome === null && elapsed >= state.responseWindowMs) {
        return resolveTrial(state, null, elapsed, slotMsValue);
      }

      if (state.outcome !== null && elapsed >= slotMsValue) {
        const nextIndex = state.trialIndex + 1;
        if (nextIndex >= state.stream.length) {
          return { ...state, phase: 'results', trialElapsedMs: slotMsValue };
        }
        const trialClean = isCleanVerdict(state.outcome);
        const responseWindowMs = nextResponseWindowMs(
          state.responseWindowMs,
          trialClean,
          state.difficulty ?? 'normal',
          params,
        );
        return {
          ...state,
          trialIndex: nextIndex,
          inputEpoch: state.inputEpoch + 1,
          trialPresented: false,
          trialStartActiveMs: action.atActiveMs,
          responseWindowMs,
          trialElapsedMs: 0,
          responded: false,
          responseRtMs: null,
          outcome: null,
        };
      }

      return elapsed === state.trialElapsedMs ? state : { ...state, trialElapsedMs: elapsed };
    }

    case 'respond': {
      if (
        state.phase !== 'stream' ||
        state.paused ||
        state.profile === null ||
        state.outcome !== null ||
        !state.trialPresented ||
        !isCurrentTrial(state, action.trial) ||
        !isCurrentTime(state, action.atActiveMs)
      ) {
        return state;
      }
      const params = vigilanceParamsFromProfile(state.profile);
      const slotMsValue = trialSlotMs(params.stimulusOnMs, params.isiMs);
      const elapsed = action.atActiveMs - state.trialStartActiveMs;
      if (elapsed >= state.responseWindowMs) {
        return state;
      }
      return resolveTrial(state, elapsed, elapsed, slotMsValue);
    }

    case 'pause': {
      if (state.paused || state.phase !== 'stream') {
        return state;
      }
      return { ...state, paused: true, inputEpoch: state.inputEpoch + 1 };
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
      const params = vigilanceParamsFromProfile(state.profile);
      const targetCount = state.stream.filter((trial) => trial.isTarget).length;
      const goTrials = state.stream.length - targetCount;
      const stats: VigilanceStats = {
        score: perfectSessionScore(params, targetCount),
        trialsPlayed: state.stream.length,
        hits: goTrials,
        commissions: 0,
        omissions: 0,
        correctHolds: targetCount,
        streak: state.stream.length,
        bestStreak: state.stream.length,
        reactions: Array.from({ length: goTrials }, () => params.rtTargetMs),
        totalSpeed: goTrials,
        bestReactionMs: goTrials > 0 ? params.rtTargetMs : null,
      };
      return {
        ...state,
        phase: 'results',
        paused: false,
        responded: false,
        responseRtMs: null,
        outcome: null,
        forced: true,
        stats,
      };
    }

    case 'qa/force-lose': {
      if (state.phase === 'results' || state.phase === 'intro' || state.profile === null) {
        return state;
      }
      const targetCount = state.stream.filter((trial) => trial.isTarget).length;
      const goTrials = state.stream.length - targetCount;
      const stats: VigilanceStats = {
        ...INITIAL_STATS,
        trialsPlayed: state.stream.length,
        commissions: targetCount,
        omissions: goTrials,
      };
      return {
        ...state,
        phase: 'results',
        paused: false,
        responded: false,
        responseRtMs: null,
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
      return assertExhaustive(action, 'attention-sustained-vigilance');

    }
  }
}
