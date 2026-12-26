import { describe, expect, it } from '@jest/globals';
import type { DifficultyLevel } from '@/sdk';

import {
  DOUBLE_PEARL_BONUS_MS,
  DUAL_KEY_ADAPTIVE_LEVELS,
  DUAL_KEY_ADAPTIVE_START_LEVEL,
  GAME_ID,
  GAME_VERSION,
  GENERATOR_VERSION,
  LANE_DESCRIPTORS,
  SCORING_VERSION,
  computeDualKeyAdaptiveChallengeRating,
  computePointsForClearedBeat,
  computeSessionSummary,
  createEmptyStats,
  createInitialDualKeyState,
  difficultyConfigFor,
  dualKeyReducer,
  firstUnlitLane,
  generateAdaptiveDualKeyBeat,
  generateDualKeySession,
  getDualKeyAdaptiveLevel,
  laneDescriptorFor,
  laneTargetSignature,
  meanOf,
  stepDualKeyAdaptiveStaircase,
  type DualKeyBeat,
  type DualKeyState,
} from '../engine';
import { versionToNumber } from '../versions';

const ALL_DIFFICULTIES: readonly DifficultyLevel[] = [
  'easy',
  'normal',
  'hard',
  'expert',
  'adaptive',
];

function assertBeatInvariants(beat: DualKeyBeat) {
  expect(beat.targetLanes.length).toBe(beat.isDouble ? 2 : 1);
  if (beat.isDouble) {
    expect(beat.targetLanes[0]).toBeLessThan(beat.targetLanes[1]);
  }
  for (const lane of beat.targetLanes) {
    expect(lane).toBeGreaterThanOrEqual(0);
    expect(lane).toBeLessThanOrEqual(3);
  }
  expect(beat.timeLimitMs).toBeGreaterThanOrEqual(1080);
  expect(Number.isFinite(beat.timeLimitMs)).toBe(true);
  expect(beat.wavePhase).toBeGreaterThanOrEqual(0);
  expect(beat.wavePhase).toBeLessThan(4);
}

function runAdaptiveReducerSession(seed: string, answerCorrectly: boolean): DualKeyState {
  let state = createInitialDualKeyState();
  state = dualKeyReducer(state, { type: 'select-difficulty', level: 'adaptive' });
  let now = 1_000;
  state = dualKeyReducer(state, {
    type: 'start-session',
    sessionId: 'sim-dual-key-session',
    startedAtMs: now,
    nowMs: now,
    seed,
  });

  const planned = state.config.beats;
  for (let i = 0; i < planned; i += 1) {
    const beat = state.beats[state.beatIndex];
    expect(beat).toBeDefined();
    assertBeatInvariants(beat);
    if (i === 0) {
      expect(beat.isDouble).toBe(false);
    }

    if (answerCorrectly) {
      // Alternate tap order on Double-Pearl beats to verify any-order clearing.
      const order =
        beat.isDouble && i % 2 === 1 ? [...beat.targetLanes].reverse() : beat.targetLanes;
      for (let tapIdx = 0; tapIdx < order.length; tapIdx += 1) {
        now += tapIdx === 0 ? 340 : 190;
        state = dualKeyReducer(state, { type: 'tap-lane', lane: order[tapIdx], nowMs: now });
        if (tapIdx < order.length - 1) {
          expect(state.phase).toBe('playing');
          expect(state.lockedLanes).toContain(order[tapIdx]);
        }
      }
    } else {
      now += 420;
      state = dualKeyReducer(state, {
        type: 'tap-lane',
        lane: firstUnlitLane(beat.targetLanes),
        nowMs: now,
      });
    }

    expect(state.phase).toBe('feedback');
    now += 300;
    state = dualKeyReducer(state, { type: 'advance-beat', nowMs: now });
  }

  return state;
}

