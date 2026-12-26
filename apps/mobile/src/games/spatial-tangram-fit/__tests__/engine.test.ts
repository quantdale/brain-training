import { describe, expect, it } from '@jest/globals';
import type { DifficultyLevel } from '@/sdk';

import {
  ALL_ROTATIONS,
  GAME_ID,
  GAME_VERSION,
  GENERATOR_VERSION,
  OPTION_SLOTS,
  SCORING_VERSION,
  TANGRAM_ADAPTIVE_LEVELS,
  TANGRAM_ADAPTIVE_START_LEVEL,
  buildTangramRound,
  canonicalRotationSignature,
  computeTangramAdaptiveChallengeRating,
  createBoardMask,
  createInitialSilhouetteFitState,
  createTangramStaircase,
  difficultyConfigFor,
  findExactFitPlacement,
  generateAdaptiveTangramRound,
  generateOneCellMutations,
  generateTangramSession,
  isChiralPolyomino,
  isConnectedPolyomino,
  mirrorCells,
  normalizeCells,
  rotateCells,
  serializeCells,
  silhouetteFitReducer,
  stepTangramAdaptiveStaircase,
  verifyExactFit,
  type OptionSlot,
  type PolyominoCell,
  type TangramRound,
} from '../engine';
import { versionToNumber } from '../versions';

const L_TETROMINO: readonly PolyominoCell[] = [
  { col: 0, row: 0 },
  { col: 0, row: 1 },
  { col: 0, row: 2 },
  { col: 1, row: 2 },
];

const J_TETROMINO: readonly PolyominoCell[] = [
  { col: 1, row: 0 },
  { col: 1, row: 1 },
  { col: 1, row: 2 },
  { col: 0, row: 2 },
];

const T_TETROMINO: readonly PolyominoCell[] = [
  { col: 0, row: 0 },
  { col: 1, row: 0 },
  { col: 2, row: 0 },
  { col: 1, row: 1 },
];

const S_TETROMINO: readonly PolyominoCell[] = [
  { col: 1, row: 0 },
  { col: 2, row: 0 },
  { col: 0, row: 1 },
  { col: 1, row: 1 },
];

function wrongSlotFor(expected: OptionSlot): OptionSlot {
  return OPTION_SLOTS.find((slot) => slot !== expected) ?? 'A';
}

describe('spatial-tangram-fit engine: exact bitmask geometry & C4 rotation signatures', () => {
  it('computes identical canonicalRotationSignature across 0/90/180/270 rotations but distinguishes mirrors', () => {
    const baseSig = canonicalRotationSignature(L_TETROMINO);
    for (const rot of ALL_ROTATIONS) {
      const rotated = rotateCells(L_TETROMINO, rot);
      expect(canonicalRotationSignature(rotated)).toBe(baseSig);
    }

    // L and J are mirror reflections (chiral): distinct C4 signatures!
    expect(canonicalRotationSignature(J_TETROMINO)).not.toBe(baseSig);
    expect(canonicalRotationSignature(mirrorCells(L_TETROMINO))).toBe(
      canonicalRotationSignature(J_TETROMINO),
    );
    expect(isChiralPolyomino(L_TETROMINO)).toBe(true);
    expect(isChiralPolyomino(T_TETROMINO)).toBe(false);
  });

  it('verifies exact bitmask cavity fit with zero overlaps, zero gaps, and rejects mirror lures', () => {
    // Shift L cavity inside a 4x3 courtyard.
    const cavityCells = L_TETROMINO.map((c) => ({ col: c.col + 1, row: c.row }));
    const board = createBoardMask(4, 3, cavityCells);

    // Exact unrotated L fits with allowRotation = false and true.
    expect(verifyExactFit(board, L_TETROMINO, false)).toBe(true);
    expect(verifyExactFit(board, L_TETROMINO, true)).toBe(true);
    expect(findExactFitPlacement(board, L_TETROMINO, false)).toEqual({
      rotation: 0,
      offsetCol: 1,
      offsetRow: 0,
    });

    // Rotated L fits when allowRotation = true, fails when allowRotation = false.
    const l90 = rotateCells(L_TETROMINO, 90);
    expect(verifyExactFit(board, l90, false)).toBe(false);
    expect(verifyExactFit(board, l90, true)).toBe(true);

    // Mirror J never fits without flipping, even with all rotations allowed!
    expect(verifyExactFit(board, J_TETROMINO, true)).toBe(false);
    expect(verifyExactFit(board, T_TETROMINO, true)).toBe(false);
    expect(verifyExactFit(board, S_TETROMINO, true)).toBe(false);

    // Undersized or oversized pieces never fit.
    expect(verifyExactFit(board, L_TETROMINO.slice(0, 3), true)).toBe(false);
    expect(
      verifyExactFit(board, [...L_TETROMINO, { col: 2, row: 2 }], true),
    ).toBe(false);
  });

  it('rejects disconnected cavities and duplicate distractor signatures in buildTangramRound', () => {
    expect(() =>
      createBoardMask(3, 3, [
        { col: 0, row: 0 },
        { col: 2, row: 2 },
      ]),
    ).toThrow(/4-connected/);

    // Passing a rotated copy of the cavity as a distractor must throw!
    expect(() =>
      buildTangramRound({
        index: 0,
        cols: 3,
        rows: 3,
        cavityCells: L_TETROMINO,
        rotationRequired: true,
        answerRotation: 90,
        answerSlot: 'A',
        distractors: [
          { cells: L_TETROMINO, displayRotation: 180 },
          { cells: T_TETROMINO, displayRotation: 0 },
          { cells: S_TETROMINO, displayRotation: 0 },
        ],
        timeLimitMs: 12000,
      }),
    ).toThrow(/rotationally congruent/);
  });

  it('generates valid connected 1-cell mutations all non-congruent to the source shape', () => {
    const mutations = generateOneCellMutations(L_TETROMINO);
    expect(mutations.length).toBeGreaterThanOrEqual(4);
    const baseSig = canonicalRotationSignature(L_TETROMINO);
    const seen = new Set<string>();

    for (const mut of mutations) {
      expect(mut).toHaveLength(L_TETROMINO.length);
      expect(isConnectedPolyomino(mut)).toBe(true);
      const sig = canonicalRotationSignature(mut);
      expect(sig).not.toBe(baseSig);
      expect(seen.has(sig)).toBe(false);
      seen.add(sig);
    }
  });
});

