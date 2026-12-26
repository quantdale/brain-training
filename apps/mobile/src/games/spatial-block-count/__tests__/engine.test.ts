import { describe, expect, it } from '@jest/globals';
import type { DifficultyLevel } from '@/sdk';

import {
  BLOCK_COUNT_ADAPTIVE_LEVELS,
  BLOCK_COUNT_ADAPTIVE_START_LEVEL,
  GAME_ID,
  GAME_VERSION,
  GENERATOR_VERSION,
  SCORING_VERSION,
  blockCountReducer,
  computeBlockCountAdaptiveChallengeRating,
  computePointsForCorrectRound,
  computeSessionSummary,
  countHiddenCubes,
  countSupportingCubes,
  createBlockCountStaircase,
  createInitialBlockCountState,
  difficultyConfigFor,
  generateAdaptiveBlockCountRound,
  generateBlockCountSession,
  getBlockCountAdaptiveLevel,
  isColumnTopVisible,
  isTowerUnambiguous,
  projectTowerGeometry,
  stepBlockCountAdaptiveStaircase,
  sumHeightMap,
} from '../engine';
import { versionToNumber } from '../versions';

describe('spatial-block-count engine', () => {
  it('exports valid provenance and packed versions', () => {
    expect(GAME_ID).toBe('spatial-block-count');
    expect(GAME_VERSION).toBe('1.0.0');
    expect(GENERATOR_VERSION).toBe('1.0.0');
    expect(SCORING_VERSION).toBe('1.0.0');
    expect(versionToNumber('1.0.0')).toBeGreaterThan(0);
    expect(versionToNumber(null)).toBe(0);
  });

  it('validates column top visibility and unambiguous tower invariants', () => {
    // Tutorial stacks: both weakly terraced and 100% unambiguous.
    const step0 = [
      [2, 1],
      [1, 0],
    ];
    const step1 = [
      [3, 1],
      [2, 1],
    ];
    expect(sumHeightMap(step0)).toBe(4);
    expect(countHiddenCubes(step0)).toBe(1);
    expect(countSupportingCubes(step0)).toBe(1);
    expect(isTowerUnambiguous(step0)).toBe(true);
    expect(isColumnTopVisible(step0, 0, 0)).toBe(true);
    expect(isColumnTopVisible(step0, 1, 1)).toBe(false);

    expect(sumHeightMap(step1)).toBe(7);
    expect(countHiddenCubes(step1)).toBe(1);
    expect(countSupportingCubes(step1)).toBe(3);
    expect(isTowerUnambiguous(step1)).toBe(true);

    // Non-terraced hidden-cavity tower MUST be rejected.
    const occludedBackColumn = [
      [1, 1],
      [1, 3],
    ];
    expect(isColumnTopVisible(occludedBackColumn, 0, 0)).toBe(false);
    expect(isTowerUnambiguous(occludedBackColumn)).toBe(false);

    // Side-wall occlusion behind taller front neighbor MUST be rejected.
    const hiddenBehindFrontLeft = [
      [1, 0],
      [3, 0],
    ];
    expect(isColumnTopVisible(hiddenBehindFrontLeft, 0, 0)).toBe(false);
    expect(isTowerUnambiguous(hiddenBehindFrontLeft)).toBe(false);

    // Empty or all-zero heightmaps are rejected.
    expect(isTowerUnambiguous([])).toBe(false);
    expect(
      isTowerUnambiguous([
        [0, 0],
        [0, 0],
      ]),
    ).toBe(false);
  });

  it('generates deterministic, unambiguous sessions across all difficulties', () => {
    const levels: DifficultyLevel[] = ['easy', 'normal', 'hard', 'expert', 'adaptive'];
    const expectedRounds: Record<DifficultyLevel, number> = {
      easy: 8,
      normal: 10,
      hard: 12,
      expert: 12,
      adaptive: 10,
    };

    for (const level of levels) {
      const cfg = difficultyConfigFor(level);
      expect(cfg.rounds).toBe(expectedRounds[level]);
      expect(cfg.challengeRating).toBeGreaterThan(0);
      expect(cfg.challengeRating).toBeLessThanOrEqual(1);

      const s1 = generateBlockCountSession('seed-citadel-42', level);
      const s2 = generateBlockCountSession('seed-citadel-42', level);
      expect(s1.rounds).toEqual(s2.rounds);
      expect(s1.rounds).toHaveLength(cfg.rounds);

      for (const round of s1.rounds) {
        expect(isTowerUnambiguous(round.heights)).toBe(true);
        expect(round.totalCubes).toBe(sumHeightMap(round.heights));
        expect(round.totalCubes).toBeGreaterThanOrEqual(cfg.minCubes);
        expect(round.totalCubes).toBeLessThanOrEqual(cfg.maxCubes);
        expect(round.hiddenCubes).toBe(countHiddenCubes(round.heights));
        expect(round.supportingCubes).toBe(countSupportingCubes(round.heights));
        expect(round.choices).toHaveLength(4);
        expect(new Set(round.choices).size).toBe(4);
        expect(round.choices).toContain(round.totalCubes);
        expect(round.choices.every((c) => Number.isInteger(c) && c >= 1)).toBe(true);
        // Sorted ascending.
        for (let i = 1; i < round.choices.length; i += 1) {
          expect(round.choices[i]).toBeGreaterThan(round.choices[i - 1]);
        }
        // Verify every non-zero column's top face is strictly unoccluded.
        for (let r = 0; r < round.heights.length; r += 1) {
          for (let c = 0; c < round.heights[r].length; c += 1) {
            if (round.heights[r][c] > 0) {
              expect(isColumnTopVisible(round.heights, r, c)).toBe(true);
            }
          }
        }
      }
    }
  });

  it('generates unambiguous adaptive rounds at every staircase tier (0..6)', () => {
    expect(BLOCK_COUNT_ADAPTIVE_LEVELS).toHaveLength(7);
    expect(BLOCK_COUNT_ADAPTIVE_START_LEVEL).toBe(2);

    for (let lvl = 0; lvl < BLOCK_COUNT_ADAPTIVE_LEVELS.length; lvl += 1) {
      const tier = getBlockCountAdaptiveLevel(lvl);
      let prevRounds = [];
      for (let r = 0; r < 6; r += 1) {
        const round = generateAdaptiveBlockCountRound(`tier-seed-${lvl}`, r, lvl, prevRounds);
        expect(round.rows).toBe(tier.rows);
        expect(round.cols).toBe(tier.cols);
        expect(round.maxHeight).toBe(tier.maxHeight);
        expect(round.timeLimitMs).toBe(tier.roundTimeMs);
        expect(round.totalCubes).toBeGreaterThanOrEqual(tier.minCubes);
        expect(round.totalCubes).toBeLessThanOrEqual(tier.maxCubes);
        expect(isTowerUnambiguous(round.heights)).toBe(true);
        expect(round.choices).toHaveLength(4);
        expect(new Set(round.choices).size).toBe(4);
        expect(round.choices).toContain(round.totalCubes);
        prevRounds.push(round);
      }
    }
  });

  it('steps the 2-up/1-down adaptive staircase and computes monotonic challenge ratings', () => {
    let sc = createBlockCountStaircase(BLOCK_COUNT_ADAPTIVE_START_LEVEL);
    expect(sc.level).toBe(2);

    // 1st correct: holds at 2.
    sc = stepBlockCountAdaptiveStaircase(sc, true);
    expect(sc.level).toBe(2);
    expect(sc.consecutivePasses).toBe(1);

    // 2nd consecutive correct: steps up to 3.
    sc = stepBlockCountAdaptiveStaircase(sc, true);
    expect(sc.level).toBe(3);
    expect(sc.consecutivePasses).toBe(0);

    // Single miss: immediately steps down to 2.
    sc = stepBlockCountAdaptiveStaircase(sc, false);
    expect(sc.level).toBe(2);

    // Repeated misses clamp cleanly at 0.
    sc = stepBlockCountAdaptiveStaircase(sc, false);
    sc = stepBlockCountAdaptiveStaircase(sc, false);
    sc = stepBlockCountAdaptiveStaircase(sc, false);
    expect(sc.level).toBe(0);

    const lowRating = computeBlockCountAdaptiveChallengeRating(0, [2, 1, 0, 0, 0]);
    const highRating = computeBlockCountAdaptiveChallengeRating(6, [2, 2, 3, 3, 4, 4, 5, 5, 6, 6]);
    expect(lowRating).toBeGreaterThanOrEqual(0.16);
    expect(lowRating).toBeLessThan(0.3);
    expect(highRating).toBeGreaterThan(0.85);
    expect(highRating).toBeLessThanOrEqual(1);
  });

  it('projects cubes in strict painter back-to-front order (row, col, z)', () => {
    const heights = [
      [3, 2],
      [2, 1],
    ];
    const geo = projectTowerGeometry(heights);
    expect(geo.plinthTiles).toHaveLength(4);
    expect(geo.cubes).toHaveLength(sumHeightMap(heights));

    for (let i = 1; i < geo.cubes.length; i += 1) {
      const prev = geo.cubes[i - 1];
      const curr = geo.cubes[i];
      const ordered =
        curr.row > prev.row ||
        (curr.row === prev.row && curr.col > prev.col) ||
        (curr.row === prev.row && curr.col === prev.col && curr.z > prev.z);
      expect(ordered).toBe(true);
    }
  });

  it('runs reducer transitions cleanly across answer, timeout, pause/resume, and adaptive completion', () => {
    let state = createInitialBlockCountState();
    state = blockCountReducer(state, { type: 'select-difficulty', level: 'adaptive' });
    state = blockCountReducer(state, {
      type: 'start-session',
      sessionId: 'sess-1',
      startedAtMs: 1000,
      nowMs: 1000,
      seed: 'reducer-seed',
    });

    expect(state.phase).toBe('playing');
    expect(state.rounds).toHaveLength(1);
    const r0 = state.rounds[0];

    // Pause freezes remaining time; resume shifts deadline forward.
    state = blockCountReducer(state, { type: 'tick', nowMs: 3000 });
    expect(state.roundRemainingMs).toBe(r0.timeLimitMs - 2000);
    state = blockCountReducer(state, { type: 'pause', nowMs: 3000 });
    expect(state.paused).toBe(true);
    state = blockCountReducer(state, { type: 'resume', nowMs: 9000 });
    expect(state.paused).toBe(false);
    expect(state.roundDeadlineMs).toBe(9000 + (r0.timeLimitMs - 2000));

    // Answer correctly and verify score + summary.
    const pts = computePointsForCorrectRound(r0, 2500, 1);
    expect(pts).toBeGreaterThan(100);
    state = blockCountReducer(state, { type: 'answer', count: r0.totalCubes, nowMs: 9500 });
    expect(state.phase).toBe('feedback');
    expect(state.lastFeedback?.kind).toBe('correct');
    expect(state.stats.correctCount).toBe(1);
    expect(state.stats.totalCubesCounted).toBe(r0.totalCubes);

    // Advance generates next adaptive round dynamically.
    state = blockCountReducer(state, { type: 'advance-round', nowMs: 10000 });
    expect(state.phase).toBe('playing');
    expect(state.roundIndex).toBe(1);
    expect(state.rounds).toHaveLength(2);

    // Timeout steps adaptive staircase down.
    state = blockCountReducer(state, { type: 'round-timeout', nowMs: 25000 });
    expect(state.phase).toBe('feedback');
    expect(state.lastFeedback?.kind).toBe('timeout');
    expect(state.stats.timeoutCount).toBe(1);
    expect(state.staircase.level).toBe(1);

    const summary = computeSessionSummary(state.stats, state.config);
    expect(summary.accuracy).toBeCloseTo(0.5);
    expect(summary.normalizedResult).toBeGreaterThan(0);
    expect(summary.normalizedResult).toBeLessThanOrEqual(1);
  });
});
