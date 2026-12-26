import { describe, expect, it } from '@jest/globals';
import { createRng, type DifficultyLevel } from '@/sdk';

import {
  EMBLEM_PAIRS,
  GAME_ID,
  MIN_EMBLEM_DISTANCE,
  RAPID_COUNT_ADAPTIVE_LEVELS,
  RAPID_COUNT_ADAPTIVE_START_LEVEL,
  SKY_VIEWBOX_HEIGHT,
  SKY_VIEWBOX_WIDTH,
  buildCountOptions,
  computePointsForCorrectRound,
  computeRapidCountAdaptiveChallengeRating,
  computeSessionSummary,
  createEmptyStats,
  createInitialFlashCensusState,
  createRapidCountStaircase,
  difficultyConfigFor,
  distanceBetween,
  flashCensusReducer,
  generateAdaptiveRapidCountRound,
  generateRapidCountSession,
  getEmblemSpec,
  getRapidCountAdaptiveLevel,
  meanOf,
  stepRapidCountAdaptiveStaircase,
  type FlashCensusState,
  type RapidCountRound,
} from '../engine';
import { SCORING_VERSION, versionToNumber } from '../versions';

const ALL_DIFFICULTIES: readonly DifficultyLevel[] = [
  'easy',
  'normal',
  'hard',
  'expert',
  'adaptive',
];

function assertRoundInvariants(round: RapidCountRound) {
  expect(round.targetKind).not.toBe(round.distractorKind);
  expect(getEmblemSpec(round.targetKind).shape).not.toBe(
    getEmblemSpec(round.distractorKind).shape,
  );

  const targets = round.emblems.filter((e) => e.isTarget);
  const distractors = round.emblems.filter((e) => !e.isTarget);
  expect(targets.length).toBe(round.targetCount);
  expect(distractors.length).toBe(round.distractorCount);
  expect(round.emblems.length).toBe(round.targetCount + round.distractorCount);

  for (const emblem of round.emblems) {
    expect(emblem.x).toBeGreaterThanOrEqual(16);
    expect(emblem.x).toBeLessThanOrEqual(SKY_VIEWBOX_WIDTH - 16);
    expect(emblem.y).toBeGreaterThanOrEqual(14);
    expect(emblem.y).toBeLessThanOrEqual(SKY_VIEWBOX_HEIGHT - 30);
    if (emblem.isTarget) {
      expect(emblem.kind).toBe(round.targetKind);
    } else {
      expect(emblem.kind).toBe(round.distractorKind);
    }
  }

  // Strict non-overlapping minimum center-to-center distance >= 30 SVG units.
  for (let i = 0; i < round.emblems.length; i += 1) {
    for (let j = i + 1; j < round.emblems.length; j += 1) {
      const dist = distanceBetween(round.emblems[i], round.emblems[j]);
      expect(dist).toBeGreaterThanOrEqual(MIN_EMBLEM_DISTANCE);
    }
  }

  // 4 strictly distinct, ascending positive integer options including targetCount.
  expect(round.options.length).toBe(4);
  expect(new Set(round.options).size).toBe(4);
  expect(round.options).toContain(round.targetCount);
  for (let i = 0; i < round.options.length; i += 1) {
    expect(Number.isInteger(round.options[i])).toBe(true);
    expect(round.options[i]).toBeGreaterThanOrEqual(1);
    expect(Math.abs(round.options[i] - round.targetCount)).toBeLessThanOrEqual(3);
    if (i > 0) {
      expect(round.options[i]).toBeGreaterThan(round.options[i - 1]);
    }
  }

  expect(round.flashMs).toBeGreaterThanOrEqual(750);
  expect(round.responseWindowMs).toBeGreaterThanOrEqual(3000);
}

function pickWrongOption(round: RapidCountRound): number {
  const wrong = round.options.find((opt) => opt !== round.targetCount);
  if (wrong === undefined) {
    throw new Error('Expected at least one distractor option');
  }
  return wrong;
}

