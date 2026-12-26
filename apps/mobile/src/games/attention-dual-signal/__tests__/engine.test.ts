import { describe, expect, it } from '@jest/globals';
import type { DifficultyLevel } from '@/sdk';

import {
  DUAL_SIGNAL_ADAPTIVE_LEVELS,
  DUAL_SIGNAL_ADAPTIVE_START_LEVEL,
  GAME_ID,
  LEFT_RULES,
  RIGHT_RULES,
  computeDualSignalAdaptiveChallengeRating,
  computePointsForCorrectTrial,
  computeSessionSummary,
  createDualSignalStaircase,
  createEmptyStats,
  createInitialTwinBeaconsState,
  difficultyConfigFor,
  generateAdaptiveDualSignalTrial,
  generateDualSignalSession,
  getDualSignalAdaptiveLevel,
  getLeftRule,
  getRightRule,
  meanOf,
  shapeLabel,
  stepDualSignalAdaptiveStaircase,
  toneLabel,
  twinBeaconsReducer,
  type BeaconChoice,
  type DualSignalTrial,
  type TwinBeaconsState,
} from '../engine';

const ALL_DIFFICULTIES: readonly DifficultyLevel[] = [
  'easy',
  'normal',
  'hard',
  'expert',
  'adaptive',
];

function oppositeChoice(choice: BeaconChoice): BeaconChoice {
  return choice === 'both' ? 'not-both' : 'both';
}

function assertTrialInvariants(trial: DualSignalTrial) {
  const leftRule = getLeftRule(trial.leftRuleId);
  const rightRule = getRightRule(trial.rightRuleId);

  const leftMatch = leftRule.matches(trial.leftShape, trial.leftTone);
  const rightMatch = rightRule.matches(trial.rightNumber);

  expect(trial.leftMatches).toBe(leftMatch);
  expect(trial.rightMatches).toBe(rightMatch);
  expect(trial.rightNumber).toBeGreaterThanOrEqual(1);
  expect(trial.rightNumber).toBeLessThanOrEqual(9);
  expect(trial.isLure).toBe(leftMatch !== rightMatch);

  if (leftMatch && rightMatch) {
    expect(trial.condition).toBe('both');
    expect(trial.expectedChoice).toBe('both');
  } else if (leftMatch && !rightMatch) {
    expect(trial.condition).toBe('left-only');
    expect(trial.expectedChoice).toBe('not-both');
  } else if (!leftMatch && rightMatch) {
    expect(trial.condition).toBe('right-only');
    expect(trial.expectedChoice).toBe('not-both');
  } else {
    expect(trial.condition).toBe('neither');
    expect(trial.expectedChoice).toBe('not-both');
  }

  expect(trial.timeLimitMs).toBeGreaterThanOrEqual(1350);
  expect(trial.ruleBlockAge).toBeGreaterThanOrEqual(1);
}

function runAdaptiveReducerSession(
  seed: string,
  answerCorrectly: boolean,
): TwinBeaconsState {
  let state = createInitialTwinBeaconsState();
  state = twinBeaconsReducer(state, { type: 'select-difficulty', level: 'adaptive' });
  let now = 1_000;
  state = twinBeaconsReducer(state, {
    type: 'start-session',
    sessionId: 'sim-session',
    startedAtMs: now,
    nowMs: now,
    seed,
  });

  const planned = state.config.rounds;
  for (let i = 0; i < planned; i += 1) {
    const trial = state.rounds[state.roundIndex];
    expect(trial).toBeDefined();
    assertTrialInvariants(trial);

    now += trial.isLure ? 640 : 480;
    const choice = answerCorrectly
      ? trial.expectedChoice
      : oppositeChoice(trial.expectedChoice);
    state = twinBeaconsReducer(state, { type: 'answer', choice, nowMs: now });
    expect(state.phase).toBe('feedback');

    now += 320;
    state = twinBeaconsReducer(state, { type: 'advance-round', nowMs: now });
  }

  return state;
}

