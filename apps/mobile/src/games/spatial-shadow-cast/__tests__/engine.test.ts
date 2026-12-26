import { describe, expect, it } from '@jest/globals';
import type { DifficultyLevel } from '@/sdk';

import {
  GAME_ID,
  GAME_VERSION,
  GENERATOR_VERSION,
  GRID_SIZE,
  SCORING_VERSION,
  SHADOW_CAST_ADAPTIVE_LEVELS,
  SHADOW_CAST_ADAPTIVE_START_LEVEL,
  computePointsForCorrectRound,
  computeSessionSummary,
  computeShadowCastAdaptiveChallengeRating,
  createInitialShadowCastState,
  createShadowCastStaircase,
  difficultyConfigFor,
  generateAdaptiveShadowCastRound,
  generateShadowCastSession,
  getShadowCastAdaptiveLevel,
  isColumnTopVisible,
  isSculptureUnambiguous,
  maxHeightOf,
  projectShadow,
  projectTowerGeometry,
  shadowCastReducer,
  shadowSignature,
  stepShadowCastAdaptiveStaircase,
  sumHeightMap,
  type HeightMap,
  type ShadowCastRound,
  type ShadowGrid,
} from '../engine';
import { gameDefinition } from '../index';
import { versionToNumber } from '../versions';

function isBottomAlignedElevationShadow(grid: ShadowGrid): boolean {
  for (let c = 0; c < GRID_SIZE; c += 1) {
    let seenEmpty = false;
    for (let r = GRID_SIZE - 1; r >= 0; r -= 1) {
      if (grid[r][c]) {
        if (seenEmpty) return false;
      } else {
        seenEmpty = true;
      }
    }
  }
  return true;
}