function runAdaptiveReducerSession(
  seed: string,
  answerCorrectly: boolean,
): FlashCensusState {
  let state = createInitialFlashCensusState();
  state = flashCensusReducer(state, { type: 'select-difficulty', level: 'adaptive' });
  let now = 1_000;
  state = flashCensusReducer(state, {
    type: 'start-session',
    sessionId: 'sim-session',
    startedAtMs: now,
    nowMs: now,
    seed,
  });

  const planned = state.config.rounds;
  for (let i = 0; i < planned; i += 1) {
    expect(state.phase).toBe('flash');
    const round = state.rounds[state.roundIndex];
    expect(round).toBeDefined();
    assertRoundInvariants(round);

    now += round.flashMs;
    state = flashCensusReducer(state, { type: 'flash-complete', nowMs: now });
    expect(state.phase).toBe('answer');

    now += 720;
    const count = answerCorrectly ? round.targetCount : pickWrongOption(round);
    state = flashCensusReducer(state, { type: 'answer', count, nowMs: now });
    expect(state.phase).toBe('feedback');

    now += 700;
    state = flashCensusReducer(state, { type: 'advance-round', nowMs: now });
  }

  return state;
}

describe(`${GAME_ID} engine`, () => {
  describe('difficulty profiles, versions, and emblem specs', () => {
    it('defines valid finite configs for all 5 difficulty profiles', () => {
      expect(difficultyConfigFor('easy').rounds).toBe(10);
      expect(difficultyConfigFor('normal').rounds).toBe(12);
      expect(difficultyConfigFor('adaptive').rounds).toBe(12);
      expect(difficultyConfigFor('hard').rounds).toBe(14);
      expect(difficultyConfigFor('expert').rounds).toBe(16);

      for (const level of ALL_DIFFICULTIES) {
        const cfg = difficultyConfigFor(level);
        expect(cfg.level).toBe(level);
        expect(cfg.minTargets).toBeGreaterThanOrEqual(4);
        expect(cfg.maxTargets).toBeGreaterThanOrEqual(cfg.minTargets);
        expect(cfg.maxTargets).toBeLessThanOrEqual(13);
        expect(cfg.minDistractors).toBeGreaterThanOrEqual(0);
        expect(cfg.maxDistractors).toBeGreaterThanOrEqual(cfg.minDistractors);
        expect(cfg.flashMs).toBeGreaterThanOrEqual(760);
        expect(cfg.responseWindowMs).toBeGreaterThanOrEqual(3200);
        expect(cfg.challengeRating).toBeGreaterThan(0);
        expect(cfg.challengeRating).toBeLessThanOrEqual(1);
      }

      expect(SCORING_VERSION).toBe('1.0.0');
      expect(versionToNumber('1.0.0')).toBeGreaterThan(0);
      expect(meanOf([])).toBeNull();
      expect(meanOf([600, 701])).toBe(651);
    });

    it('pairs distinct shapes and colors for colorblind-accessible cue banners', () => {
      for (const pair of EMBLEM_PAIRS) {
        const targetSpec = getEmblemSpec(pair.target);
        const distractorSpec = getEmblemSpec(pair.distractor);
        expect(targetSpec.shape).not.toBe(distractorSpec.shape);
        expect(targetSpec.symbol).not.toBe(distractorSpec.symbol);
        expect(targetSpec.cueUpper).toContain(targetSpec.symbol);
      }
    });

    it('exposes the exact 7-tier adaptive level table (0..6)', () => {
      expect(RAPID_COUNT_ADAPTIVE_LEVELS.length).toBe(7);
      expect(RAPID_COUNT_ADAPTIVE_START_LEVEL).toBe(2);
      expect(getRapidCountAdaptiveLevel(0)).toMatchObject({
        minTargets: 4,
        maxTargets: 6,
        minDistractors: 0,
        maxDistractors: 0,
        flashMs: 1500,
        challengeRating: 0.16,
      });
      expect(getRapidCountAdaptiveLevel(2)).toMatchObject({
        minTargets: 5,
        maxTargets: 8,
        minDistractors: 2,
        maxDistractors: 3,
        flashMs: 1250,
        challengeRating: 0.46,
      });
      expect(getRapidCountAdaptiveLevel(6)).toMatchObject({
        minTargets: 9,
        maxTargets: 13,
        minDistractors: 6,
        maxDistractors: 7,
        flashMs: 760,
        challengeRating: 1.0,
      });
    });
  });

  describe('deterministic generation, non-overlapping placement, and options', () => {
    it('is deterministic for the same seed and strictly non-overlapping (>= 30 SVG units) across all difficulties', () => {
      for (const level of ALL_DIFFICULTIES) {
        const first = generateRapidCountSession('canyon-seed-1', level);
        const second = generateRapidCountSession('canyon-seed-1', level);
        const other = generateRapidCountSession('canyon-seed-2', level);

        expect(first).toEqual(second);
        expect(first.rounds.length).toBe(first.config.rounds);
        expect(
          first.rounds.map((r) => `${r.targetKind}:${r.targetCount}:${r.emblems[0]?.x}`),
        ).not.toEqual(
          other.rounds.map((r) => `${r.targetKind}:${r.targetCount}:${r.emblems[0]?.x}`),
        );

        for (const round of first.rounds) {
          assertRoundInvariants(round);
        }
      }
    });

    it('enforces minimum center-to-center distance >= 30 SVG units even at maximum density (Level 6, up to 20 emblems)', () => {
      let maxEmblemsSeen = 0;
      for (let s = 0; s < 40; s += 1) {
        const round = generateAdaptiveRapidCountRound(`dense-seed-${s}`, s, 6, []);
        assertRoundInvariants(round);
        maxEmblemsSeen = Math.max(maxEmblemsSeen, round.emblems.length);
      }
      expect(maxEmblemsSeen).toBeGreaterThanOrEqual(18);
    });

    it('builds 4 distinct positive close options with balanced target positions', () => {
      const seenIndices = new Set<number>();
      for (let s = 0; s < 40; s += 1) {
        const rng = createRng(`opts-${s}`);
        const target = 4 + (s % 10);
        const opts = buildCountOptions(rng, target);
        expect(opts.length).toBe(4);
        expect(new Set(opts).size).toBe(4);
        expect(opts.every((v) => v >= 1)).toBe(true);
        const idx = opts.indexOf(target);
        expect(idx).toBeGreaterThanOrEqual(0);
        seenIndices.add(idx);
      }
      expect(seenIndices.size).toBe(4);
    });
  });

  describe('real adaptive 2-up / 1-down staircase and dynamic challengeRating', () => {
    it('steps up on 2 consecutive correct rounds and down immediately on 1 miss with clamping', () => {
      let sc = createRapidCountStaircase(2);
      sc = stepRapidCountAdaptiveStaircase(sc, true);
      expect(sc.level).toBe(2);
      expect(sc.consecutivePasses).toBe(1);

      sc = stepRapidCountAdaptiveStaircase(sc, true);
      expect(sc.level).toBe(3);
      expect(sc.consecutivePasses).toBe(0);

      sc = stepRapidCountAdaptiveStaircase(sc, false);
      expect(sc.level).toBe(2);
      expect(sc.consecutivePasses).toBe(0);

      let top = createRapidCountStaircase(6);
      top = stepRapidCountAdaptiveStaircase(top, true);
      top = stepRapidCountAdaptiveStaircase(top, true);
      expect(top.level).toBe(6);

      let bottom = createRapidCountStaircase(0);
      bottom = stepRapidCountAdaptiveStaircase(bottom, false);
      expect(bottom.level).toBe(0);
    });

    it('climbs to Level 6 on high accuracy and drops to Level 0 on low accuracy with dynamic challengeRating', () => {
      const high = runAdaptiveReducerSession('adaptive-census-7', true);
      const low = runAdaptiveReducerSession('adaptive-census-7', false);

      expect(high.phase).toBe('results');
      expect(low.phase).toBe('results');
      expect(high.staircase.level).toBe(6);
      expect(low.staircase.level).toBe(0);

      expect(high.config.flashMs).toBeLessThan(low.config.flashMs);
      expect(high.config.maxTargets).toBeGreaterThan(low.config.maxTargets);
      expect(high.config.maxDistractors).toBeGreaterThan(low.config.maxDistractors);

      expect(high.config.challengeRating).toBeGreaterThan(0.8);
      expect(high.config.challengeRating).toBeLessThanOrEqual(1);
      expect(low.config.challengeRating).toBeGreaterThanOrEqual(0.16);
      expect(low.config.challengeRating).toBeLessThan(0.28);
      expect(high.config.challengeRating).toBeGreaterThan(low.config.challengeRating);

      // Low-accuracy run settles at Level 0 (0 distractors on later rounds).
      expect(low.rounds[low.rounds.length - 1]?.distractorCount).toBe(0);
      // High-accuracy run climbs to Level 6 (6–7 distractors on later rounds).
      expect(high.rounds[high.rounds.length - 1]?.distractorCount).toBeGreaterThanOrEqual(6);

      expect(computeRapidCountAdaptiveChallengeRating(6, [2, 3, 4, 5, 6])).toBeGreaterThan(0.85);
      expect(computeRapidCountAdaptiveChallengeRating(0, [2, 1, 0, 0, 0])).toBeLessThan(0.28);
    });
  });

  describe('reducer transitions, pause/resume safety, scoring, and normalizedResult', () => {
    it('preserves remaining flash and answer timers across pause/resume and handles timeout', () => {
      let state = createInitialFlashCensusState();
      state = flashCensusReducer(state, {
        type: 'start-session',
        sessionId: 'pause-census',
        startedAtMs: 1_000,
        nowMs: 1_000,
        seed: 'pause-seed',
      });
      const r0 = state.rounds[0];
      expect(state.phase).toBe('flash');

      // Pause mid-flash and resume 5 seconds later.
      state = flashCensusReducer(state, { type: 'pause', nowMs: 1_400 });
      expect(state.paused).toBe(true);
      expect(state.phaseRemainingMs).toBe(r0.flashMs - 400);

      state = flashCensusReducer(state, { type: 'resume', nowMs: 6_400 });
      expect(state.paused).toBe(false);
      expect(state.phaseDeadlineMs).toBe(6_400 + r0.flashMs - 400);

      // Complete flash -> answer phase.
      const answerStart = 6_400 + r0.flashMs - 400;
      state = flashCensusReducer(state, { type: 'flash-complete', nowMs: answerStart });
      expect(state.phase).toBe('answer');

      // Pause mid-answer and resume 10 seconds later; reaction time must exclude pause gap.
      state = flashCensusReducer(state, { type: 'pause', nowMs: answerStart + 500 });
      expect(state.phaseRemainingMs).toBe(r0.responseWindowMs - 500);
      state = flashCensusReducer(state, { type: 'resume', nowMs: answerStart + 10_500 });
      state = flashCensusReducer(state, {
        type: 'answer',
        count: r0.targetCount,
        nowMs: answerStart + 10_750,
      });
      expect(state.phase).toBe('feedback');
      expect(state.lastFeedback?.kind).toBe('correct');
      expect(state.lastFeedback?.reactionMs).toBe(750);

      // Advance to round 1 and test timeout.
      state = flashCensusReducer(state, { type: 'advance-round', nowMs: answerStart + 11_500 });
      expect(state.phase).toBe('flash');
      state = flashCensusReducer(state, { type: 'flash-complete', nowMs: answerStart + 13_000 });
      state = flashCensusReducer(state, { type: 'answer-timeout', nowMs: answerStart + 18_000 });
      expect(state.phase).toBe('feedback');
      expect(state.lastFeedback?.kind).toBe('timeout');
      expect(state.stats.timeoutCount).toBe(1);
    });

    it('awards higher points for denser target+distractor rounds and clamps normalizedResult to [0, 1]', () => {
      const rLight = generateAdaptiveRapidCountRound('score-seed', 0, 0, []);
      const rDense = generateAdaptiveRapidCountRound('score-seed', 0, 6, []);
      expect(computePointsForCorrectRound(rDense, 700, 1)).toBeGreaterThan(
        computePointsForCorrectRound(rLight, 700, 1),
      );

      const cfg = difficultyConfigFor('normal');
      const cases = [
        computeSessionSummary(createEmptyStats(), cfg),
        computeSessionSummary(
          {
            ...createEmptyStats(),
            roundsPlayed: cfg.rounds,
            correctCount: cfg.rounds,
            answeredCount: cfg.rounds,
            bestStreak: cfg.rounds,
            reactionTimesMs: [350, 420, 480],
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
        computeSessionSummary(createEmptyStats(), cfg, 1.4),
        computeSessionSummary(createEmptyStats(), cfg, -0.3),
      ];

      for (const s of cases) {
        expect(Number.isFinite(s.normalizedResult)).toBe(true);
        expect(s.normalizedResult).toBeGreaterThanOrEqual(0);
        expect(s.normalizedResult).toBeLessThanOrEqual(1);
      }
      expect(cases[1].normalizedResult).toBeCloseTo(1, 10);
      expect(cases[2].normalizedResult).toBe(0);
      expect(cases[3].normalizedResult).toBe(1);
      expect(cases[4].normalizedResult).toBe(0);
    });
  });
});
