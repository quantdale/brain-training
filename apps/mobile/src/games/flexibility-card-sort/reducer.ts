import { createRng, isDifficultyLevel, assertExhaustive } from '@/sdk';

import {
  enforceDiscoverySwitchFloor,
  flexibilityParamsFromProfile,
  nextSwitchEvery,
  resolveFlexibilityDifficulty,
} from './difficulty';
import { generateRound, pickInitialRule, pickNextRule, planDiscoveryBlocks } from './generator';
import { perfectSessionScore, roundScore } from './scoring';
import { ownsContinuation, INITIAL_STATS, createInitialFlexibilityState, matchesUnder } from './types';
import type {
  Card,
  FlexibilityAction,
  FlexibilityGameState,
  FlexibilityStats,
  GeneratedRound,
} from './types';

export { createInitialFlexibilityState };

function isPostSwitchRound(blockIndex: number, roundsInBlock: number): boolean {
  return blockIndex > 0 && roundsInBlock === 0;
}

function discoveryPlanFor(
  seed: string,
  rounds: number,
  switchEvery: number,
  discoveryRate: number,
): readonly boolean[] {
  const blockCount = Math.max(1, Math.ceil(rounds / Math.max(1, switchEvery)));
  return planDiscoveryBlocks(seed, blockCount, discoveryRate);
}

function generateForRound(
  seed: string,
  roundIndex: number,
  rule: GeneratedRound['rule'],
  params: ReturnType<typeof flexibilityParamsFromProfile>,
  prevTarget: Card | null,
): GeneratedRound {
  const rng = createRng(seed);
  return generateRound({
    rng,
    roundIndex,
    rule,
    numShapes: params.numShapes,
    numColors: params.numColors,
    numCounts: params.numCounts,
    numFills: params.numFills,
    numDimensions: params.numDimensions,
    prevTarget,
  });
}

