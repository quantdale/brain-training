import { describe, expect, it } from '@jest/globals';
import type { DifficultyLevel } from '@/sdk';

import {
  ALL_MIRROR_AXES,
  CHOICE_LETTERS,
  GAME_ID,
  GAME_VERSION,
  GENERATOR_VERSION,
  GRID_SIZE,
  PATH_MIRROR_ADAPTIVE_LEVELS,
  PATH_MIRROR_ADAPTIVE_START_LEVEL,
  SCORING_VERSION,
  axisBadgeLabel,
  buildPathMirrorRound,
  computePathMirrorAdaptiveChallengeRating,
  createInitialSymmetryTraceState,
  createPathMirrorStaircase,
  difficultyConfigFor,
  generateAdaptivePathMirrorRound,
  generatePathMirrorSession,
  isStrictlyAsymmetricForAxis,
  isValidSimpleTrail,
  pathSignature,
  reflectPath,
  reflectPoint,
  reversePath,
  rotatePath180,
  rotatePath270,
  rotatePath90,
  stepPathMirrorAdaptiveStaircase,
  symmetryTraceReducer,
  type ChoiceLetter,
  type GridPoint,
  type PathMirrorRound,
} from '../engine';
import { versionToNumber } from '../versions';

function wrongChoiceFor(expected: ChoiceLetter): ChoiceLetter {
  return CHOICE_LETTERS.find((c) => c !== expected) ?? 'A';
}

describe('spatial-path-mirror engine: exact 2D axial reflection math', () => {
  it('implements exact coordinate reflections for all 4 mirror axes on a 4x4 grid', () => {
    const pt: GridPoint = { row: 0, col: 1 };

    // vertical: (r, c) -> (r, size - 1 - c)
    expect(reflectPoint(pt, 'vertical', 4)).toEqual({ row: 0, col: 2 });
    // horizontal: (r, c) -> (size - 1 - r, c)
    expect(reflectPoint(pt, 'horizontal', 4)).toEqual({ row: 3, col: 1 });
    // diag-main: (r, c) -> (c, r)
    expect(reflectPoint(pt, 'diag-main', 4)).toEqual({ row: 1, col: 0 });
    // diag-anti: (r, c) -> (size - 1 - c, size - 1 - r)
    expect(reflectPoint(pt, 'diag-anti', 4)).toEqual({ row: 2, col: 3 });

    // Every reflection is a self-inverse involution across every lattice cell.
    for (const axis of ALL_MIRROR_AXES) {
      for (let row = 0; row < GRID_SIZE; row += 1) {
        for (let col = 0; col < GRID_SIZE; col += 1) {
          const orig: GridPoint = { row, col };
          const reflected = reflectPoint(orig, axis, GRID_SIZE);
          expect(reflected.row).toBeGreaterThanOrEqual(0);
          expect(reflected.row).toBeLessThan(GRID_SIZE);
          expect(reflected.col).toBeGreaterThanOrEqual(0);
          expect(reflected.col).toBeLessThan(GRID_SIZE);
          expect(reflectPoint(reflected, axis, GRID_SIZE)).toEqual(orig);
        }
      }
    }
  });

  it('reflects directed polylines cleanly and distinguishes reversed direction via pathSignature', () => {
    const lTrail: readonly GridPoint[] = [
      { row: 0, col: 0 },
      { row: 1, col: 0 },
      { row: 2, col: 0 },
      { row: 2, col: 1 },
    ];

    const vMirrored = reflectPath(lTrail, 'vertical', 4);
    expect(vMirrored).toEqual([
      { row: 0, col: 3 },
      { row: 1, col: 3 },
      { row: 2, col: 3 },
      { row: 2, col: 2 },
    ]);
    expect(reflectPath(vMirrored, 'vertical', 4)).toEqual(lTrail);

    expect(pathSignature(vMirrored)).toBe('0,3>1,3>2,3>2,2');
    expect(pathSignature(reversePath(vMirrored))).toBe('2,2>2,3>1,3>0,3');
    expect(pathSignature(vMirrored)).not.toBe(pathSignature(reversePath(vMirrored)));

    const dMain = reflectPath(lTrail, 'diag-main', 4);
    expect(dMain).toEqual([
      { row: 0, col: 0 },
      { row: 0, col: 1 },
      { row: 0, col: 2 },
      { row: 1, col: 2 },
    ]);

    const dAnti = reflectPath(lTrail, 'diag-anti', 4);
    expect(dAnti).toEqual([
      { row: 3, col: 3 },
      { row: 3, col: 2 },
      { row: 3, col: 1 },
      { row: 2, col: 1 },
    ]);

    expect(axisBadgeLabel('vertical')).toBe('VERTICAL MIRROR ↔');
    expect(axisBadgeLabel('horizontal')).toBe('HORIZONTAL MIRROR ↕');
    expect(axisBadgeLabel('diag-main')).toBe('DIAGONAL MIRROR ↘');
    expect(axisBadgeLabel('diag-anti')).toBe('DIAGONAL MIRROR ↙');
  });

  it('rejects self-intersecting, straight, or axis-symmetric source paths', () => {
    // Symmetric U-shape across vertical axis: (0,1)->(1,1)->(1,2)->(0,2)
    const verticalSymmetric: readonly GridPoint[] = [
      { row: 0, col: 1 },
      { row: 1, col: 1 },
      { row: 1, col: 2 },
      { row: 0, col: 2 },
    ];
    expect(isStrictlyAsymmetricForAxis(verticalSymmetric, 'vertical', 4)).toBe(false);

    // Straight line (no turn)
    const straightLine: readonly GridPoint[] = [
      { row: 0, col: 0 },
      { row: 0, col: 1 },
      { row: 0, col: 2 },
      { row: 0, col: 3 },
    ];
    expect(isValidSimpleTrail(straightLine, 4)).toBe(false);

    // Self-intersecting trail
    const selfLoop: readonly GridPoint[] = [
      { row: 0, col: 0 },
      { row: 0, col: 1 },
      { row: 1, col: 1 },
      { row: 0, col: 1 },
    ];
    expect(isValidSimpleTrail(selfLoop, 4)).toBe(false);

    expect(() =>
      buildPathMirrorRound({
        index: 0,
        sourcePath: verticalSymmetric,
        axis: 'vertical',
        timeLimitMs: 12000,
      }),
    ).toThrow(/strictly asymmetric/);
  });
});

