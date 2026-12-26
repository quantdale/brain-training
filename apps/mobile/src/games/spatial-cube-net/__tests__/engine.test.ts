import { describe, expect, it } from '@jest/globals';
import type { DifficultyLevel } from '@/sdk';

import {
  ALL_ROTATIONS,
  CUBE_NET_ADAPTIVE_LEVELS,
  CUBE_NET_ADAPTIVE_START_LEVEL,
  CUBE_NET_TEMPLATES,
  FACE_CHOICES,
  GAME_ID,
  GAME_VERSION,
  GENERATOR_VERSION,
  SCORING_VERSION,
  buildCubeNetRound,
  computeCubeNetAdaptiveChallengeRating,
  createCubeNetStaircase,
  createInitialOrigamiBoxState,
  difficultyConfigFor,
  foldCubeNet,
  generateAdaptiveCubeNetRound,
  generateCubeNetSession,
  origamiBoxReducer,
  stepCubeNetAdaptiveStaircase,
  transformNetCells,
  type CubeNetRound,
  type FaceChoice,
  type NetCoord,
} from '../engine';
import { versionToNumber } from '../versions';

function serializeCoords(cells: readonly NetCoord[]): string {
  return cells.map((c) => `${c.col},${c.row}`).join(';');
}

function canonicalSignature(cells: readonly NetCoord[]): string {
  const variants: string[] = [];
  for (const mirrored of [false, true]) {
    for (const rot of ALL_ROTATIONS) {
      variants.push(serializeCoords(transformNetCells(cells, rot, mirrored)));
    }
  }
  variants.sort();
  return variants[0];
}

function wrongChoiceFor(expected: FaceChoice): FaceChoice {
  return FACE_CHOICES.find((c) => c !== expected) ?? 'A';
}

