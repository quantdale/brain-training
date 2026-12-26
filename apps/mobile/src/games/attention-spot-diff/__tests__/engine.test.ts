import { describe, expect, it } from '@jest/globals';
import type { DifficultyLevel } from '@/sdk';

import {
  DIFF_HIT_POINTS,
  GAME_ID,
  MURAL_ADAPTIVE_LEVELS,
  MURAL_ADAPTIVE_START_LEVEL,
  WRONG_TAP_PENALTY,
  areMotifsVisiblyDifferent,
  computeMuralAdaptiveChallengeRating,
  computeSessionSummary,
  createInitialTwinMuralsState,
  createMuralStaircase,
  difficultyConfigFor,
  generateAdaptiveMuralRound,
  generateMuralSession,
  getMuralAdaptiveLevel,
  isDirectionalShape,
  stepMuralAdaptiveStaircase,
  twinMuralsReducer,
  type MuralRound,
  type TwinMuralsState,
} from '../engine';
import { SCORING_VERSION, versionToNumber } from '../versions';

const ALL_DIFFICULTIES: readonly DifficultyLevel[] = [
  'easy',
  'normal',
  'hard',
  'expert',
  'adaptive',
];

function assertRoundInvariants(round: MuralRound) {
  const totalCells = round.gridSize * round.gridSize;
  expect(round.gridSize === 3 || round.gridSize === 4).toBe(true);
  expect(round.tiles.length).toBe(totalCells);
  expect(round.diffCount === 1 || round.diffCount === 2).toBe(true);
  expect(round.diffTileIds.length).toBe(round.diffCount);
  expect(round.timeLimitMs).toBeGreaterThanOrEqual(10_000);

  let actualDiffs = 0;
  for (let i = 0; i < round.tiles.length; i += 1) {
    const tile = round.tiles[i];
    expect(tile.index).toBe(i);
    expect(tile.row).toBe(Math.floor(i / round.gridSize));
    expect(tile.col).toBe(i % round.gridSize);

    // Non-directional shapes never carry hidden rotation state.
    if (!isDirectionalShape(tile.referenceMotif.shape)) {
      expect(tile.referenceMotif.rotation).toBe(0);
    }
    if (!isDirectionalShape(tile.targetMotif.shape)) {
      expect(tile.targetMotif.rotation).toBe(0);
    }

    if (tile.isDiff) {
      actualDiffs += 1;
      expect(tile.diffKind).not.toBeNull();
      expect(round.allowedDiffKinds).toContain(tile.diffKind);
      expect(round.diffTileIds).toContain(tile.id);
      expect(areMotifsVisiblyDifferent(tile.referenceMotif, tile.targetMotif)).toBe(true);
      // Differences never rely on color/tone alone (colorblind-safe guarantee).
      expect(tile.targetMotif.tone).toBe(tile.referenceMotif.tone);

      if (tile.diffKind === 'shape') {
        expect(tile.targetMotif.shape).not.toBe(tile.referenceMotif.shape);
        expect(tile.targetMotif.fill).toBe(tile.referenceMotif.fill);
      } else if (tile.diffKind === 'fill') {
        expect(tile.targetMotif.shape).toBe(tile.referenceMotif.shape);
        expect(tile.targetMotif.fill).not.toBe(tile.referenceMotif.fill);
        expect(tile.targetMotif.rotation).toBe(tile.referenceMotif.rotation);
      } else if (tile.diffKind === 'rotation') {
        expect(isDirectionalShape(tile.referenceMotif.shape)).toBe(true);
        expect(tile.targetMotif.shape).toBe(tile.referenceMotif.shape);
        expect(tile.targetMotif.fill).toBe(tile.referenceMotif.fill);
        const delta = (tile.targetMotif.rotation - tile.referenceMotif.rotation + 360) % 360;
        expect(delta === 90 || delta === 180).toBe(true);
      }
    } else {
      expect(tile.diffKind).toBeNull();
      expect(tile.targetMotif).toEqual(tile.referenceMotif);
      expect(areMotifsVisiblyDifferent(tile.referenceMotif, tile.targetMotif)).toBe(false);
    }
  }

  expect(actualDiffs).toBe(round.diffCount);
}