describe(`${GAME_ID} engine`, () => {
  describe('versions, difficulty profiles, and lane helpers', () => {
    it('exports packed version metadata and exact beat counts for all 5 difficulty levels', () => {
      expect(GAME_ID).toBe('speed-mirror-tap');
      expect(GAME_VERSION).toBe('1.0.0');
      expect(GENERATOR_VERSION).toBe('1.0.0');
      expect(SCORING_VERSION).toBe('1.0.0');
      expect(versionToNumber('1.0.0')).toBeGreaterThan(0);

      expect(difficultyConfigFor('easy').beats).toBe(20);
      expect(difficultyConfigFor('normal').beats).toBe(24);
      expect(difficultyConfigFor('hard').beats).toBe(26);
      expect(difficultyConfigFor('expert').beats).toBe(30);
      expect(difficultyConfigFor('adaptive').beats).toBe(24);

      for (const level of ALL_DIFFICULTIES) {
        const cfg = difficultyConfigFor(level);
        expect(cfg.level).toBe(level);
        expect(Number.isFinite(cfg.beats) && cfg.beats > 0).toBe(true);
        expect(Number.isFinite(cfg.beatTimeMs) && cfg.beatTimeMs >= 1200).toBe(true);
        expect(cfg.doubleRate).toBeGreaterThanOrEqual(0);
        expect(cfg.doubleRate).toBeLessThanOrEqual(1);
        expect(cfg.challengeRating).toBeGreaterThan(0);
        expect(cfg.challengeRating).toBeLessThanOrEqual(1);
      }
    });

    it('maps all 4 lane descriptors, signatures, unlit pickers, and means accurately', () => {
      expect(LANE_DESCRIPTORS.map((d) => `${d.keyNumber}:${d.label}`)).toEqual([
        '1:Wave',
        '2:Shell',
        '3:Star',
        '4:Anchor',
      ]);
      expect(laneDescriptorFor(0).emblem).toBe('wave');
      expect(laneDescriptorFor(1).emblem).toBe('shell');
      expect(laneDescriptorFor(2).emblem).toBe('star');
      expect(laneDescriptorFor(3).emblem).toBe('anchor');

      expect(laneTargetSignature([1])).toBe('1');
      expect(laneTargetSignature([0, 3])).toBe('0,3');
      expect(firstUnlitLane([0, 1])).toBe(2);
      expect(firstUnlitLane([1])).toBe(0);

      expect(meanOf([])).toBeNull();
      expect(meanOf([340, 441])).toBe(391);
    });
  });

  describe('deterministic seeded generation', () => {
    it('produces identical sessions for the same seed, distinct sessions for different seeds, single-pearl beat 0, and never 3+ identical patterns in a row', () => {
      for (const level of ALL_DIFFICULTIES) {
        const first = generateDualKeySession('reef-seed-1', level);
        const second = generateDualKeySession('reef-seed-1', level);
        const other = generateDualKeySession('reef-seed-2', level);

        expect(first).toEqual(second);
        expect(first.beats.length).toBe(first.config.beats);
        expect(first.beats[0].isDouble).toBe(false);
        expect(first.beats.map((b) => laneTargetSignature(b.targetLanes))).not.toEqual(
          other.beats.map((b) => laneTargetSignature(b.targetLanes)),
        );

        let sameSigRun = 0;
        let prevSig: string | null = null;
        for (const beat of first.beats) {
          assertBeatInvariants(beat);
          const sig = laneTargetSignature(beat.targetLanes);
          if (sig === prevSig) {
            sameSigRun += 1;
          } else {
            prevSig = sig;
            sameSigRun = 1;
          }
          expect(sameSigRun).toBeLessThanOrEqual(2);
        }
      }
    });

    it('adds +350ms extra tap budget on Double-Pearl beats and guards 3+ consecutive repeats in adaptive beats', () => {
      const b0a = generateAdaptiveDualKeyBeat('adapt-seed', 0, DUAL_KEY_ADAPTIVE_START_LEVEL, []);
      const b0b = generateAdaptiveDualKeyBeat('adapt-seed', 0, DUAL_KEY_ADAPTIVE_START_LEVEL, []);
      expect(b0a).toEqual(b0b);
      expect(b0a.isDouble).toBe(false);
      expect(b0a.timeLimitMs).toBe(1750);
      assertBeatInvariants(b0a);

      // Verify +350ms bonus on double-pearl beats at level 6 (base 1200ms -> 1550ms).
      let foundDouble = false;
      for (let s = 0; s < 25; s += 1) {
        const beat = generateAdaptiveDualKeyBeat(`bonus-${s}`, 3, 6, [b0a]);
        if (beat.isDouble) {
          expect(beat.timeLimitMs).toBe(1200 + DOUBLE_PEARL_BONUS_MS);
          foundDouble = true;
          break;
        }
      }
      expect(foundDouble).toBe(true);

      // Force two prior beats with pattern [1] and verify next single-pearl beat differs.
      const prior: DualKeyBeat[] = [
        { index: 0, targetLanes: [1], isDouble: false, timeLimitMs: 2200, wavePhase: 0 },
        { index: 1, targetLanes: [1], isDouble: false, timeLimitMs: 2200, wavePhase: 1 },
      ];
      for (let s = 0; s < 25; s += 1) {
        const next = generateAdaptiveDualKeyBeat(`streak-guard-${s}`, 2, 0, prior);
        expect(next.isDouble).toBe(false);
        expect(laneTargetSignature(next.targetLanes)).not.toBe('1');
        expect(next.timeLimitMs).toBe(2200);
        assertBeatInvariants(next);
      }
    });
  });

  describe('7-level 3-up / 1-down adaptive staircase and dynamic challengeRating', () => {
    it('matches the exact 7-level staircase parameters and steps 3-up / 1-down cleanly', () => {
      expect(DUAL_KEY_ADAPTIVE_LEVELS).toEqual([
        { level: 0, beatTimeMs: 2200, doubleRate: 0.0, challengeRating: 0.16 },
        { level: 1, beatTimeMs: 1950, doubleRate: 0.15, challengeRating: 0.30 },
        { level: 2, beatTimeMs: 1750, doubleRate: 0.30, challengeRating: 0.46 },
        { level: 3, beatTimeMs: 1600, doubleRate: 0.45, challengeRating: 0.62 },
        { level: 4, beatTimeMs: 1450, doubleRate: 0.55, challengeRating: 0.76 },
        { level: 5, beatTimeMs: 1320, doubleRate: 0.65, challengeRating: 0.88 },
        { level: 6, beatTimeMs: 1200, doubleRate: 0.75, challengeRating: 1.00 },
      ]);

      const s1 = stepDualKeyAdaptiveStaircase(2, 0, true);
      expect(s1).toEqual({ nextLevel: 2, nextCorrectRun: 1 });

      const s2 = stepDualKeyAdaptiveStaircase(s1.nextLevel, s1.nextCorrectRun, true);
      expect(s2).toEqual({ nextLevel: 2, nextCorrectRun: 2 });

      const s3 = stepDualKeyAdaptiveStaircase(s2.nextLevel, s2.nextCorrectRun, true);
      expect(s3).toEqual({ nextLevel: 3, nextCorrectRun: 0 });

      const miss = stepDualKeyAdaptiveStaircase(3, 2, false);
      expect(miss).toEqual({ nextLevel: 2, nextCorrectRun: 0 });

      expect(
        stepDualKeyAdaptiveStaircase(DUAL_KEY_ADAPTIVE_LEVELS.length - 1, 2, true),
      ).toEqual({ nextLevel: DUAL_KEY_ADAPTIVE_LEVELS.length - 1, nextCorrectRun: 0 });
      expect(stepDualKeyAdaptiveStaircase(0, 0, false)).toEqual({
        nextLevel: 0,
        nextCorrectRun: 0,
      });
    });

    it('steps difficulty UP on high accuracy and DOWN on low accuracy with dynamic challengeRating in [0, 1]', () => {
      const high = runAdaptiveReducerSession('adaptive-reef-9', true);
      const low = runAdaptiveReducerSession('adaptive-reef-9', false);

      expect(high.phase).toBe('results');
      expect(low.phase).toBe('results');
      expect(high.stats.beatsPlayed).toBe(24);
      expect(low.stats.beatsPlayed).toBe(24);

      expect(high.adaptiveLevel).toBe(6);
      expect(low.adaptiveLevel).toBe(0);

      expect(high.config.beatTimeMs).toBeLessThan(low.config.beatTimeMs);
      expect(high.config.doubleRate).toBeGreaterThan(low.config.doubleRate);

      expect(high.config.challengeRating).toBeGreaterThan(0.8);
      expect(high.config.challengeRating).toBeLessThanOrEqual(1);
      expect(low.config.challengeRating).toBeGreaterThanOrEqual(
        getDualKeyAdaptiveLevel(0).challengeRating,
      );
      expect(low.config.challengeRating).toBeLessThan(0.3);
      expect(high.config.challengeRating).toBeGreaterThan(low.config.challengeRating);

      expect(computeDualKeyAdaptiveChallengeRating(6, [2, 3, 4, 5, 6])).toBeGreaterThan(0.85);
      expect(computeDualKeyAdaptiveChallengeRating(0, [2, 1, 0, 0, 0])).toBeLessThan(0.3);
    });
  });

  describe('double-pearl locking, pause safety, timeout, and normalizedResult bounds', () => {
    it('supports any-order double-pearl locks, ignores redundant taps on locked lanes, preserves locks across pause/resume, and awards double bonus', () => {
      const singleBeat: DualKeyBeat = {
        index: 0,
        targetLanes: [1],
        isDouble: false,
        timeLimitMs: 1750,
        wavePhase: 0,
      };
      const doubleBeat: DualKeyBeat = {
        index: 1,
        targetLanes: [0, 3],
        isDouble: true,
        timeLimitMs: 1750 + DOUBLE_PEARL_BONUS_MS,
        wavePhase: 1,
      };

      const singlePts = computePointsForClearedBeat(singleBeat, 400, 1);
      const doublePts = computePointsForClearedBeat(doubleBeat, 400, 1);
      expect(doublePts).toBeGreaterThan(singlePts + 40);

      let state = createInitialDualKeyState();
      state = dualKeyReducer(state, { type: 'select-difficulty', level: 'hard' });
      state = dualKeyReducer(state, {
        type: 'start-session',
        sessionId: 'double-lock-s',
        startedAtMs: 1_000,
        nowMs: 1_000,
        seed: 'double-lock-seed',
      });

      // Advance until we reach a double-pearl beat.
      let now = 1_000;
      while (!state.beats[state.beatIndex].isDouble) {
        const beat = state.beats[state.beatIndex];
        now += 300;
        state = dualKeyReducer(state, {
          type: 'tap-lane',
          lane: beat.targetLanes[0],
          nowMs: now,
        });
        now += 260;
        state = dualKeyReducer(state, { type: 'advance-beat', nowMs: now });
      }

      const activeDouble = state.beats[state.beatIndex];
      expect(activeDouble.isDouble).toBe(true);
      const [firstTarget, secondTarget] = activeDouble.targetLanes;

      // Tap the second lane first (reverse order) -> locks emerald, stays in 'playing'.
      now += 320;
      state = dualKeyReducer(state, { type: 'tap-lane', lane: secondTarget, nowMs: now });
      expect(state.phase).toBe('playing');
      expect(state.lockedLanes).toEqual([secondTarget]);

      // Redundant tap on already-locked lane is ignored without penalty.
      const beforeDuplicate = state;
      now += 50;
      state = dualKeyReducer(state, { type: 'tap-lane', lane: secondTarget, nowMs: now });
      expect(state).toBe(beforeDuplicate);

      // Pause mid-double-pearl beat and resume 8 seconds later.
      now += 130;
      state = dualKeyReducer(state, { type: 'pause', nowMs: now });
      expect(state.paused).toBe(true);
      expect(state.lockedLanes).toEqual([secondTarget]);
      const frozenRemaining = state.beatRemainingMs;

      now += 8_000;
      state = dualKeyReducer(state, { type: 'resume', nowMs: now });
      expect(state.paused).toBe(false);
      expect(state.lockedLanes).toEqual([secondTarget]);
      expect(state.beatDeadlineMs - now).toBe(frozenRemaining);

      // Tap the remaining target lane -> immediately clears beat.
      now += 180;
      state = dualKeyReducer(state, { type: 'tap-lane', lane: firstTarget, nowMs: now });
      expect(state.phase).toBe('feedback');
      expect(state.lastFeedback?.kind).toBe('correct');
      expect(state.lastFeedback?.isDouble).toBe(true);
      expect(state.lastFeedback?.reactionMs).toBe(680);

      // Advance to next beat and trigger timeout.
      now += 300;
      state = dualKeyReducer(state, { type: 'advance-beat', nowMs: now });
      state = dualKeyReducer(state, { type: 'beat-timeout', nowMs: now + 3_000 });
      expect(state.phase).toBe('feedback');
      expect(state.lastFeedback?.kind).toBe('timeout');
      expect(state.stats.timeoutCount).toBe(1);
      expect(state.stats.streak).toBe(0);
    });

    it('tracks singleAccuracy, doubleAccuracy, meanReactionMs, doubleCostMs, and keeps normalizedResult in [0, 1]', () => {
      const cfg = difficultyConfigFor('normal');
      const mixed = computeSessionSummary(
        {
          ...createEmptyStats(),
          beatsPlayed: 8,
          correctCount: 7,
          wrongCount: 1,
          singleCorrect: 4,
          singleTotal: 4,
          doubleCorrect: 3,
          doubleTotal: 4,
          bestStreak: 5,
          reactionTimesMs: [340, 380, 400, 440, 520, 560, 600, 640],
          singleReactionTimesMs: [340, 380, 400, 440], // mean 390
          doubleReactionTimesMs: [520, 560, 600, 640], // mean 580
        },
        cfg,
      );
      expect(mixed.singleAccuracy).toBe(1);
      expect(mixed.doubleAccuracy).toBe(0.75);
      expect(mixed.meanReactionMs).toBe(485);
      expect(mixed.doubleCostMs).toBe(190);

      const cases = [
        computeSessionSummary(createEmptyStats(), cfg),
        computeSessionSummary(
          {
            ...createEmptyStats(),
            beatsPlayed: cfg.beats,
            correctCount: cfg.beats,
            singleCorrect: cfg.beats,
            singleTotal: cfg.beats,
            bestStreak: cfg.beats,
            reactionTimesMs: [210, 260, 290],
          },
          cfg,
        ),
        computeSessionSummary(
          {
            ...createEmptyStats(),
            beatsPlayed: cfg.beats,
            correctCount: 0,
            timeoutCount: cfg.beats,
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