describe('spatial-cube-net engine: 11 cube nets & exact 3D folding math', () => {
  it('defines all 11 mathematically distinct non-congruent cube hexomino nets', () => {
    expect(CUBE_NET_TEMPLATES).toHaveLength(11);

    const ids = new Set(CUBE_NET_TEMPLATES.map((t) => t.id));
    expect(ids.size).toBe(11);

    // Prove all 11 templates are pairwise non-congruent under the full D4 dihedral group.
    const signatures = new Set(CUBE_NET_TEMPLATES.map((t) => canonicalSignature(t.cells)));
    expect(signatures.size).toBe(11);

    expect(CUBE_NET_TEMPLATES.filter((t) => t.complexity === 'simple')).toHaveLength(6);
    expect(CUBE_NET_TEMPLATES.filter((t) => t.complexity === 'medium')).toHaveLength(3);
    expect(CUBE_NET_TEMPLATES.filter((t) => t.complexity === 'complex')).toHaveLength(2);
  });

  it('folds all 11 nets across all 8 rotations/mirrors into exact 6-normal cubes with symmetric opposites', () => {
    for (const tpl of CUBE_NET_TEMPLATES) {
      for (const mirrored of [false, true]) {
        for (const rot of ALL_ROTATIONS) {
          const transformed = transformNetCells(tpl.cells, rot, mirrored);
          const folded = foldCubeNet(transformed);

          expect(folded.faces).toHaveLength(6);
          expect(folded.hingeEdges).toHaveLength(5);

          const normalKeys = new Set(folded.faces.map((f) => f.basis.normal.join(',')));
          expect(normalKeys.size).toBe(6);

          for (const face of folded.faces) {
            expect(face.oppositeIndex).not.toBe(face.index);
            const opp = folded.faces[face.oppositeIndex];
            expect(opp.oppositeIndex).toBe(face.index);
            expect(face.basis.normal[0] + opp.basis.normal[0]).toBe(0);
            expect(face.basis.normal[1] + opp.basis.normal[1]).toBe(0);
            expect(face.basis.normal[2] + opp.basis.normal[2]).toBe(0);
            expect(face.foldDistanceToOpposite).toBeGreaterThanOrEqual(2);
            expect(face.foldDistanceToOpposite).toBeLessThanOrEqual(5);
          }
        }
      }
    }
  });

  it('matches hand-verified opposite faces on cross, 2-2-2 staircase, and 3-3 offset nets', () => {
    // Classic cross: center (1,1) [idx 2] <-> bottom (1,3) [idx 5] = 'E'
    const crossCenter = buildCubeNetRound({
      index: 0,
      templateId: 'net-141-cross',
      rotation: 0,
      mirrored: false,
      targetIndex: 2,
      timeLimitMs: 14000,
    });
    expect(crossCenter.expectedChoice).toBe('E');
    expect(crossCenter.foldDistance).toBe(2);

    // Classic cross: left wing (0,1) [idx 1] <-> right wing (2,1) [idx 3] = 'C'
    const crossWing = buildCubeNetRound({
      index: 1,
      templateId: 'net-141-cross',
      rotation: 0,
      mirrored: false,
      targetIndex: 1,
      timeLimitMs: 14000,
    });
    expect(crossWing.expectedChoice).toBe('C');
    expect(crossWing.foldDistance).toBe(2);

    // 2-2-2 staircase: (0,0) [idx 0] <-> (1,2) [idx 3] (3 folds away)
    const stair = buildCubeNetRound({
      index: 2,
      templateId: 'net-222-stair',
      rotation: 0,
      mirrored: false,
      targetIndex: 0,
      timeLimitMs: 9000,
    });
    expect(stair.oppositeIndex).toBe(3);
    expect(stair.expectedChoice).toBe('C');
    expect(stair.foldDistance).toBe(3);

    // 3-3 offset: (0,0) [idx 0] <-> (2,0) [idx 2] (2 folds away)
    const offset33 = buildCubeNetRound({
      index: 3,
      templateId: 'net-33-offset',
      rotation: 0,
      mirrored: false,
      targetIndex: 0,
      timeLimitMs: 9000,
    });
    expect(offset33.oppositeIndex).toBe(2);
    expect(offset33.expectedChoice).toBe('B');
    expect(offset33.foldDistance).toBe(2);
  });

  it('rejects invalid hexominoes (overlapping folds, disconnected cells, wrong count)', () => {
    // 2×3 solid rectangle overlaps faces when folded.
    expect(() =>
      foldCubeNet([
        { col: 0, row: 0 },
        { col: 1, row: 0 },
        { col: 2, row: 0 },
        { col: 0, row: 1 },
        { col: 1, row: 1 },
        { col: 2, row: 1 },
      ]),
    ).toThrow(/Invalid cube net|Inconsistent cube fold/);

    // Straight 1×6 strip wraps back onto itself.
    expect(() =>
      foldCubeNet([
        { col: 0, row: 0 },
        { col: 1, row: 0 },
        { col: 2, row: 0 },
        { col: 3, row: 0 },
        { col: 4, row: 0 },
        { col: 5, row: 0 },
      ]),
    ).toThrow(/Invalid cube net/);

    // Disconnected cells.
    expect(() =>
      foldCubeNet([
        { col: 0, row: 0 },
        { col: 1, row: 0 },
        { col: 2, row: 0 },
        { col: 10, row: 10 },
        { col: 11, row: 10 },
        { col: 12, row: 10 },
      ]),
    ).toThrow(/disconnected/);

    // Wrong cell count.
    expect(() => foldCubeNet([{ col: 0, row: 0 }])).toThrow(/expected 6 cells/);
  });
});