export function flexibilityGameReducer(
  state: FlexibilityGameState,
  action: FlexibilityAction,
): FlexibilityGameState {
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
      const profile = resolveFlexibilityDifficulty(state.difficulty);
      const params = flexibilityParamsFromProfile(profile);
      const rule = pickInitialRule(createRng(action.seed), params.numDimensions);
      const round = generateForRound(action.seed, 0, rule, params, null);
      const switchEvery = enforceDiscoverySwitchFloor(params.switchEvery, params.discoveryRate);
      return {
        ...state,
        continuationEpoch: state.continuationEpoch + 1,
        phase: 'roundActive',
        paused: false,
        profile,
        seed: action.seed,
        sessionId: action.sessionId,
        startedAtMs: action.startedAtMs,
        completedAtMs: null,
        activeDurationMs: 0,
        pausedDurationMs: 0,
        roundIndex: 0,
        rounds: params.rounds,
        rule,
        prevRule: null,
        blockIndex: 0,
        roundsInBlock: 0,
        switchEvery,
        discoveryBlock: false,
        blockPlayed: 0,
        blockCorrect: 0,
        round,
        roundOutcome: null,
        lastResponseMs: 0,
        lastPickIndex: -1,
        prevTarget: null,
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

    case 'pick-card': {
      if (state.phase !== 'roundActive' || state.paused || state.round === null || state.profile === null) {
        return state;
      }
      const correct = action.index === state.round.correctIndex;
      const params = flexibilityParamsFromProfile(state.profile);
      const streak = correct ? state.stats.streak + 1 : 0;
      const postSwitch = isPostSwitchRound(state.blockIndex, state.roundsInBlock);
      const discovery = state.discoveryBlock;
      const pickedCard = state.round.candidates[action.index];
      const perseverative =
        !correct &&
        state.prevRule !== null &&
        state.prevRule !== state.round.rule &&
        pickedCard !== undefined &&
        matchesUnder(state.prevRule, pickedCard, state.round.target);
      const stats: FlexibilityStats = {
        score: state.stats.score + roundScore(correct, action.responseMs, params.speedTargetMs),
        roundsPlayed: state.stats.roundsPlayed + 1,
        correctPicks: state.stats.correctPicks + (correct ? 1 : 0),
        mistakes: state.stats.mistakes + (correct ? 0 : 1),
        bestStreak: Math.max(state.stats.bestStreak, streak),
        streak,
        totalResponseMs: state.stats.totalResponseMs + action.responseMs,
        scoredPicks: state.stats.scoredPicks + 1,
        postSwitchPlayed: state.stats.postSwitchPlayed + (postSwitch ? 1 : 0),
        postSwitchCorrect: state.stats.postSwitchCorrect + (postSwitch && correct ? 1 : 0),
        discoveryPlayed: state.stats.discoveryPlayed + (discovery ? 1 : 0),
        discoveryCorrect: state.stats.discoveryCorrect + (discovery && correct ? 1 : 0),
        perseverativeErrors: state.stats.perseverativeErrors + (perseverative ? 1 : 0),
      };
      return {
        ...state,
        phase: 'roundResult',
        roundOutcome: correct ? 'correct' : 'wrong',
        lastResponseMs: action.responseMs,
        lastPickIndex: action.index,
        stats,
        blockPlayed: state.blockPlayed + 1,
        blockCorrect: state.blockCorrect + (correct ? 1 : 0),
      };
    }

    case 'next-round': {
      if (!ownsContinuation(state, action.stamp)) {
        return state;
      }
      if (state.phase !== 'roundResult' || state.profile === null || state.difficulty === null || state.round === null) {
        return state;
      }
      const params = flexibilityParamsFromProfile(state.profile);
      const nextIndex = state.roundIndex + 1;
      if (nextIndex >= params.rounds) {
        return { ...state, phase: 'results', roundOutcome: null, round: null };
      }

      const nextRoundsInBlock = state.roundsInBlock + 1;
      if (nextRoundsInBlock >= state.switchEvery) {
        const nextBlockIndex = state.blockIndex + 1;
        const newRule = pickNextRule(
          createRng(state.seed),
          nextBlockIndex,
          state.rule,
          params.numDimensions,
        );
        const blockAccuracy = state.blockPlayed > 0 ? state.blockCorrect / state.blockPlayed : 0;
        const switchEvery = nextSwitchEvery(state.difficulty, state.switchEvery, blockAccuracy, params);
        const plan = discoveryPlanFor(state.seed, params.rounds, switchEvery, params.discoveryRate);
        const nextDiscovery = plan[nextBlockIndex] ?? false;

        const unannouncedShift =
          nextDiscovery &&
          (state.difficulty === 'hard' ||
            state.difficulty === 'expert' ||
            state.difficulty === 'adaptive');

        if (unannouncedShift) {
          const round = generateForRound(
            state.seed,
            nextIndex,
            newRule,
            params,
            state.round.target,
          );
          return {
            ...state,
            phase: 'roundActive',
            roundIndex: nextIndex,
            rule: newRule,
            prevRule: state.rule,
            blockIndex: nextBlockIndex,
            roundsInBlock: 0,
            blockPlayed: 0,
            blockCorrect: 0,
            switchEvery,
            discoveryBlock: true,
            round,
            roundOutcome: null,
            lastPickIndex: -1,
            prevTarget: state.round.target,
          };
        }

        return {
          ...state,
          phase: 'ruleSwitchNotice',
          roundIndex: nextIndex,
          rule: newRule,
          prevRule: state.rule,
          blockIndex: nextBlockIndex,
          roundsInBlock: 0,
          blockPlayed: 0,
          blockCorrect: 0,
          switchEvery,
          discoveryBlock: nextDiscovery,
          roundOutcome: null,
          round: null,
          prevTarget: state.round.target,
        };
      }

      const round = generateForRound(
        state.seed,
        nextIndex,
        state.rule,
        params,
        state.round.target,
      );
      return {
        ...state,
        phase: 'roundActive',
        roundIndex: nextIndex,
        roundsInBlock: nextRoundsInBlock,
        round,
        roundOutcome: null,
        lastPickIndex: -1,
        prevTarget: state.round.target,
      };
    }

    case 'notice-expired': {
      if (state.phase !== 'ruleSwitchNotice' || state.paused || state.profile === null) {
        return state;
      }
      const params = flexibilityParamsFromProfile(state.profile);
      const round = generateForRound(state.seed, state.roundIndex, state.rule, params, state.prevTarget);
      return { ...state, phase: 'roundActive', round, roundOutcome: null, lastPickIndex: -1 };
    }

    case 'notice-continue': {
      return flexibilityGameReducer(state, { type: 'notice-expired' });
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
      const params = flexibilityParamsFromProfile(state.profile);
      const rounds = params.rounds;
      const blocks = Math.ceil(rounds / state.switchEvery);
      const postSwitchPlayed = blocks - 1;
      const plan = discoveryPlanFor(state.seed, rounds, state.switchEvery, params.discoveryRate);
      let discoveryPlayed = 0;
      for (let b = 0; b < Math.min(blocks, plan.length); b += 1) {
        if (plan[b]) {
          discoveryPlayed += Math.min(state.switchEvery, rounds - b * state.switchEvery);
        }
      }
      return {
        ...state,
        phase: 'results',
        paused: false,
        roundOutcome: null,
        round: null,
        forced: true,
        stats: {
          score: perfectSessionScore(params),
          roundsPlayed: rounds,
          correctPicks: rounds,
          mistakes: 0,
          bestStreak: rounds,
          streak: rounds,
          totalResponseMs: 0,
          scoredPicks: rounds,
          postSwitchPlayed,
          postSwitchCorrect: postSwitchPlayed,
          discoveryPlayed,
          discoveryCorrect: discoveryPlayed,
          perseverativeErrors: 0,
        },
      };
    }

    case 'qa/force-lose': {
      if (state.phase === 'results' || state.phase === 'intro' || state.profile === null) {
        return state;
      }
      const countsRound = state.phase === 'roundActive' ? 1 : 0;
      const postSwitch = countsRound === 1 && isPostSwitchRound(state.blockIndex, state.roundsInBlock);
      const discovery = countsRound === 1 && state.discoveryBlock;
      return {
        ...state,
        phase: 'results',
        paused: false,
        roundOutcome: null,
        round: null,
        forced: true,
        stats: {
          ...state.stats,
          roundsPlayed: state.stats.roundsPlayed + countsRound,
          mistakes: state.stats.mistakes + countsRound,
          streak: countsRound === 1 ? 0 : state.stats.streak,
          scoredPicks: state.stats.scoredPicks + countsRound,
          postSwitchPlayed: state.stats.postSwitchPlayed + (postSwitch ? 1 : 0),
          postSwitchCorrect: state.stats.postSwitchCorrect,
          discoveryPlayed: state.stats.discoveryPlayed + (discovery ? 1 : 0),
          discoveryCorrect: state.stats.discoveryCorrect,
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
      return assertExhaustive(action, 'flexibility-card-sort');

    }
  }
}
