import { describe, expect, it } from '@jest/globals';
import type { DifficultyLevel } from '@/sdk';

import {
  GAME_ID,
  NAVON_SHAPES,
  NAVON_VIEWBOX_HEIGHT,
  NAVON_VIEWBOX_WIDTH,
  NOISE_GATE_ADAPTIVE_LEVELS,
  NOISE_GATE_ADAPTIVE_START_LEVEL,
  computeNoiseGateAdaptiveChallengeRating,
  computePointsForCorrectTrial,
  computeSessionSummary,
  createEmptyStats,
  createInitialNoiseGateState,
  createNoiseGateStaircase,
  difficultyConfigFor,
  generateAdaptiveNoiseGateTrial,
  generateNoiseGateSession,
  getNavonPerimeterPoints,
  getNoiseGateAdaptiveLevel,
  meanOf,
  noiseGateReducer,
  ruleSubtitle,
  ruleTitle,
  shapeLabel,
  stepNoiseGateAdaptiveStaircase,
  type NavonShape,
  type NoiseGateState,
  type NoiseGateTrial,
} from '../engine';

const ALL_DIFFICULTIES: readonly DifficultyLevel[] = [
  'easy',
  'normal',
  'hard',
  'expert',
  'adaptive',
];

function wrongShapeFor(trial: NoiseGateTrial): NavonShape {
  if (!trial.isCongruent) {
    return trial.distractorShape;
  }
  return NAVON_SHAPES.find((s) => s !== trial.expectedShape) ?? 'square';
}

function assertTrialInvariants(trial: NoiseGateTrial) {
  expect(NAVON_SHAPES).toContain(trial.globalShape);
  expect(NAVON_SHAPES).toContain(trial.localShape);
  expect(trial.isCongruent).toBe(trial.globalShape === trial.localShape);

  if (trial.rule === 'global') {
    expect(trial.expectedShape).toBe(trial.globalShape);
    expect(trial.distractorShape).toBe(trial.localShape);
  } else {
    expect(trial.expectedShape).toBe(trial.localShape);
    expect(trial.distractorShape).toBe(trial.globalShape);
  }

  expect(trial.timeLimitMs).toBeGreaterThanOrEqual(1350);
}