function runAdaptiveReducerSession(
  seed: string,
  outcome: 'clean' | 'messy' | 'timeout',
): TwinMuralsState {
  let state = createInitialTwinMuralsState();
  state = twinMuralsReducer(state, { type: 'select-difficulty', level: 'adaptive' });
  let now = 1_000;
  state = twinMuralsReducer(state, {
    type: 'start-session',
    sessionId: 'sim-mural',
    startedAtMs: now,
    nowMs: now,
    seed,
  });

  const planned = state.config.rounds;
  for (let i = 0; i < planned; i += 1) {
    const round = state.rounds[state.roundIndex];
    expect(round).toBeDefined();
    assertRoundInvariants(round);

    if (outcome === 'timeout') {
      now += round.timeLimitMs;
      state = twinMuralsReducer(state, { type: 'round-timeout', nowMs: now });
    } else {
      const identicalTiles = round.tiles.filter((tile) => !tile.isDiff);
      const diffTiles = round.tiles.filter((tile) => tile.isDiff);

      if (outcome === 'messy') {
        // Trigger 2 wrong taps (fails adaptive pass threshold wrongTaps <= 1).
        now += 300;
        state = twinMuralsReducer(state, {
          type: 'tap-tile',
          tileId: identicalTiles[0].id,
          nowMs: now,
        });
        now += 300;
        state = twinMuralsReducer(state, {
          type: 'tap-tile',
          tileId: identicalTiles[1].id,
          nowMs: now,
        });
      }

      for (const diffTile of diffTiles) {
        now += 500;
        state = twinMuralsReducer(state, {
          type: 'tap-tile',
          tileId: diffTile.id,
          nowMs: now,
        });
      }
    }

    expect(state.phase).toBe('feedback');
    now += 700;
    state = twinMuralsReducer(state, { type: 'advance-round', nowMs: now });
  }

  return state;
}

