import { describe, expect, it } from '@jest/globals';
import type { DifficultyLevel } from '@/sdk';

import {
  CELL_COUNT,
  ECHO_PULSE_ADAPTIVE_BLOCK_SIZE,
  ECHO_PULSE_ADAPTIVE_LEVELS,
  ECHO_PULSE_ADAPTIVE_START_LEVEL,
  ECHO_PULSE_CONFIGS,
  GAME_ID,
  buildForcedEchoPulseOutcomes,
  computeEchoPulseAdaptiveChallengeRating,
  evaluateEchoPulseBeat,
  generateEchoPulseAdaptiveBlock,
  generateEchoPulseInitialAdaptiveSequence,
  generateEchoPulseSequence,
  getEchoPulseAdaptiveLevel,
  getEchoPulseConfig,
  nextEchoPulseAdaptiveLevel,
  summarizeEchoPulseSession,
  type EchoPulseBeat,
  type EchoPulseBeatOutcome,
} from '../engine';

const ALL_DIFFICULTIES: readonly DifficultyLevel[] = [
  'easy',
  'normal',
  'hard',
  'expert',
  'adaptive',
];

function assertSequenceInvariants(beats: readonly EchoPulseBeat[]) {
  const cells = beats.map((b) => b.cell);
  let scoredCount = 0;

  for (let i = 0; i < beats.length; i += 1) {
    const beat = beats[i];
    expect(beat.index).toBe(i);
    expect(Number.isInteger(beat.cell)).toBe(true);
    expect(beat.cell).toBeGreaterThanOrEqual(0);
    expect(beat.cell).toBeLessThan(CELL_COUNT);
    expect(beat.nBack).toBeGreaterThanOrEqual(1);
    expect(beat.beatWindowMs).toBeGreaterThan(0);

    if (beat.isWarmup) {
      expect(beat.scoredIndex).toBeNull();
      expect(beat.isMatch).toBe(false);
      expect(beat.isLure).toBe(false);
      expect(beat.referenceCell).toBeNull();
    } else {
      expect(beat.scoredIndex).toBe(scoredCount);
      scoredCount += 1;

      const expectedRef = cells[i - beat.nBack];
      expect(beat.referenceCell).toBe(expectedRef);
      expect(beat.isMatch).toBe(beat.cell === expectedRef);

      if (beat.isLure) {
        expect(beat.isMatch).toBe(false);
        const nearMinus = beat.nBack - 1 >= 1 && i - (beat.nBack - 1) >= 0
          ? cells[i - (beat.nBack - 1)]
          : -1;
        const nearPlus = i - (beat.nBack + 1) >= 0 ? cells[i - (beat.nBack + 1)] : -1;
        expect(beat.cell === nearMinus || beat.cell === nearPlus).toBe(true);
      }
    }
  }
}

function makeBlockOutcomes(correctCount: number, total = 4): EchoPulseBeatOutcome[] {
  return Array.from({ length: total }, (_, idx) => ({
    beatIndex: idx + 2,
    scoredIndex: idx,
    isMatch: idx % 2 === 0,
    isLure: false,
    response: idx < correctCount ? (idx % 2 === 0 ? 'match' : 'different') : 'timeout',
    correct: idx < correctCount,
    pointsEarned: idx < correctCount ? 100 : 0,
    streakAfter: idx < correctCount ? idx + 1 : 0,
    reactionMs: idx < correctCount ? 700 : null,
  }));
}