function runAdaptiveReducerSession(
  seed: string,
  answerCorrectly: boolean,
): NoiseGateState {
  let state = createInitialNoiseGateState();
  state = noiseGateReducer(state, { type: 'select-difficulty', level: 'adaptive' });
  let now = 1_000;
  state = noiseGateReducer(state, {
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

    // Simulate realistic Navon interference latency: incongruent trials slower than congruent.
    now += trial.isCongruent ? 480 : 620;
    const shape = answerCorrectly ? trial.expectedShape : wrongShapeFor(trial);
    state = noiseGateReducer(state, { type: 'answer', shape, nowMs: now });
    expect(state.phase).toBe('feedback');

    now += 320;
    state = noiseGateReducer(state, { type: 'advance-round', nowMs: now });
  }

  return state;
}

describe(`${GAME_ID} engine`, () => {
  describe('difficulty profiles, Navon geometry, and labels', () => {
    it('defines valid finite configs for all 5 difficulty profiles', () => {
      expect(difficultyConfigFor('easy').rounds).toBe(16);
      expect(difficultyConfigFor('normal').rounds).toBe(18);
      expect(difficultyConfigFor('hard').rounds).toBe(20);
      expect(difficultyConfigFor('expert').rounds).toBe(24);
      expect(difficultyConfigFor('adaptive').rounds).toBe(20);

      for (const level of ALL_DIFFICULTIES) {
        const cfg = difficultyConfigFor(level);
        expect(cfg.level).toBe(level);
        expect(Number.isFinite(cfg.roundTimeMs) && cfg.roundTimeMs >= 1480).toBe(true);
        expect(cfg.incongruentRate).toBeGreaterThanOrEqual(0.5);
        expect(cfg.incongruentRate).toBeLessThanOrEqual(1);
        expect(cfg.ruleSwitchRate).toBeGreaterThan(0);
        expect(cfg.ruleSwitchRate).toBeLessThanOrEqual(1);
        expect(cfg.challengeRating).toBeGreaterThan(0);
        expect(cfg.challengeRating).toBeLessThanOrEqual(1);
      }
    });

    it('provides 12–16 non-overlapping perimeter points inside the 260×188 viewBox for every global shape', () => {
      for (const shape of NAVON_SHAPES) {
        const pts = getNavonPerimeterPoints(shape);
        expect(pts.length).toBeGreaterThanOrEqual(12);
        expect(pts.length).toBeLessThanOrEqual(16);

        for (const pt of pts) {
          expect(pt.x).toBeGreaterThan(20);
          expect(pt.x).toBeLessThan(NAVON_VIEWBOX_WIDTH - 20);
          expect(pt.y).toBeGreaterThan(16);
          expect(pt.y).toBeLessThan(NAVON_VIEWBOX_HEIGHT - 16);
        }

        // Verify adjacent points stay well separated (>= 22px apart).
        for (let i = 0; i < pts.length; i += 1) {
          for (let j = i + 1; j < pts.length; j += 1) {
            const dist = Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y);
            expect(dist).toBeGreaterThanOrEqual(22);
          }
        }
      }
    });

    it('exposes explicit colorblind-safe labels for all shapes and rules', () => {
      expect(shapeLabel('circle')).toBe('Circle');
      expect(shapeLabel('square')).toBe('Square');
      expect(shapeLabel('triangle')).toBe('Triangle');
      expect(shapeLabel('diamond')).toBe('Diamond');
      expect(ruleTitle('global')).toBe('BIG SHAPE');
      expect(ruleTitle('local')).toBe('TINY SHAPES');
      expect(ruleSubtitle('global')).toBe('OUTER SILHOUETTE');
      expect(ruleSubtitle('local')).toBe('INNER PIECES');
      expect(meanOf([])).toBeNull();
      expect(meanOf([400, 501])).toBe(451);
    });
  });

  describe('deterministic seeded generation and Navon balance', () => {
    it('produces identical sessions for the same seed and distinct sessions for different seeds', () => {
      for (const level of ALL_DIFFICULTIES) {
        const first = generateNoiseGateSession('navon-seed-1', level);
        const second = generateNoiseGateSession('navon-seed-1', level);
        const other = generateNoiseGateSession('navon-seed-2', level);

        expect(first).toEqual(second);
        expect(first.rounds.length).toBe(first.config.rounds);
        expect(
          first.rounds.map((r) => `${r.rule}:${r.globalShape}:${r.localShape}`),
        ).not.toEqual(
          other.rounds.map((r) => `${r.rule}:${r.globalShape}:${r.localShape}`),
        );

        let sameExpectedRun = 0;
        let prevExpected: NavonShape | null = null;
        for (const trial of first.rounds) {
          assertTrialInvariants(trial);
          if (trial.expectedShape === prevExpected) {
            sameExpectedRun += 1;
          } else {
            prevExpected = trial.expectedShape;
            sameExpectedRun = 1;
          }
          expect(sameExpectedRun).toBeLessThanOrEqual(2);
        }
      }
    });

    it('scales incongruent density and rule switches smoothly across difficulties', () => {
      let easyIncongruent = 0;
      let easySwitches = 0;
      let easyTotal = 0;
      let expertIncongruent = 0;
      let expertSwitches = 0;
      let expertTotal = 0;

      for (let s = 0; s < 20; s += 1) {
        const easy = generateNoiseGateSession(`dist-seed-${s}`, 'easy');
        for (const r of easy.rounds) {
          easyTotal += 1;
          if (!r.isCongruent) easyIncongruent += 1;
          if (r.isRuleSwitch) easySwitches += 1;
        }
        const expert = generateNoiseGateSession(`dist-seed-${s}`, 'expert');
        for (const r of expert.rounds) {
          expertTotal += 1;
          if (!r.isCongruent) expertIncongruent += 1;
          if (r.isRuleSwitch) expertSwitches += 1;
        }
      }

      expect(expertIncongruent / expertTotal).toBeGreaterThan(
        easyIncongruent / easyTotal,
      );
      expect(expertSwitches / expertTotal).toBeGreaterThan(easySwitches / easyTotal);
    });

    it('generates deterministic single adaptive trials', () => {
      const t0a = generateAdaptiveNoiseGateTrial(
        'adapt-navon-1',
        0,
        NOISE_GATE_ADAPTIVE_START_LEVEL,
        [],
      );
      const t0b = generateAdaptiveNoiseGateTrial(
        'adapt-navon-1',
        0,
        NOISE_GATE_ADAPTIVE_START_LEVEL,
        [],
      );
      expect(t0a).toEqual(t0b);
      expect(t0a.isRuleSwitch).toBe(false);
      assertTrialInvariants(t0a);
    });
  });

  describe('real adaptive 3-up / 1-down staircase and dynamic challengeRating', () => {
    it('matches the exact 7-level adaptive staircase schedule and 3-up / 1-down transitions', () => {
      expect(NOISE_GATE_ADAPTIVE_LEVELS).toHaveLength(7);
      expect(NOISE_GATE_ADAPTIVE_LEVELS[0]).toEqual({
        level: 0,
        roundTimeMs: 3200,
        incongruentRate: 0.5,
        ruleSwitchRate: 0.15,
        challengeRating: 0.16,
      });
      expect(NOISE_GATE_ADAPTIVE_LEVELS[6]).toEqual({
        level: 6,
        roundTimeMs: 1480,
        incongruentRate: 0.92,
        ruleSwitchRate: 0.72,
        challengeRating: 1.0,
      });

      let sc = createNoiseGateStaircase(2);
      sc = stepNoiseGateAdaptiveStaircase(sc, true);
      expect(sc.level).toBe(2);
      sc = stepNoiseGateAdaptiveStaircase(sc, true);
      expect(sc.level).toBe(2);
      sc = stepNoiseGateAdaptiveStaircase(sc, true);
      expect(sc.level).toBe(3);
      sc = stepNoiseGateAdaptiveStaircase(sc, false);
      expect(sc.level).toBe(2);

      let top = createNoiseGateStaircase(NOISE_GATE_ADAPTIVE_LEVELS.length - 1);
      top = stepNoiseGateAdaptiveStaircase(top, true);
      top = stepNoiseGateAdaptiveStaircase(top, true);
      top = stepNoiseGateAdaptiveStaircase(top, true);
      expect(top.level).toBe(NOISE_GATE_ADAPTIVE_LEVELS.length - 1);

      let bottom = createNoiseGateStaircase(0);
      bottom = stepNoiseGateAdaptiveStaircase(bottom, false);
      expect(bottom.level).toBe(0);
    });

    it('steps UP on high accuracy and DOWN on low accuracy with dynamic challengeRating in [0, 1]', () => {
      const high = runAdaptiveReducerSession('adaptive-navon-9', true);
      const low = runAdaptiveReducerSession('adaptive-navon-9', false);

      expect(high.phase).toBe('results');
      expect(low.phase).toBe('results');

      expect(high.staircase.level).toBe(NOISE_GATE_ADAPTIVE_LEVELS.length - 1);
      expect(low.staircase.level).toBe(0);

      expect(high.config.roundTimeMs).toBeLessThan(low.config.roundTimeMs);
      expect(high.config.incongruentRate).toBeGreaterThan(low.config.incongruentRate);
      expect(high.config.ruleSwitchRate).toBeGreaterThan(low.config.ruleSwitchRate);

      expect(high.config.challengeRating).toBeGreaterThan(0.8);
      expect(high.config.challengeRating).toBeLessThanOrEqual(1);
      expect(low.config.challengeRating).toBeGreaterThanOrEqual(
        getNoiseGateAdaptiveLevel(0).challengeRating,
      );
      expect(low.config.challengeRating).toBeLessThan(0.3);
      expect(high.config.challengeRating).toBeGreaterThan(low.config.challengeRating);

      expect(computeNoiseGateAdaptiveChallengeRating(6, [2, 3, 4, 5, 6])).toBeGreaterThan(
        0.85,
      );
      expect(computeNoiseGateAdaptiveChallengeRating(0, [2, 1, 0, 0, 0])).toBeLessThan(0.3);
    });
  });

  describe('Navon interference tracking, scoring bonuses, pause safety, and bounds', () => {
    it('tracks globalVsLocalEffectMs and interferenceErrorCount accurately', () => {
      const high = runAdaptiveReducerSession('interference-seed-1', true);
      expect(high.stats.congruentTotal).toBeGreaterThan(0);
      expect(high.stats.incongruentTotal).toBeGreaterThan(0);
      expect(high.stats.interferenceErrorCount).toBe(0);

      const highSummary = computeSessionSummary(high.stats, high.config);
      expect(highSummary.congruentMeanRtMs).toBe(480);
      expect(highSummary.incongruentMeanRtMs).toBe(620);
      expect(highSummary.globalVsLocalEffectMs).toBe(140);

      const low = runAdaptiveReducerSession('interference-seed-1', false);
      expect(low.stats.incongruentTotal).toBeGreaterThan(0);
      expect(low.stats.interferenceErrorCount).toBe(low.stats.incongruentTotal);
    });

    it('awards incongruent and rule-switch bonuses and preserves remaining time across pause/resume', () => {
      const congruentTrial: NoiseGateTrial = {
        index: 0,
        rule: 'global',
        globalShape: 'circle',
        localShape: 'circle',
        isCongruent: true,
        isRuleSwitch: false,
        expectedShape: 'circle',
        distractorShape: 'circle',
        timeLimitMs: 2500,
      };
      const incongruentTrial: NoiseGateTrial = {
        ...congruentTrial,
        localShape: 'triangle',
        isCongruent: false,
        distractorShape: 'triangle',
      };
      const switchTrial: NoiseGateTrial = {
        ...incongruentTrial,
        isRuleSwitch: true,
      };

      const pCong = computePointsForCorrectTrial(congruentTrial, 500, 1);
      const pIncong = computePointsForCorrectTrial(incongruentTrial, 500, 1);
      const pSwitch = computePointsForCorrectTrial(switchTrial, 500, 1);
      expect(pIncong - pCong).toBe(25);
      expect(pSwitch - pIncong).toBe(35);

      let state = createInitialNoiseGateState();
      state = noiseGateReducer(state, {
        type: 'start-session',
        sessionId: 'pause-s',
        startedAtMs: 1_000,
        nowMs: 1_000,
        seed: 'pause-seed',
      });
      const initialLimit = state.rounds[0].timeLimitMs;
      state = noiseGateReducer(state, { type: 'pause', nowMs: 1_600 });
      expect(state.paused).toBe(true);
      expect(state.roundRemainingMs).toBe(initialLimit - 600);

      state = noiseGateReducer(state, { type: 'resume', nowMs: 11_600 });
      expect(state.paused).toBe(false);
      state = noiseGateReducer(state, {
        type: 'answer',
        shape: state.rounds[0].expectedShape,
        nowMs: 11_800,
      });
      expect(state.lastFeedback?.reactionMs).toBe(800);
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
            reactionTimesMs: [220, 260, 300],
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