describe(`${GAME_ID} engine`, () => {
  describe('difficulty profiles, rules, and helpers', () => {
    it('defines valid finite configs for all 5 difficulty profiles', () => {
      expect(difficultyConfigFor('easy').rounds).toBe(16);
      expect(difficultyConfigFor('normal').rounds).toBe(18);
      expect(difficultyConfigFor('hard').rounds).toBe(20);
      expect(difficultyConfigFor('expert').rounds).toBe(24);
      expect(difficultyConfigFor('adaptive').rounds).toBe(20);

      for (const level of ALL_DIFFICULTIES) {
        const cfg = difficultyConfigFor(level);
        expect(cfg.level).toBe(level);
        expect(Number.isFinite(cfg.roundTimeMs) && cfg.roundTimeMs >= 1620).toBe(true);
        expect(cfg.ruleSwitchEvery).toBeGreaterThanOrEqual(4);
        expect(cfg.lureRate).toBeGreaterThan(0);
        expect(cfg.lureRate).toBeLessThanOrEqual(1);
        expect(cfg.challengeRating).toBeGreaterThan(0);
        expect(cfg.challengeRating).toBeLessThanOrEqual(1);
      }
    });

    it('exposes explicit colorblind-safe labels for all shapes, tones, and rules', () => {
      for (const rule of LEFT_RULES) {
        expect(rule.label.length).toBeGreaterThan(0);
        expect(getLeftRule(rule.id)).toBe(rule);
      }
      for (const rule of RIGHT_RULES) {
        expect(rule.label.length).toBeGreaterThan(0);
        expect(getRightRule(rule.id)).toBe(rule);
      }
      expect(shapeLabel('star')).toBe('Star');
      expect(shapeLabel('hexagon')).toBe('Hexagon');
      expect(toneLabel('coral')).toBe('Coral');
      expect(toneLabel('indigo')).toBe('Indigo');
      expect(meanOf([])).toBeNull();
      expect(meanOf([400, 501])).toBe(451);
    });
  });

  describe('deterministic seeded generation and rule switching', () => {
    it('produces identical sessions for the same seed and distinct trials for different seeds', () => {
      for (const level of ALL_DIFFICULTIES) {
        const first = generateDualSignalSession('beacon-seed-1', level);
        const second = generateDualSignalSession('beacon-seed-1', level);
        const other = generateDualSignalSession('beacon-seed-2', level);

        expect(first).toEqual(second);
        expect(first.rounds.length).toBe(first.config.rounds);
        expect(
          first.rounds.map((r) => `${r.leftShape}:${r.leftTone}:${r.rightNumber}`),
        ).not.toEqual(
          other.rounds.map((r) => `${r.leftShape}:${r.leftTone}:${r.rightNumber}`),
        );

        let sameChoiceRun = 0;
        let prevChoice: BeaconChoice | null = null;
        for (const trial of first.rounds) {
          assertTrialInvariants(trial);
          if (trial.expectedChoice === prevChoice) {
            sameChoiceRun += 1;
          } else {
            prevChoice = trial.expectedChoice;
            sameChoiceRun = 1;
          }
          expect(sameChoiceRun).toBeLessThanOrEqual(2);
        }
      }
    });

    it('keeps rules fixed on easy and shifts rules cleanly on normal/hard/expert', () => {
      const easy = generateDualSignalSession('rule-cadence-1', 'easy');
      expect(easy.rounds.every((r) => !r.isRuleSwitch)).toBe(true);

      const expert = generateDualSignalSession('rule-cadence-1', 'expert');
      const switches = expert.rounds.filter((r) => r.isRuleSwitch);
      expect(switches.length).toBeGreaterThanOrEqual(4);

      for (const sw of switches) {
        const prev = expert.rounds[sw.index - 1];
        expect(prev).toBeDefined();
        expect(sw.leftRuleId).not.toBe(prev.leftRuleId);
        expect(sw.rightRuleId).not.toBe(prev.rightRuleId);
      }
    });

    it('generates balanced both / left-only / right-only / neither distributions across seeds', () => {
      let both = 0;
      let leftOnly = 0;
      let rightOnly = 0;
      let neither = 0;
      let total = 0;

      for (let s = 0; s < 25; s += 1) {
        const session = generateDualSignalSession(`dist-seed-${s}`, 'normal');
        for (const trial of session.rounds) {
          total += 1;
          if (trial.condition === 'both') both += 1;
          else if (trial.condition === 'left-only') leftOnly += 1;
          else if (trial.condition === 'right-only') rightOnly += 1;
          else neither += 1;
        }
      }

      expect(both / total).toBeGreaterThan(0.36);
      expect(both / total).toBeLessThan(0.56);
      expect(leftOnly / total).toBeGreaterThan(0.14);
      expect(rightOnly / total).toBeGreaterThan(0.14);
      expect(neither).toBeGreaterThan(0);
    });

    it('generates deterministic single adaptive trials', () => {
      const t0a = generateAdaptiveDualSignalTrial(
        'adapt-1',
        0,
        DUAL_SIGNAL_ADAPTIVE_START_LEVEL,
        [],
      );
      const t0b = generateAdaptiveDualSignalTrial(
        'adapt-1',
        0,
        DUAL_SIGNAL_ADAPTIVE_START_LEVEL,
        [],
      );
      expect(t0a).toEqual(t0b);
      expect(t0a.isRuleSwitch).toBe(false);
      assertTrialInvariants(t0a);
    });
  });

  describe('real adaptive 3-up / 1-down staircase and dynamic challengeRating', () => {
    it('steps up on 3 consecutive correct trials and down immediately on a miss', () => {
      let sc = createDualSignalStaircase(2);
      sc = stepDualSignalAdaptiveStaircase(sc, true);
      expect(sc.level).toBe(2);
      expect(sc.consecutivePasses).toBe(1);

      sc = stepDualSignalAdaptiveStaircase(sc, true);
      expect(sc.level).toBe(2);
      expect(sc.consecutivePasses).toBe(2);

      sc = stepDualSignalAdaptiveStaircase(sc, true);
      expect(sc.level).toBe(3);
      expect(sc.consecutivePasses).toBe(0);

      sc = stepDualSignalAdaptiveStaircase(sc, false);
      expect(sc.level).toBe(2);
      expect(sc.consecutivePasses).toBe(0);

      // Boundary clamping at top and bottom tiers.
      let top = createDualSignalStaircase(DUAL_SIGNAL_ADAPTIVE_LEVELS.length - 1);
      top = stepDualSignalAdaptiveStaircase(top, true);
      top = stepDualSignalAdaptiveStaircase(top, true);
      top = stepDualSignalAdaptiveStaircase(top, true);
      expect(top.level).toBe(DUAL_SIGNAL_ADAPTIVE_LEVELS.length - 1);

      let bottom = createDualSignalStaircase(0);
      bottom = stepDualSignalAdaptiveStaircase(bottom, false);
      expect(bottom.level).toBe(0);
    });

    it('steps UP on high accuracy and DOWN on low accuracy with dynamic challengeRating in [0, 1]', () => {
      const high = runAdaptiveReducerSession('adaptive-twin-9', true);
      const low = runAdaptiveReducerSession('adaptive-twin-9', false);

      expect(high.phase).toBe('results');
      expect(low.phase).toBe('results');

      expect(high.staircase.level).toBe(DUAL_SIGNAL_ADAPTIVE_LEVELS.length - 1);
      expect(low.staircase.level).toBe(0);

      expect(high.config.roundTimeMs).toBeLessThan(low.config.roundTimeMs);
      expect(high.config.lureRate).toBeGreaterThan(low.config.lureRate);
      expect(high.config.ruleSwitchEvery).toBeLessThan(low.config.ruleSwitchEvery);

      expect(high.config.challengeRating).toBeGreaterThan(0.8);
      expect(high.config.challengeRating).toBeLessThanOrEqual(1);
      expect(low.config.challengeRating).toBeGreaterThanOrEqual(
        getDualSignalAdaptiveLevel(0).challengeRating,
      );
      expect(low.config.challengeRating).toBeLessThan(0.3);
      expect(high.config.challengeRating).toBeGreaterThan(low.config.challengeRating);

      // High-accuracy adaptive run triggers rule switches as staircase ascends.
      expect(high.rounds.some((r) => r.isRuleSwitch)).toBe(true);
      // Low-accuracy adaptive run falls to level 0 (ruleSwitchEvery=20) with no rule switches.
      expect(low.rounds.every((r) => !r.isRuleSwitch)).toBe(true);

      expect(computeDualSignalAdaptiveChallengeRating(6, [2, 3, 4, 5, 6])).toBeGreaterThan(0.85);
      expect(computeDualSignalAdaptiveChallengeRating(0, [2, 1, 0, 0, 0])).toBeLessThan(0.3);
    });
  });

  describe('lureTrapCount, scoring bonuses, pause safety, and normalizedResult bounds', () => {
    it('tracks lureTrapCount, bothCorrect, and lureCorrect accurately', () => {
      const low = runAdaptiveReducerSession('lure-track-seed', false);
      expect(low.stats.lureTotal).toBeGreaterThan(0);
      expect(low.stats.lureTrapCount).toBe(low.stats.lureTotal);
      expect(low.stats.lureCorrect).toBe(0);
      expect(low.stats.bothCorrect).toBe(0);

      const high = runAdaptiveReducerSession('lure-track-seed', true);
      expect(high.stats.lureTotal).toBeGreaterThan(0);
      expect(high.stats.lureTrapCount).toBe(0);
      expect(high.stats.lureCorrect).toBe(high.stats.lureTotal);
      expect(high.stats.bothCorrect).toBe(high.stats.bothTotal);
    });

    it('awards lure and rule-switch bonuses and preserves remaining time across pause/resume', () => {
      const baseTrial: DualSignalTrial = {
        index: 0,
        leftRuleId: 'star-or-diamond',
        rightRuleId: 'even',
        leftShape: 'star',
        leftTone: 'coral',
        rightNumber: 6,
        leftMatches: true,
        rightMatches: true,
        condition: 'both',
        isLure: false,
        isRuleSwitch: false,
        ruleBlockAge: 1,
        expectedChoice: 'both',
        timeLimitMs: 2800,
      };
      const lureTrial: DualSignalTrial = {
        ...baseTrial,
        rightNumber: 7,
        rightMatches: false,
        condition: 'left-only',
        isLure: true,
        expectedChoice: 'not-both',
      };
      const switchTrial: DualSignalTrial = {
        ...lureTrial,
        isRuleSwitch: true,
      };

      const pBase = computePointsForCorrectTrial(baseTrial, 500, 1);
      const pLure = computePointsForCorrectTrial(lureTrial, 500, 1);
      const pSwitch = computePointsForCorrectTrial(switchTrial, 500, 1);
      expect(pLure - pBase).toBe(25);
      expect(pSwitch - pLure).toBe(35);

      let state = createInitialTwinBeaconsState();
      state = twinBeaconsReducer(state, {
        type: 'start-session',
        sessionId: 'pause-s',
        startedAtMs: 1_000,
        nowMs: 1_000,
        seed: 'pause-seed',
      });
      const initialLimit = state.rounds[0].timeLimitMs;
      state = twinBeaconsReducer(state, { type: 'pause', nowMs: 1_650 });
      expect(state.paused).toBe(true);
      expect(state.roundRemainingMs).toBe(initialLimit - 650);

      state = twinBeaconsReducer(state, { type: 'resume', nowMs: 11_650 });
      expect(state.paused).toBe(false);
      state = twinBeaconsReducer(state, {
        type: 'answer',
        choice: state.rounds[0].expectedChoice,
        nowMs: 11_850,
      });
      expect(state.lastFeedback?.reactionMs).toBe(850);
    });

    it('keeps normalizedResult strictly within [0, 1] across all edge cases', () => {
      const cfg = difficultyConfigFor('hard');
      const cases = [
        computeSessionSummary(createEmptyStats(), cfg),
        computeSessionSummary(
          {
            ...createEmptyStats(),
            roundsPlayed: cfg.rounds,
            correctCount: cfg.rounds,
            bestStreak: cfg.rounds,
            reactionTimesMs: [200, 250, 300],
          },
          cfg,
        ),
        computeSessionSummary(
          {
            ...createEmptyStats(),
            roundsPlayed: cfg.rounds,
            correctCount: 0,
            timeoutCount: cfg.rounds,
          },
          cfg,
        ),
        computeSessionSummary(createEmptyStats(), cfg, 1.5),
        computeSessionSummary(createEmptyStats(), cfg, -0.5),
      ];

      for (const summary of cases) {
        expect(Number.isFinite(summary.normalizedResult)).toBe(true);
        expect(summary.normalizedResult).toBeGreaterThanOrEqual(0);
        expect(summary.normalizedResult).toBeLessThanOrEqual(1);
      }

      expect(cases[1].normalizedResult).toBeCloseTo(1, 10);
      expect(cases[2].normalizedResult).toBe(0);
      expect(cases[3].normalizedResult).toBe(1);
      expect(cases[4].normalizedResult).toBe(0);
    });
  });
});