describe(`${GAME_ID} engine`, () => {
  describe('difficulty profiles', () => {
    it('defines valid finite configs for all 5 difficulty profiles', () => {
      for (const difficulty of ALL_DIFFICULTIES) {
        const cfg = getEchoPulseConfig(difficulty);
        expect(cfg).toEqual(ECHO_PULSE_CONFIGS[difficulty]);
        expect(cfg.difficulty).toBe(difficulty);
        expect(Number.isFinite(cfg.nBack) && cfg.nBack >= 1).toBe(true);
        expect(Number.isFinite(cfg.scoredBeats) && cfg.scoredBeats > 0).toBe(true);
        expect(Number.isFinite(cfg.beatWindowMs) && cfg.beatWindowMs > 0).toBe(true);
        expect(Number.isFinite(cfg.warmupBeatMs) && cfg.warmupBeatMs > 0).toBe(true);
        expect(Number.isFinite(cfg.lureRate) && cfg.lureRate >= 0 && cfg.lureRate <= 1).toBe(true);
        expect(cfg.rewardHint.length).toBeGreaterThan(0);
      }
    });

    it('orders adaptive staircase challengeRating monotonically within (0, 1]', () => {
      for (let i = 0; i < ECHO_PULSE_ADAPTIVE_LEVELS.length; i += 1) {
        const lvl = getEchoPulseAdaptiveLevel(i);
        expect(lvl.level).toBe(i);
        expect(lvl.challengeRating).toBeGreaterThan(0);
        expect(lvl.challengeRating).toBeLessThanOrEqual(1);
        if (i > 0) {
          expect(lvl.challengeRating).toBeGreaterThan(
            ECHO_PULSE_ADAPTIVE_LEVELS[i - 1].challengeRating,
          );
        }
      }
      // Clamping out-of-range indices stays safe.
      expect(getEchoPulseAdaptiveLevel(-5).level).toBe(0);
      expect(getEchoPulseAdaptiveLevel(99).level).toBe(ECHO_PULSE_ADAPTIVE_LEVELS.length - 1);
    });
  });

  describe('deterministic seeded generation', () => {
    it('produces identical sequences for the same seed and distinct sequences for different seeds', () => {
      for (const difficulty of ALL_DIFFICULTIES) {
        const first = generateEchoPulseSequence('seed-alpha', difficulty);
        const second = generateEchoPulseSequence('seed-alpha', difficulty);
        const other = generateEchoPulseSequence('seed-beta', difficulty);

        expect(first).toEqual(second);
        expect(first.map((b) => b.cell)).not.toEqual(other.map((b) => b.cell));
      }
    });

    it('produces deterministic adaptive initial sequences and appended blocks', () => {
      const initA = generateEchoPulseInitialAdaptiveSequence('adapt-seed-1');
      const initB = generateEchoPulseInitialAdaptiveSequence('adapt-seed-1');
      const initOther = generateEchoPulseInitialAdaptiveSequence('adapt-seed-2');

      expect(initA).toEqual(initB);
      expect(initA.map((b) => b.cell)).not.toEqual(initOther.map((b) => b.cell));

      const blockA = generateEchoPulseAdaptiveBlock('adapt-seed-1', 1, initA, 3);
      const blockB = generateEchoPulseAdaptiveBlock('adapt-seed-1', 1, initA, 3);
      expect(blockA).toEqual(blockB);
      expect(blockA.length).toBe(initA.length + ECHO_PULSE_ADAPTIVE_BLOCK_SIZE);
    });
  });

  describe('sequence, target, and lure invariants', () => {
    it('maintains warmup, match, referenceCell, and lure invariants across all difficulties', () => {
      for (const difficulty of ALL_DIFFICULTIES) {
        const cfg = getEchoPulseConfig(difficulty);
        const beats = generateEchoPulseSequence(`inv-${difficulty}-42`, difficulty);

        expect(beats.length).toBe(cfg.nBack + cfg.scoredBeats);
        const warmups = beats.filter((b) => b.isWarmup);
        const scored = beats.filter((b) => !b.isWarmup);
        expect(warmups.length).toBe(cfg.nBack);
        expect(new Set(warmups.map((b) => b.cell)).size).toBe(cfg.nBack);
        expect(scored.length).toBe(cfg.scoredBeats);

        const expectedMatches = Math.max(1, Math.round(cfg.scoredBeats * 0.4));
        expect(scored.filter((b) => b.isMatch).length).toBe(expectedMatches);

        assertSequenceInvariants(beats);
      }
    });

    it('generates lure traps on hard/expert difficulties while keeping match/lure disjoint', () => {
      let luresSeen = 0;
      for (let s = 0; s < 10; s += 1) {
        const beats = generateEchoPulseSequence(`lure-check-${s}`, 'hard');
        assertSequenceInvariants(beats);
        luresSeen += beats.filter((b) => b.isLure).length;
      }
      expect(luresSeen).toBeGreaterThan(0);
    });
  });

  describe('real adaptive staircase and dynamic challengeRating', () => {
    it('steps up on >85% block accuracy, holds on 75–85%, and steps down on <75%', () => {
      expect(nextEchoPulseAdaptiveLevel(2, makeBlockOutcomes(4, 4))).toBe(3);
      expect(nextEchoPulseAdaptiveLevel(2, makeBlockOutcomes(3, 4))).toBe(2);
      expect(nextEchoPulseAdaptiveLevel(2, makeBlockOutcomes(2, 4))).toBe(1);
      expect(nextEchoPulseAdaptiveLevel(2, makeBlockOutcomes(0, 4))).toBe(1);

      // Boundary clamping.
      expect(nextEchoPulseAdaptiveLevel(5, makeBlockOutcomes(4, 4))).toBe(5);
      expect(nextEchoPulseAdaptiveLevel(0, makeBlockOutcomes(0, 4))).toBe(0);
      expect(nextEchoPulseAdaptiveLevel(2, [])).toBe(2);
    });

    it('interpolates nBack up to 3-Back on high accuracy and down to 1-Back on low accuracy with distinct challengeRating', () => {
      const simulateAdaptiveRun = (perfect: boolean) => {
        const seed = 'adaptive-sim-seed';
        let level = ECHO_PULSE_ADAPTIVE_START_LEVEL;
        const blockLevels = [level];
        let beats = generateEchoPulseInitialAdaptiveSequence(seed, level);
        const outcomes: EchoPulseBeatOutcome[] = [];
        let streak = 0;

        for (let blockIdx = 0; blockIdx < 4; blockIdx += 1) {
          const scored = beats.filter((b) => !b.isWarmup);
          const blockBeats = scored.slice(
            blockIdx * ECHO_PULSE_ADAPTIVE_BLOCK_SIZE,
            (blockIdx + 1) * ECHO_PULSE_ADAPTIVE_BLOCK_SIZE,
          );
          const blockOutcomes: EchoPulseBeatOutcome[] = [];
          for (const beat of blockBeats) {
            const response = perfect
              ? beat.isMatch
                ? 'match'
                : 'different'
              : beat.isMatch
                ? 'different'
                : 'match';
            const outcome = evaluateEchoPulseBeat(
              beat,
              response,
              perfect ? 650 : 1800,
              streak,
              beat.beatWindowMs,
            );
            streak = outcome.streakAfter;
            outcomes.push(outcome);
            blockOutcomes.push(outcome);
          }

          level = nextEchoPulseAdaptiveLevel(level, blockOutcomes);
          if (blockIdx < 3) {
            blockLevels.push(level);
            beats = generateEchoPulseAdaptiveBlock(seed, blockIdx + 1, beats, level);
          }
        }

        assertSequenceInvariants(beats);
        const challengeRating = computeEchoPulseAdaptiveChallengeRating(level, blockLevels);
        const summary = summarizeEchoPulseSession(beats, outcomes, getEchoPulseConfig('adaptive'));
        return { level, blockLevels, beats, challengeRating, summary };
      };

      const highRun = simulateAdaptiveRun(true);
      const lowRun = simulateAdaptiveRun(false);

      // High accuracy: 2 -> 3 -> 4 (3-Back) -> 5 (3-Back)
      expect(highRun.level).toBe(5);
      expect(highRun.summary.nBack).toBe(3);
      expect(highRun.beats.some((b) => !b.isWarmup && b.nBack === 2)).toBe(true);
      expect(highRun.beats.some((b) => !b.isWarmup && b.nBack === 3)).toBe(true);

      // Low accuracy: 2 -> 1 (1-Back) -> 0 (1-Back) -> 0 (1-Back)
      expect(lowRun.level).toBe(0);
      expect(lowRun.summary.nBack).toBe(1);
      expect(lowRun.beats.some((b) => !b.isWarmup && b.nBack === 2)).toBe(true);
      expect(lowRun.beats.some((b) => !b.isWarmup && b.nBack === 1)).toBe(true);

      // Dynamic challengeRating strictly in [0, 1] and never hardcoded 0.5 across both runs.
      expect(highRun.challengeRating).toBeGreaterThan(0.75);
      expect(highRun.challengeRating).toBeLessThanOrEqual(1);
      expect(lowRun.challengeRating).toBeGreaterThanOrEqual(0.15);
      expect(lowRun.challengeRating).toBeLessThan(0.35);
      expect(highRun.challengeRating).not.toBe(0.5);
      expect(lowRun.challengeRating).not.toBe(0.5);
      expect(highRun.challengeRating).toBeGreaterThan(lowRun.challengeRating);
    });
  });

  describe('scoring and normalizedResult bounds', () => {
    it('awards lure bonus on correct lure rejections and zeros out misses/timeouts', () => {
      const lureBeat: EchoPulseBeat = {
        index: 4,
        scoredIndex: 2,
        cell: 3,
        isWarmup: false,
        isMatch: false,
        isLure: true,
        referenceCell: 7,
        nBack: 2,
        beatWindowMs: 2500,
        lureRate: 0.3,
      };
      const plainNonMatch: EchoPulseBeat = { ...lureBeat, isLure: false };

      const lureOk = evaluateEchoPulseBeat(lureBeat, 'different', 500, 1, 2500);
      const plainOk = evaluateEchoPulseBeat(plainNonMatch, 'different', 500, 1, 2500);
      expect(lureOk.correct).toBe(true);
      expect(lureOk.pointsEarned - plainOk.pointsEarned).toBe(20);
      expect(lureOk.streakAfter).toBe(2);

      const falseAlarm = evaluateEchoPulseBeat(lureBeat, 'match', 500, 4, 2500);
      expect(falseAlarm.correct).toBe(false);
      expect(falseAlarm.pointsEarned).toBe(0);
      expect(falseAlarm.streakAfter).toBe(0);

      const timedOut = evaluateEchoPulseBeat(lureBeat, 'timeout', 2500, 4, 2500);
      expect(timedOut.correct).toBe(false);
      expect(timedOut.pointsEarned).toBe(0);
      expect(timedOut.reactionMs).toBeNull();
    });

    it('keeps normalizedResult strictly within [0, 1] across extreme and forced sessions', () => {
      for (const difficulty of ALL_DIFFICULTIES) {
        const cfg = getEchoPulseConfig(difficulty);
        const beats = generateEchoPulseSequence(`score-${difficulty}`, difficulty);

        const winSummary = summarizeEchoPulseSession(
          beats,
          buildForcedEchoPulseOutcomes(beats, cfg, 'win'),
          cfg,
        );
        const loseSummary = summarizeEchoPulseSession(
          beats,
          buildForcedEchoPulseOutcomes(beats, cfg, 'lose'),
          cfg,
        );
        const timeoutOutcomes = beats
          .filter((b) => !b.isWarmup)
          .map((b) => evaluateEchoPulseBeat(b, 'timeout', null, 0, b.beatWindowMs));
        const timeoutSummary = summarizeEchoPulseSession(beats, timeoutOutcomes, cfg);
        const emptySummary = summarizeEchoPulseSession(beats, [], cfg);

        for (const summary of [winSummary, loseSummary, timeoutSummary, emptySummary]) {
          expect(Number.isFinite(summary.normalizedResult)).toBe(true);
          expect(summary.normalizedResult).toBeGreaterThanOrEqual(0);
          expect(summary.normalizedResult).toBeLessThanOrEqual(1);
        }

        expect(winSummary.accuracy).toBe(1);
        expect(winSummary.normalizedResult).toBeGreaterThan(0.9);
        expect(loseSummary.normalizedResult).toBe(0);
        expect(timeoutSummary.normalizedResult).toBe(0);
        expect(timeoutSummary.timeouts).toBe(cfg.scoredBeats);
        expect(emptySummary.normalizedResult).toBe(0);
      }
    });
  });
});