describe('spatial-tangram-fit engine: difficulties, determinism, zero-duplicate guarantee, adaptive staircase', () => {
  it('exposes canonical provenance metadata and all 5 difficulty configurations', () => {
    expect(GAME_ID).toBe('spatial-tangram-fit');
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

  it('guarantees zero duplicate valid answers across every difficulty and every adaptive tier (0..6)', () => {
    const levels: readonly DifficultyLevel[] = ['easy', 'normal', 'hard', 'expert'];

    for (const level of levels) {
      const a = generateTangramSession(`citadel-${level}-seed`, level);
      const b = generateTangramSession(`citadel-${level}-seed`, level);
      const c = generateTangramSession(`citadel-${level}-other`, level);

      expect(a.rounds).toEqual(b.rounds);
      expect(a.rounds).not.toEqual(c.rounds);

      for (const round of a.rounds) {
        expect(isConnectedPolyomino(round.board.cavityCells)).toBe(true);
        expect(round.options).toHaveLength(4);

        const sigs = new Set(round.options.map((o) => o.signature));
        expect(sigs.size).toBe(4);

        const fittingOptions = round.options.filter((o) =>
          verifyExactFit(round.board, o.cells, true),
        );
        expect(fittingOptions).toHaveLength(1);
        expect(fittingOptions[0].slot).toBe(round.expectedSlot);
        expect(fittingOptions[0].isCorrect).toBe(true);

        if (!round.rotationRequired) {
          expect(round.answerRotation).toBe(0);
          expect(serializeCells(fittingOptions[0].cells)).toBe(
            serializeCells(normalizeCells(round.board.cavityCells)),
          );
          expect(verifyExactFit(round.board, fittingOptions[0].cells, false)).toBe(true);
        } else {
          expect([90, 180, 270]).toContain(round.answerRotation);
        }

        if (level === 'expert') {
          expect(isChiralPolyomino(round.board.cavityCells)).toBe(true);
          expect(round.hasMirrorLure).toBe(true);
        }
      }
    }

    // Verify all 7 adaptive levels (0..6) match exact grid, rotation, and mirror-lure contracts.
    expect(TANGRAM_ADAPTIVE_LEVELS).toHaveLength(7);
    expect(TANGRAM_ADAPTIVE_START_LEVEL).toBe(2);

    for (let tier = 0; tier <= 6; tier += 1) {
      const tierCfg = TANGRAM_ADAPTIVE_LEVELS[tier];
      for (let r = 0; r < 5; r += 1) {
        const round = generateAdaptiveTangramRound(`tier-check-${tier}`, r, tier, []);
        expect(round.board.cols).toBe(tierCfg.cols);
        expect(round.board.rows).toBe(tierCfg.rows);
        expect(tierCfg.pieceSizes).toContain(round.pieceSize);
        expect(round.rotationRequired).toBe(tierCfg.allowRotation);

        const validCount = round.options.filter((o) =>
          verifyExactFit(round.board, o.cells, true),
        ).length;
        expect(validCount).toBe(1);

        if (tier <= 2) {
          expect(round.answerRotation).toBe(0);
        } else {
          expect([90, 180, 270]).toContain(round.answerRotation);
        }

        if (tier === 6) {
          expect(isChiralPolyomino(round.board.cavityCells)).toBe(true);
          expect(round.hasMirrorLure).toBe(true);
          const mirrorOpt = round.options.find((o) => o.isMirrorLure);
          expect(mirrorOpt).toBeDefined();
          expect(verifyExactFit(round.board, mirrorOpt!.cells, true)).toBe(false);
        }
      }
    }
  });

  it('implements a 7-level 2-up/1-down staircase via @/sdk/adaptive starting at level 2', () => {
    let sc = createTangramStaircase();
    expect(sc.level).toBe(2);

    sc = stepTangramAdaptiveStaircase(sc, true);
    expect(sc.level).toBe(2);
    expect(sc.consecutivePasses).toBe(1);

    sc = stepTangramAdaptiveStaircase(sc, true);
    expect(sc.level).toBe(3);
    expect(sc.consecutivePasses).toBe(0);

    sc = stepTangramAdaptiveStaircase(sc, false);
    expect(sc.level).toBe(2);

    sc = stepTangramAdaptiveStaircase(sc, false);
    sc = stepTangramAdaptiveStaircase(sc, false);
    sc = stepTangramAdaptiveStaircase(sc, false);
    expect(sc.level).toBe(0);

    for (let i = 0; i < 12; i += 1) {
      sc = stepTangramAdaptiveStaircase(sc, true);
    }
    expect(sc.level).toBe(6);

    const highRating = computeTangramAdaptiveChallengeRating(6, [2, 2, 3, 3, 4, 4, 5, 5, 6, 6]);
    const lowRating = computeTangramAdaptiveChallengeRating(0, [2, 1, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(highRating).toBeGreaterThan(0.85);
    expect(highRating).toBeLessThanOrEqual(1);
    expect(lowRating).toBeGreaterThanOrEqual(0.16);
    expect(lowRating).toBeLessThan(0.25);
  });

  it('advances adaptive rounds dynamically through the reducer and respects pause/resume & timeout', () => {
    let state = createInitialSilhouetteFitState();
    state = silhouetteFitReducer(state, { type: 'select-difficulty', level: 'adaptive' });
    state = silhouetteFitReducer(state, {
      type: 'start-session',
      sessionId: 'sess-tangram-1',
      startedAtMs: 1000,
      nowMs: 1000,
      seed: 'adaptive-tangram-seed',
    });

    expect(state.phase).toBe('playing');
    expect(state.rounds).toHaveLength(1);
    expect(state.staircase.level).toBe(2);
    expect(state.rounds[0].rotationRequired).toBe(false);

    // Pause freezes remaining time; resume shifts deadline cleanly.
    state = silhouetteFitReducer(state, { type: 'pause', nowMs: 3000 });
    expect(state.paused).toBe(true);
    const frozenRemaining = state.roundRemainingMs;
    expect(frozenRemaining).toBe(state.rounds[0].timeLimitMs - 2000);

    state = silhouetteFitReducer(state, { type: 'resume', nowMs: 9000 });
    expect(state.paused).toBe(false);
    expect(state.roundDeadlineMs).toBe(9000 + frozenRemaining);

    // Answer round 0 & round 1 correctly -> staircase steps up to Level 3 (rotation enabled!).
    const r0 = state.rounds[0];
    state = silhouetteFitReducer(state, {
      type: 'answer',
      slot: r0.expectedSlot,
      nowMs: 9600,
    });
    expect(state.phase).toBe('feedback');
    expect(state.lastFeedback?.kind).toBe('correct');
    expect(state.staircase.level).toBe(2);

    state = silhouetteFitReducer(state, { type: 'advance-round', nowMs: 10200 });
    expect(state.phase).toBe('playing');
    expect(state.roundIndex).toBe(1);
    expect(state.rounds).toHaveLength(2);

    const r1 = state.rounds[1];
    state = silhouetteFitReducer(state, {
      type: 'answer',
      slot: r1.expectedSlot,
      nowMs: 11400,
    });
    expect(state.staircase.level).toBe(3);

    state = silhouetteFitReducer(state, { type: 'advance-round', nowMs: 12000 });
    expect(state.roundIndex).toBe(2);
    expect(state.adaptiveLevelsHistory).toEqual([2, 2, 3]);
    expect(state.rounds[2].rotationRequired).toBe(true);
    expect(state.rounds[2]).toEqual(
      generateAdaptiveTangramRound('adaptive-tangram-seed', 2, 3, [r0, r1] as TangramRound[]),
    );

    // Timeout steps staircase back down to Level 2.
    state = silhouetteFitReducer(state, { type: 'round-timeout', nowMs: 30000 });
    expect(state.phase).toBe('feedback');
    expect(state.lastFeedback?.kind).toBe('timeout');
    expect(state.staircase.level).toBe(2);
    expect(state.stats.timeoutCount).toBe(1);

    // Force-complete win transitions directly to results.
    state = silhouetteFitReducer(state, { type: 'force-complete', outcome: 'win' });
    expect(state.phase).toBe('results');
    expect(state.forced).toBe(true);
    expect(state.config.challengeRating).toBe(1);

    expect(wrongSlotFor('A')).toBe('B');
  });
});