describe('spatial-shadow-cast engine', () => {
  it('exports valid provenance, game definition, and packed versions', () => {
    expect(GAME_ID).toBe('spatial-shadow-cast');
    expect(GAME_VERSION).toBe('1.0.0');
    expect(GENERATOR_VERSION).toBe('1.0.0');
    expect(SCORING_VERSION).toBe('1.0.0');
    expect(gameDefinition.id).toBe('spatial-shadow-cast');
    expect(gameDefinition.name).toBe('Shadow Cast');
    expect(gameDefinition.primaryCategory).toBe('Spatial');
    expect(gameDefinition.secondaryDomains).toEqual(['Logic & Problem Solving']);
    expect(gameDefinition.hasTutorial).toBe(true);
    expect(versionToNumber('1.0.0')).toBeGreaterThan(0);
    expect(versionToNumber(null)).toBe(0);
  });

  it('computes exact 3D-to-2D orthographic projections for top, front, and right views', () => {
    const asymmetric: HeightMap = [
      [3, 1, 0],
      [2, 2, 0],
      [0, 1, 1],
    ];

    // TOP: cell (r, c) filled iff heights[r][c] > 0.
    const top = projectShadow(asymmetric, 'top');
    expect(shadowSignature(top)).toBe('110/110/011');

    // FRONT: col maxes = [3, 2, 1] -> cell (2 - z, c) filled iff max_r > z.
    const front = projectShadow(asymmetric, 'front');
    expect(shadowSignature(front)).toBe('100/110/111');

    // RIGHT (SIDE): row maxes = [3, 2, 1] -> cell (2 - z, r) filled iff max_c > z.
    const right = projectShadow(asymmetric, 'right');
    expect(shadowSignature(right)).toBe('100/110/111');

    // Second sculpture where FRONT and RIGHT differ sharply.
    const ridge: HeightMap = [
      [0, 3, 2],
      [0, 1, 1],
      [0, 0, 0],
    ];
    expect(shadowSignature(projectShadow(ridge, 'top'))).toBe('011/011/000');
    // FRONT col maxes: [0, 3, 2]
    expect(shadowSignature(projectShadow(ridge, 'front'))).toBe('010/011/011');
    // RIGHT row maxes: [3, 1, 0]
    expect(shadowSignature(projectShadow(ridge, 'right'))).toBe('100/100/110');
  });

  it('validates unambiguous gravity and visibility invariants', () => {
    // Tutorial L-stack & stepped 3-2-1 stack: unambiguous.
    expect(
      isSculptureUnambiguous([
        [2, 1, 0],
        [1, 0, 0],
        [1, 0, 0],
      ]),
    ).toBe(true);
    expect(
      isSculptureUnambiguous([
        [3, 2, 1],
        [2, 1, 0],
        [0, 0, 0],
      ]),
    ).toBe(true);
    // Open back-center ridge with clear empty column 0: unambiguous.
    expect(
      isSculptureUnambiguous([
        [0, 3, 2],
        [0, 1, 1],
        [0, 1, 0],
      ]),
    ).toBe(true);

    // Hidden diagonal cavity behind a taller front cube MUST be rejected.
    const occludedDiagonal: HeightMap = [
      [1, 1, 0],
      [1, 3, 0],
      [0, 0, 0],
    ];
    expect(isColumnTopVisible(occludedDiagonal, 0, 0)).toBe(false);
    expect(isSculptureUnambiguous(occludedDiagonal)).toBe(false);

    // Empty cell pinched between two tall front walls MUST be rejected.
    const pinchedEmpty: HeightMap = [
      [0, 2, 0],
      [2, 1, 0],
      [0, 0, 0],
    ];
    expect(isSculptureUnambiguous(pinchedEmpty)).toBe(false);

    // Out-of-range height, non-3x3, or empty grids MUST be rejected.
    expect(
      isSculptureUnambiguous([
        [4, 0, 0],
        [0, 0, 0],
        [0, 0, 0],
      ]),
    ).toBe(false);
    expect(
      isSculptureUnambiguous([
        [0, 0, 0],
        [0, 0, 0],
        [0, 0, 0],
      ]),
    ).toBe(false);
    expect(isSculptureUnambiguous([[1, 1], [1, 0]])).toBe(false);
  });

  it('generates deterministic sessions with 4 strictly distinct shadow grids across all difficulties', () => {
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

      const s1 = generateShadowCastSession('seed-shadow-citadel-7', level);
      const s2 = generateShadowCastSession('seed-shadow-citadel-7', level);
      expect(s1.rounds).toEqual(s2.rounds);
      expect(s1.rounds).toHaveLength(cfg.rounds);

      for (const round of s1.rounds) {
        expect(isSculptureUnambiguous(round.heights)).toBe(true);
        expect(round.totalCubes).toBe(sumHeightMap(round.heights));
        expect(round.totalCubes).toBeGreaterThanOrEqual(cfg.minCubes);
        expect(round.totalCubes).toBeLessThanOrEqual(cfg.maxCubes);
        expect(round.maxHeight).toBe(maxHeightOf(round.heights));
        expect(round.maxHeight).toBeLessThanOrEqual(cfg.maxHeight);
        expect(cfg.views).toContain(round.view);

        // Verify exact projection and 4 strictly distinct signatures via shadowSignature().
        const expected = projectShadow(round.heights, round.view);
        expect(round.correctSignature).toBe(shadowSignature(expected));
        expect(round.choices).toHaveLength(4);
        const signatures = round.choices.map((grid) => shadowSignature(grid));
        expect(signatures).toEqual(round.choiceSignatures);
        expect(new Set(signatures).size).toBe(4);
        expect(round.correctChoiceIndex).toBeGreaterThanOrEqual(0);
        expect(round.correctChoiceIndex).toBeLessThan(4);
        expect(signatures[round.correctChoiceIndex]).toBe(round.correctSignature);

        // Elevation distractors must always stay bottom-aligned (gravity-supported).
        if (round.view === 'front' || round.view === 'right') {
          for (const choice of round.choices) {
            expect(isBottomAlignedElevationShadow(choice)).toBe(true);
          }
        }
      }
    }
  });

  it('satisfies all 7 adaptive staircase tiers (0..6) with strictly distinct shadows', () => {
    expect(SHADOW_CAST_ADAPTIVE_LEVELS).toHaveLength(7);
    expect(SHADOW_CAST_ADAPTIVE_START_LEVEL).toBe(2);

    expect(getShadowCastAdaptiveLevel(0).views).toEqual(['top']);
    expect(getShadowCastAdaptiveLevel(0).challengeRating).toBe(0.16);
    expect(getShadowCastAdaptiveLevel(1).views).toEqual(['top', 'front']);
    expect(getShadowCastAdaptiveLevel(1).challengeRating).toBe(0.30);
    expect(getShadowCastAdaptiveLevel(2).views).toEqual(['top', 'front', 'right']);
    expect(getShadowCastAdaptiveLevel(2).challengeRating).toBe(0.46);
    expect(getShadowCastAdaptiveLevel(3).views).toEqual(['front', 'right']);
    expect(getShadowCastAdaptiveLevel(3).roundTimeMs).toBe(12500);
    expect(getShadowCastAdaptiveLevel(3).challengeRating).toBe(0.62);
    expect(getShadowCastAdaptiveLevel(4).views).toEqual(['top', 'front', 'right']);
    expect(getShadowCastAdaptiveLevel(4).roundTimeMs).toBe(12000);
    expect(getShadowCastAdaptiveLevel(4).challengeRating).toBe(0.76);
    expect(getShadowCastAdaptiveLevel(5).views).toEqual(['front', 'right']);
    expect(getShadowCastAdaptiveLevel(5).roundTimeMs).toBe(11500);
    expect(getShadowCastAdaptiveLevel(5).challengeRating).toBe(0.88);
    expect(getShadowCastAdaptiveLevel(6).roundTimeMs).toBe(10500);
    expect(getShadowCastAdaptiveLevel(6).challengeRating).toBe(1.0);

    for (let lvl = 0; lvl < SHADOW_CAST_ADAPTIVE_LEVELS.length; lvl += 1) {
      const tier = getShadowCastAdaptiveLevel(lvl);
      const prevRounds: ShadowCastRound[] = [];
      for (let r = 0; r < 6; r += 1) {
        const round = generateAdaptiveShadowCastRound(`tier-seed-${lvl}`, r, lvl, prevRounds);
        expect(tier.views).toContain(round.view);
        expect(round.timeLimitMs).toBe(tier.roundTimeMs);
        expect(round.totalCubes).toBeGreaterThanOrEqual(tier.minCubes);
        expect(round.totalCubes).toBeLessThanOrEqual(tier.maxCubes);
        expect(isSculptureUnambiguous(round.heights)).toBe(true);
        if (tier.requireFullHeight) {
          expect(round.maxHeight).toBe(3);
        }
        const sigs = round.choices.map((grid) => shadowSignature(grid));
        expect(new Set(sigs).size).toBe(4);
        expect(sigs[round.correctChoiceIndex]).toBe(
          shadowSignature(projectShadow(round.heights, round.view)),
        );
        prevRounds.push(round);
      }
    }
  });

  it('steps the 2-up/1-down adaptive staircase and computes monotonic challenge ratings', () => {
    let sc = createShadowCastStaircase(SHADOW_CAST_ADAPTIVE_START_LEVEL);
    expect(sc.level).toBe(2);

    // 1st correct: holds at 2.
    sc = stepShadowCastAdaptiveStaircase(sc, true);
    expect(sc.level).toBe(2);
    expect(sc.consecutivePasses).toBe(1);

    // 2nd consecutive correct: steps up to 3.
    sc = stepShadowCastAdaptiveStaircase(sc, true);
    expect(sc.level).toBe(3);
    expect(sc.consecutivePasses).toBe(0);

    // Miss: immediately steps down to 2.
    sc = stepShadowCastAdaptiveStaircase(sc, false);
    expect(sc.level).toBe(2);

    // Repeated misses clamp cleanly at 0.
    sc = stepShadowCastAdaptiveStaircase(sc, false);
    sc = stepShadowCastAdaptiveStaircase(sc, false);
    sc = stepShadowCastAdaptiveStaircase(sc, false);
    expect(sc.level).toBe(0);

    const lowRating = computeShadowCastAdaptiveChallengeRating(0, [2, 1, 0, 0, 0]);
    const highRating = computeShadowCastAdaptiveChallengeRating(
      6,
      [2, 2, 3, 3, 4, 4, 5, 5, 6, 6],
    );
    expect(lowRating).toBeGreaterThanOrEqual(0.16);
    expect(lowRating).toBeLessThan(0.3);
    expect(highRating).toBeGreaterThan(0.85);
    expect(highRating).toBeLessThanOrEqual(1);
  });

  it('projects cubes in strict painter back-to-front order with valid axis guides', () => {
    const heights: HeightMap = [
      [3, 2, 1],
      [2, 1, 0],
      [1, 0, 0],
    ];
    const geo = projectTowerGeometry(heights);
    expect(geo.plinthTiles).toHaveLength(9);
    expect(geo.cubes).toHaveLength(sumHeightMap(heights));
    expect(geo.axisGuides.topArrowEnd.y).toBeGreaterThan(geo.axisGuides.topArrowStart.y);
    expect(geo.axisGuides.frontArrowEnd.x).toBeGreaterThan(geo.axisGuides.frontArrowStart.x);
    expect(geo.axisGuides.rightArrowEnd.x).toBeLessThan(geo.axisGuides.rightArrowStart.x);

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

  it('runs reducer transitions cleanly across answer, timeout, pause/resume, and adaptive steps', () => {
    let state = createInitialShadowCastState();
    state = shadowCastReducer(state, { type: 'select-difficulty', level: 'adaptive' });
    state = shadowCastReducer(state, {
      type: 'start-session',
      sessionId: 'sess-shadow-1',
      startedAtMs: 1000,
      nowMs: 1000,
      seed: 'reducer-shadow-seed',
    });

    expect(state.phase).toBe('playing');
    expect(state.rounds).toHaveLength(1);
    const r0 = state.rounds[0];

    // Pause freezes remaining time; resume shifts deadline forward.
    state = shadowCastReducer(state, { type: 'tick', nowMs: 3000 });
    expect(state.roundRemainingMs).toBe(r0.timeLimitMs - 2000);
    state = shadowCastReducer(state, { type: 'pause', nowMs: 3000 });
    expect(state.paused).toBe(true);
    state = shadowCastReducer(state, { type: 'resume', nowMs: 9000 });
    expect(state.paused).toBe(false);
    expect(state.roundDeadlineMs).toBe(9000 + (r0.timeLimitMs - 2000));

    // Answer correctly and verify score + stats.
    const pts = computePointsForCorrectRound(r0, 2400, 1);
    expect(pts).toBeGreaterThan(100);
    state = shadowCastReducer(state, {
      type: 'answer',
      choiceIndex: r0.correctChoiceIndex,
      nowMs: 9500,
    });
    expect(state.phase).toBe('feedback');
    expect(state.lastFeedback?.kind).toBe('correct');
    expect(state.stats.correctCount).toBe(1);

    // Advance dynamically generates next adaptive round.
    state = shadowCastReducer(state, { type: 'advance-round', nowMs: 10000 });
    expect(state.phase).toBe('playing');
    expect(state.roundIndex).toBe(1);
    expect(state.rounds).toHaveLength(2);

    // Timeout steps adaptive staircase down.
    state = shadowCastReducer(state, { type: 'round-timeout', nowMs: 25000 });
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