describe('spatial-cube-net engine: difficulties, determinism, and adaptive staircase', () => {
  it('exposes canonical provenance metadata and difficulty configurations', () => {
    expect(GAME_ID).toBe('spatial-cube-net');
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

  it('generates deterministic seeded sessions with valid choices', () => {
    const a = generateCubeNetSession('citadel-seed-1', 'hard');
    const b = generateCubeNetSession('citadel-seed-1', 'hard');
    const c = generateCubeNetSession('citadel-seed-2', 'hard');

    expect(a.rounds).toEqual(b.rounds);
    expect(a.rounds).not.toEqual(c.rounds);
    expect(a.rounds).toHaveLength(12);

    for (const round of a.rounds) {
      const targets = round.faces.filter((f) => f.isTarget);
      const labels = round.faces.filter((f) => f.label !== null).map((f) => f.label);
      expect(targets).toHaveLength(1);
      expect(labels).toEqual([...FACE_CHOICES]);
      expect(FACE_CHOICES).toContain(round.expectedChoice);
    }
  });

  it('implements a 7-level 2-up/1-down staircase via @/sdk/adaptive starting at level 2', () => {
    expect(CUBE_NET_ADAPTIVE_LEVELS).toHaveLength(7);
    expect(CUBE_NET_ADAPTIVE_START_LEVEL).toBe(2);

    let sc = createCubeNetStaircase();
    expect(sc.level).toBe(2);

    // 1st correct keeps level 2; 2nd consecutive correct steps up to 3.
    sc = stepCubeNetAdaptiveStaircase(sc, true);
    expect(sc.level).toBe(2);
    expect(sc.consecutivePasses).toBe(1);

    sc = stepCubeNetAdaptiveStaircase(sc, true);
    expect(sc.level).toBe(3);
    expect(sc.consecutivePasses).toBe(0);

    // 1 wrong steps down immediately to 2.
    sc = stepCubeNetAdaptiveStaircase(sc, false);
    expect(sc.level).toBe(2);

    // Repeated wrongs clamp at level 0.
    sc = stepCubeNetAdaptiveStaircase(sc, false);
    sc = stepCubeNetAdaptiveStaircase(sc, false);
    sc = stepCubeNetAdaptiveStaircase(sc, false);
    expect(sc.level).toBe(0);

    // 12 consecutive corrects climb and clamp at level 6.
    for (let i = 0; i < 12; i += 1) {
      sc = stepCubeNetAdaptiveStaircase(sc, true);
    }
    expect(sc.level).toBe(6);

    const highRating = computeCubeNetAdaptiveChallengeRating(6, [2, 2, 3, 3, 4, 4, 5, 5, 6, 6]);
    const lowRating = computeCubeNetAdaptiveChallengeRating(0, [2, 1, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(highRating).toBeGreaterThan(0.85);
    expect(highRating).toBeLessThanOrEqual(1);
    expect(lowRating).toBeGreaterThanOrEqual(0.16);
    expect(lowRating).toBeLessThan(0.25);
  });

  it('advances adaptive rounds dynamically through the reducer and respects pause/resume & timeout', () => {
    let state = createInitialOrigamiBoxState();
    state = origamiBoxReducer(state, { type: 'select-difficulty', level: 'adaptive' });
    state = origamiBoxReducer(state, {
      type: 'start-session',
      sessionId: 'sess-1',
      startedAtMs: 1000,
      nowMs: 1000,
      seed: 'adaptive-reducer-seed',
    });

    expect(state.phase).toBe('playing');
    expect(state.rounds).toHaveLength(1);
    expect(state.staircase.level).toBe(2);

    // Pause freezes remaining time; resume shifts deadline cleanly without losing time.
    state = origamiBoxReducer(state, { type: 'pause', nowMs: 3000 });
    expect(state.paused).toBe(true);
    const frozenRemaining = state.roundRemainingMs;
    expect(frozenRemaining).toBe(state.rounds[0].timeLimitMs - 2000);

    state = origamiBoxReducer(state, { type: 'resume', nowMs: 9000 });
    expect(state.paused).toBe(false);
    expect(state.roundDeadlineMs).toBe(9000 + frozenRemaining);

    // Answer round 0 & round 1 correctly -> staircase rises to level 3 for round 2!
    const r0 = state.rounds[0];
    state = origamiBoxReducer(state, {
      type: 'answer',
      choice: r0.expectedChoice,
      nowMs: 9500,
    });
    expect(state.phase).toBe('feedback');
    expect(state.lastFeedback?.kind).toBe('correct');
    expect(state.staircase.level).toBe(2);

    state = origamiBoxReducer(state, { type: 'advance-round', nowMs: 10000 });
    expect(state.phase).toBe('playing');
    expect(state.roundIndex).toBe(1);
    expect(state.rounds).toHaveLength(2);

    const r1 = state.rounds[1];
    state = origamiBoxReducer(state, {
      type: 'answer',
      choice: r1.expectedChoice,
      nowMs: 11200,
    });
    expect(state.staircase.level).toBe(3);

    state = origamiBoxReducer(state, { type: 'advance-round', nowMs: 11700 });
    expect(state.roundIndex).toBe(2);
    expect(state.adaptiveLevelsHistory).toEqual([2, 2, 3]);
    expect(state.rounds[2]).toEqual(
      generateAdaptiveCubeNetRound('adaptive-reducer-seed', 2, 3, [r0, r1] as CubeNetRound[]),
    );

    // Timeout steps staircase back down to level 2.
    state = origamiBoxReducer(state, { type: 'round-timeout', nowMs: 30000 });
    expect(state.phase).toBe('feedback');
    expect(state.lastFeedback?.kind).toBe('timeout');
    expect(state.staircase.level).toBe(2);
    expect(state.stats.timeoutCount).toBe(1);

    // Force-complete win transitions directly to results.
    state = origamiBoxReducer(state, { type: 'force-complete', outcome: 'win' });
    expect(state.phase).toBe('results');
    expect(state.forced).toBe(true);
    expect(state.config.challengeRating).toBe(1);

    // Sanity check wrong-choice helper.
    expect(wrongChoiceFor('A')).toBe('B');
  });
});