describe('spatial-path-mirror engine: difficulty configs, determinism, uniqueness & staircase', () => {
  it('exposes canonical provenance metadata and all 5 difficulty configurations', () => {
    expect(GAME_ID).toBe('spatial-path-mirror');
    expect(GAME_VERSION).toBe('1.0.0');
    expect(GENERATOR_VERSION).toBe('1.0.0');
    expect(SCORING_VERSION).toBe('1.0.0');
    expect(versionToNumber('1.0.0')).toBeGreaterThan(0);

    const expectedRounds: Record<DifficultyLevel, number> = {
      easy: 8,
      normal: 10,
      hard: 12,
      expert: 12,
      adaptive: 10,
    };

    for (const [level, rounds] of Object.entries(expectedRounds) as [DifficultyLevel, number][]) {
      const cfg = difficultyConfigFor(level);
      expect(cfg.level).toBe(level);
      expect(cfg.rounds).toBe(rounds);
      expect(cfg.challengeRating).toBeGreaterThan(0);
      expect(cfg.challengeRating).toBeLessThanOrEqual(1);
    }
  });

  it('generates deterministic sessions where every round is strictly asymmetric with 4 unique signatures', () => {
    const levels: readonly DifficultyLevel[] = ['easy', 'normal', 'hard', 'expert'];

    for (const level of levels) {
      const a = generatePathMirrorSession('escher-seed-alpha', level);
      const b = generatePathMirrorSession('escher-seed-alpha', level);
      const c = generatePathMirrorSession('escher-seed-beta', level);

      expect(a.rounds).toEqual(b.rounds);
      expect(a.rounds).not.toEqual(c.rounds);
      expect(a.rounds).toHaveLength(difficultyConfigFor(level).rounds);

      for (const round of a.rounds) {
        expect(isValidSimpleTrail(round.sourcePath, GRID_SIZE)).toBe(true);
        expect(isStrictlyAsymmetricForAxis(round.sourcePath, round.axis, GRID_SIZE)).toBe(true);
        expect(round.mirroredPath).toEqual(reflectPath(round.sourcePath, round.axis, GRID_SIZE));

        // Source path differs from reflection and 90°/180°/270° rotations.
        const srcSig = pathSignature(round.sourcePath);
        const mirSig = pathSignature(round.mirroredPath);
        expect(srcSig).not.toBe(mirSig);
        expect(srcSig).not.toBe(pathSignature(rotatePath90(round.sourcePath, GRID_SIZE)));
        expect(srcSig).not.toBe(pathSignature(rotatePath180(round.sourcePath, GRID_SIZE)));
        expect(srcSig).not.toBe(pathSignature(rotatePath270(round.sourcePath, GRID_SIZE)));

        // Exactly 4 candidate options A-D with 4 strictly distinct pathSignature strings.
        expect(round.options).toHaveLength(4);
        expect(round.options.map((o) => o.choice)).toEqual([...CHOICE_LETTERS]);
        const sigSet = new Set(round.options.map((o) => o.signature));
        expect(sigSet.size).toBe(4);

        const correctOptions = round.options.filter((o) => o.isCorrect);
        expect(correctOptions).toHaveLength(1);
        expect(correctOptions[0].choice).toBe(round.expectedChoice);
        expect(correctOptions[0].signature).toBe(mirSig);
      }
    }
  });

  it('implements the 7-level 2-up/1-down adaptive staircase via @/sdk/adaptive starting at level 2', () => {
    expect(PATH_MIRROR_ADAPTIVE_LEVELS).toHaveLength(7);
    expect(PATH_MIRROR_ADAPTIVE_START_LEVEL).toBe(2);

    expect(PATH_MIRROR_ADAPTIVE_LEVELS[0].axes).toEqual(['vertical']);
    expect(PATH_MIRROR_ADAPTIVE_LEVELS[0].vertexCount).toBe(4);
    expect(PATH_MIRROR_ADAPTIVE_LEVELS[0].roundTimeMs).toBe(13000);
    expect(PATH_MIRROR_ADAPTIVE_LEVELS[0].challengeRating).toBe(0.16);

    expect(PATH_MIRROR_ADAPTIVE_LEVELS[3].axes).toContain('diag-main');
    expect(PATH_MIRROR_ADAPTIVE_LEVELS[4].axes).toEqual(ALL_MIRROR_AXES);
    expect(PATH_MIRROR_ADAPTIVE_LEVELS[5].vertexCount).toBe(6);
    expect(PATH_MIRROR_ADAPTIVE_LEVELS[6].roundTimeMs).toBe(10000);
    expect(PATH_MIRROR_ADAPTIVE_LEVELS[6].challengeRating).toBe(1);

    let sc = createPathMirrorStaircase();
    expect(sc.level).toBe(2);

    sc = stepPathMirrorAdaptiveStaircase(sc, true);
    expect(sc.level).toBe(2);
    expect(sc.consecutivePasses).toBe(1);

    sc = stepPathMirrorAdaptiveStaircase(sc, true);
    expect(sc.level).toBe(3);

    sc = stepPathMirrorAdaptiveStaircase(sc, false);
    expect(sc.level).toBe(2);

    sc = stepPathMirrorAdaptiveStaircase(sc, false);
    sc = stepPathMirrorAdaptiveStaircase(sc, false);
    sc = stepPathMirrorAdaptiveStaircase(sc, false);
    expect(sc.level).toBe(0);

    for (let i = 0; i < 12; i += 1) {
      sc = stepPathMirrorAdaptiveStaircase(sc, true);
    }
    expect(sc.level).toBe(6);

    const highRating = computePathMirrorAdaptiveChallengeRating(
      6,
      [2, 2, 3, 3, 4, 4, 5, 5, 6, 6],
    );
    const lowRating = computePathMirrorAdaptiveChallengeRating(
      0,
      [2, 1, 0, 0, 0, 0, 0, 0, 0, 0],
    );
    expect(highRating).toBeGreaterThan(0.85);
    expect(highRating).toBeLessThanOrEqual(1);
    expect(lowRating).toBeGreaterThanOrEqual(0.16);
    expect(lowRating).toBeLessThan(0.25);
  });

  it('advances adaptive rounds through the pure reducer and handles pause/resume, timeout & force-complete', () => {
    let state = createInitialSymmetryTraceState();
    state = symmetryTraceReducer(state, { type: 'select-difficulty', level: 'adaptive' });
    state = symmetryTraceReducer(state, {
      type: 'start-session',
      sessionId: 'sess-mirror-1',
      startedAtMs: 1000,
      nowMs: 1000,
      seed: 'mirror-adaptive-seed',
    });

    expect(state.phase).toBe('playing');
    expect(state.rounds).toHaveLength(1);
    expect(state.staircase.level).toBe(2);

    // Pause preserves remaining time; resume shifts deadline without losing time.
    state = symmetryTraceReducer(state, { type: 'pause', nowMs: 3500 });
    expect(state.paused).toBe(true);
    const frozenRemaining = state.roundRemainingMs;
    expect(frozenRemaining).toBe(state.rounds[0].timeLimitMs - 2500);

    state = symmetryTraceReducer(state, { type: 'resume', nowMs: 9000 });
    expect(state.paused).toBe(false);
    expect(state.roundDeadlineMs).toBe(9000 + frozenRemaining);

    // 2 consecutive correct answers step adaptive staircase from level 2 -> 3.
    const r0 = state.rounds[0];
    state = symmetryTraceReducer(state, {
      type: 'answer',
      choice: r0.expectedChoice,
      nowMs: 9600,
    });
    expect(state.phase).toBe('feedback');
    expect(state.lastFeedback?.kind).toBe('correct');
    expect(state.staircase.level).toBe(2);

    state = symmetryTraceReducer(state, { type: 'advance-round', nowMs: 10200 });
    expect(state.phase).toBe('playing');
    expect(state.roundIndex).toBe(1);
    expect(state.rounds).toHaveLength(2);

    const r1 = state.rounds[1];
    state = symmetryTraceReducer(state, {
      type: 'answer',
      choice: r1.expectedChoice,
      nowMs: 11400,
    });
    expect(state.staircase.level).toBe(3);

    state = symmetryTraceReducer(state, { type: 'advance-round', nowMs: 12000 });
    expect(state.roundIndex).toBe(2);
    expect(state.adaptiveLevelsHistory).toEqual([2, 2, 3]);
    expect(state.rounds[2]).toEqual(
      generateAdaptivePathMirrorRound('mirror-adaptive-seed', 2, 3, [r0, r1] as PathMirrorRound[]),
    );

    // Timeout steps staircase down to level 2.
    state = symmetryTraceReducer(state, { type: 'round-timeout', nowMs: 30000 });
    expect(state.phase).toBe('feedback');
    expect(state.lastFeedback?.kind).toBe('timeout');
    expect(state.staircase.level).toBe(2);
    expect(state.stats.timeoutCount).toBe(1);

    // Force-complete win transitions directly to results.
    state = symmetryTraceReducer(state, { type: 'force-complete', outcome: 'win' });
    expect(state.phase).toBe('results');
    expect(state.forced).toBe(true);
    expect(state.config.challengeRating).toBe(1);

    expect(wrongChoiceFor('A')).toBe('B');
  });
});