describe(`${GAME_ID} engine`, () => {
  describe('versions and difficulty configs', () => {
    it('exports canonical scoring version and packed version numbers', () => {
      expect(SCORING_VERSION).toBe('1.0.0');
      expect(versionToNumber('1.0.0')).toBeGreaterThan(0);
      expect(versionToNumber(null)).toBe(0);
    });

    it('defines valid finite configs for all 5 difficulty levels', () => {
      for (const level of ALL_DIFFICULTIES) {
        const cfg = difficultyConfigFor(level);
        expect(cfg.level).toBe(level);
        expect(cfg.rounds).toBeGreaterThanOrEqual(8);
        expect(cfg.rounds).toBeLessThanOrEqual(10);
        expect(cfg.challengeRating).toBeGreaterThan(0);
        expect(cfg.challengeRating).toBeLessThanOrEqual(1);
      }

      expect(difficultyConfigFor('easy').rounds).toBe(8);
      expect(difficultyConfigFor('normal').rounds).toBe(9);
      expect(difficultyConfigFor('hard').rounds).toBe(10);
      expect(difficultyConfigFor('expert').rounds).toBe(10);
      expect(difficultyConfigFor('adaptive').rounds).toBe(9);
    });

    it('matches all 7 discrete adaptive staircase level parameters', () => {
      expect(MURAL_ADAPTIVE_LEVELS).toHaveLength(7);
      expect(MURAL_ADAPTIVE_START_LEVEL).toBe(2);
      expect(MURAL_ADAPTIVE_LEVELS.map((l) => l.gridSize)).toEqual([
        3, 3, 3, 4, 4, 4, 4,
      ]);
      expect(MURAL_ADAPTIVE_LEVELS.map((l) => l.diffCount)).toEqual([
        1, 1, 1, 1, 2, 2, 2,
      ]);
      expect(MURAL_ADAPTIVE_LEVELS.map((l) => l.allowedDiffKinds)).toEqual([
        ['shape'],
        ['shape', 'fill'],
        ['shape', 'fill', 'rotation'],
        ['shape', 'fill', 'rotation'],
        ['shape', 'fill'],
        ['shape', 'fill', 'rotation'],
        ['fill', 'rotation'],
      ]);
      expect(MURAL_ADAPTIVE_LEVELS.map((l) => l.timeLimitMs)).toEqual([
        13_000, 11_500, 10_500, 12_500, 14_000, 12_500, 11_000,
      ]);
      expect(MURAL_ADAPTIVE_LEVELS.map((l) => l.challengeRating)).toEqual([
        0.16, 0.3, 0.46, 0.62, 0.76, 0.88, 1.0,
      ]);
    });
  });

  describe('deterministic generation & unmistakable difference invariants', () => {
    it('produces identical murals for the same seed and distinct murals for different seeds', () => {
      for (const level of ALL_DIFFICULTIES) {
        const first = generateMuralSession('mural-seed-1', level);
        const second = generateMuralSession('mural-seed-1', level);
        const other = generateMuralSession('mural-seed-2', level);

        expect(first).toEqual(second);
        expect(first.rounds.length).toBe(first.config.rounds);
        expect(
          first.rounds.map((r) =>
            r.tiles.map((t) => `${t.referenceMotif.shape}:${t.targetMotif.shape}:${t.isDiff}`).join(','),
          ),
        ).not.toEqual(
          other.rounds.map((r) =>
            r.tiles.map((t) => `${t.referenceMotif.shape}:${t.targetMotif.shape}:${t.isDiff}`).join(','),
          ),
        );

        for (const round of first.rounds) {
          assertRoundInvariants(round);
        }
      }
    });

    it('never produces invisible symmetric rotations across 50 seeds and all 7 adaptive tiers', () => {
      for (const lvl of MURAL_ADAPTIVE_LEVELS) {
        for (let s = 0; s < 50; s += 1) {
          const round = generateAdaptiveMuralRound(`mural-inv-${s}`, s % 9, lvl.level);
          expect(round.gridSize).toBe(lvl.gridSize);
          expect(round.diffCount).toBe(lvl.diffCount);
          expect(round.timeLimitMs).toBe(lvl.timeLimitMs);
          assertRoundInvariants(round);
        }
      }
    });
  });

  describe('2-up / 1-down adaptive staircase', () => {
    it('steps up after 2 consecutive passes (wrongTaps <= 1) and steps down on timeout or >=2 wrong taps', () => {
      let sc = createMuralStaircase(MURAL_ADAPTIVE_START_LEVEL);
      expect(sc.level).toBe(2);

      // Pass #1 with 1 wrong tap -> holds at level 2, consecutivePasses = 1
      sc = stepMuralAdaptiveStaircase(sc, true, 1);
      expect(sc.level).toBe(2);
      expect(sc.consecutivePasses).toBe(1);

      // Pass #2 with 0 wrong taps -> steps up to level 3
      sc = stepMuralAdaptiveStaircase(sc, true, 0);
      expect(sc.level).toBe(3);
      expect(sc.consecutivePasses).toBe(0);

      // Completed with 2 wrong taps -> counts as failure, steps down to level 2
      sc = stepMuralAdaptiveStaircase(sc, true, 2);
      expect(sc.level).toBe(2);

      // Timeout -> steps down to level 1
      sc = stepMuralAdaptiveStaircase(sc, false, 0);
      expect(sc.level).toBe(1);

      // Floor and ceiling clamping
      let floorSc = createMuralStaircase(0);
      floorSc = stepMuralAdaptiveStaircase(floorSc, false, 0);
      expect(floorSc.level).toBe(0);

      let ceilSc = createMuralStaircase(MURAL_ADAPTIVE_LEVELS.length - 1);
      ceilSc = stepMuralAdaptiveStaircase(ceilSc, true, 0);
      ceilSc = stepMuralAdaptiveStaircase(ceilSc, true, 0);
      expect(ceilSc.level).toBe(MURAL_ADAPTIVE_LEVELS.length - 1);
    });

    it('climbs through 4×4 2-diff tiers on clean runs and drops to level 0 on messy/timeout runs', () => {
      const clean = runAdaptiveReducerSession('adapt-mural-7', 'clean');
      const messy = runAdaptiveReducerSession('adapt-mural-7', 'messy');
      const timedOut = runAdaptiveReducerSession('adapt-mural-7', 'timeout');

      expect(clean.phase).toBe('results');
      // 9 rounds starting at level 2: [2, 2, 3, 3, 4, 4, 5, 5, 6] -> settled level 6
      expect(clean.adaptiveLevelsHistory).toEqual([2, 2, 3, 3, 4, 4, 5, 5, 6]);
      expect(clean.staircase.level).toBe(6);
      expect(clean.rounds[0].gridSize).toBe(3);
      expect(clean.rounds[2].gridSize).toBe(4);
      expect(clean.rounds[4].diffCount).toBe(2);
      expect(clean.rounds[8].allowedDiffKinds).toEqual(['fill', 'rotation']);
      expect(clean.config.challengeRating).toBeGreaterThan(0.85);
      expect(clean.config.challengeRating).toBeLessThanOrEqual(1);

      expect(messy.phase).toBe('results');
      expect(messy.staircase.level).toBe(0);
      expect(messy.config.challengeRating).toBeLessThan(0.25);

      expect(timedOut.phase).toBe('results');
      expect(timedOut.staircase.level).toBe(0);
      expect(timedOut.config.challengeRating).toBe(
        computeMuralAdaptiveChallengeRating(0, [2, 1, 0, 0, 0, 0, 0, 0, 0]),
      );
      expect(getMuralAdaptiveLevel(0).gridSize).toBe(3);
    });
  });

  describe('reducer gameplay mechanics', () => {
    it('locks diff tiles, ignores double-taps, penalizes identical tiles non-fatally, and completes multi-diff rounds', () => {
      let state = createInitialTwinMuralsState();
      state = twinMuralsReducer(state, { type: 'select-difficulty', level: 'expert' });
      state = twinMuralsReducer(state, {
        type: 'start-session',
        sessionId: 'sess-1',
        startedAtMs: 0,
        nowMs: 1_000,
        seed: 'mural-tap-rules',
      });

      const round = state.rounds[0];
      expect(round.diffCount).toBe(2);
      const diffs = round.tiles.filter((tile) => tile.isDiff);
      const identical = round.tiles.find((tile) => !tile.isDiff)!;

      // Tap first difference -> locks in emerald, round continues
      state = twinMuralsReducer(state, {
        type: 'tap-tile',
        tileId: diffs[0].id,
        nowMs: 1_600,
      });
      expect(state.phase).toBe('playing');
      expect(state.foundTileIds).toEqual([diffs[0].id]);
      expect(state.stats.score).toBe(DIFF_HIT_POINTS);
      expect(state.stats.diffsFound).toBe(1);

      // Re-tap already-found diff -> no-op
      const afterRetap = twinMuralsReducer(state, {
        type: 'tap-tile',
        tileId: diffs[0].id,
        nowMs: 1_750,
      });
      expect(afterRetap).toBe(state);

      // Tap identical tile -> coral flash + penalty, stays playing
      state = twinMuralsReducer(state, {
        type: 'tap-tile',
        tileId: identical.id,
        nowMs: 2_000,
      });
      expect(state.phase).toBe('playing');
      expect(state.roundWrongTaps).toBe(1);
      expect(state.wrongFlashTileId).toBe(identical.id);
      expect(state.stats.wrongTaps).toBe(1);
      expect(state.stats.score).toBe(DIFF_HIT_POINTS - WRONG_TAP_PENALTY);

      // Clear coral flash
      state = twinMuralsReducer(state, { type: 'clear-wrong-flash' });
      expect(state.wrongFlashTileId).toBeNull();

      // Tap second difference -> completes round immediately
      state = twinMuralsReducer(state, {
        type: 'tap-tile',
        tileId: diffs[1].id,
        nowMs: 2_600,
      });
      expect(state.phase).toBe('feedback');
      expect(state.lastFeedback?.kind).toBe('completed');
      expect(state.stats.roundsCompleted).toBe(1);
      expect(state.stats.diffsFound).toBe(2);
      expect(state.stats.cleanRounds).toBe(0);
    });

    it('freezes round countdown on pause and restores remaining budget on resume', () => {
      let state = createInitialTwinMuralsState();
      state = twinMuralsReducer(state, {
        type: 'start-session',
        sessionId: 'sess-pause',
        startedAtMs: 0,
        nowMs: 1_000,
        seed: 'pause-mural',
      });
      const initialLimit = state.rounds[0].timeLimitMs;

      state = twinMuralsReducer(state, { type: 'pause', nowMs: 4_000 });
      expect(state.paused).toBe(true);
      expect(state.roundRemainingMs).toBe(initialLimit - 3_000);

      // Ticks while paused are ignored.
      const stillPaused = twinMuralsReducer(state, { type: 'tick', nowMs: 50_000 });
      expect(stillPaused).toBe(state);

      // Resume 20s later: deadline shifts forward preserving remaining budget.
      state = twinMuralsReducer(state, { type: 'resume', nowMs: 24_000 });
      expect(state.paused).toBe(false);
      expect(state.roundDeadlineMs).toBe(24_000 + (initialLimit - 3_000));
    });

    it('produces bounded normalized results for force-complete win and lose', () => {
      let state = createInitialTwinMuralsState();
      state = twinMuralsReducer(state, { type: 'select-difficulty', level: 'adaptive' });
      state = twinMuralsReducer(state, {
        type: 'start-session',
        sessionId: 'sess-force',
        startedAtMs: 0,
        nowMs: 1_000,
        seed: 'force-mural',
      });

      const win = twinMuralsReducer(state, { type: 'force-complete', outcome: 'win' });
      expect(win.phase).toBe('results');
      expect(win.forced).toBe(true);
      expect(
        computeSessionSummary(win.stats, win.config, win.forcedNormalized)
          .normalizedResult,
      ).toBe(0.96);

      const lose = twinMuralsReducer(state, { type: 'force-complete', outcome: 'lose' });
      expect(lose.phase).toBe('results');
      expect(lose.forced).toBe(true);
      expect(
        computeSessionSummary(lose.stats, lose.config, lose.forcedNormalized)
          .normalizedResult,
      ).toBe(0.14);
    });
  });
});
