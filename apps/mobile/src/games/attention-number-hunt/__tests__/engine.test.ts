import { describe, expect, it } from '@jest/globals';
import type { DifficultyLevel } from '@/sdk';

import {
  GAME_ID,
  MISMATCH_PENALTY,
  TWIN_DIGITS_ADAPTIVE_LEVELS,
  TWIN_DIGITS_ADAPTIVE_START_LEVEL,
  computeSessionSummary,
  computeTwinDigitsAdaptiveChallengeRating,
  createInitialTwinDigitsState,
  createTwinDigitsStaircase,
  difficultyConfigFor,
  generateAdaptiveTwinDigitsRound,
  generateTwinDigitsSession,
  getTwinDigitsAdaptiveLevel,
  stepTwinDigitsAdaptiveStaircase,
  twinDigitsReducer,
  type TwinDigitsRound,
  type TwinDigitsState,
} from '../engine';
import { SCORING_VERSION, versionToNumber } from '../versions';

const ALL_DIFFICULTIES: readonly DifficultyLevel[] = [
  'easy',
  'normal',
  'hard',
  'expert',
  'adaptive',
];

function sortedChars(code: string): string {
  return code.split('').sort().join('');
}

function assertBoardInvariants(round: TwinDigitsRound) {
  const totalCells = round.cols * round.rows;
  expect(round.tiles.length).toBe(totalCells);
  expect([12, 16, 20]).toContain(totalCells);
  expect(round.roundLimitMs).toBeGreaterThanOrEqual(8_500);
  expect(round.roundLimitMs).toBeLessThanOrEqual(14_000);

  const [firstIdx, secondIdx] = round.pairIndices;
  expect(firstIdx).toBeGreaterThanOrEqual(0);
  expect(secondIdx).toBeGreaterThan(firstIdx);
  expect(secondIdx).toBeLessThan(totalCells);

  const counts = new Map<string, number>();
  for (let i = 0; i < round.tiles.length; i += 1) {
    const tile = round.tiles[i];
    expect(tile.index).toBe(i);
    expect(tile.row).toBe(Math.floor(i / round.cols));
    expect(tile.col).toBe(i % round.cols);
    expect(tile.isTwin).toBe(tile.code === round.twinCode);
    counts.set(tile.code, (counts.get(tile.code) ?? 0) + 1);
  }

  // Strictly ONE duplicate pair on the board; every other tile is unique.
  expect(counts.get(round.twinCode)).toBe(2);
  expect(counts.size).toBe(totalCells - 1);
  expect(round.tiles[firstIdx].code).toBe(round.twinCode);
  expect(round.tiles[secondIdx].code).toBe(round.twinCode);

  let duplicateTokens = 0;
  for (const [code, count] of counts.entries()) {
    if (code === round.twinCode) {
      expect(count).toBe(2);
      duplicateTokens += 1;
    } else {
      expect(count).toBe(1);
    }
  }
  expect(duplicateTokens).toBe(1);

  // Every recorded transposed lure must be on the board and be a genuine transposition of twinCode.
  const twinSorted = sortedChars(round.twinCode);
  for (const lure of round.transposedLures) {
    expect(lure).not.toBe(round.twinCode);
    expect(sortedChars(lure)).toBe(twinSorted);
    expect(counts.get(lure)).toBe(1);
  }
  for (const lure of round.confusableLures) {
    expect(lure).not.toBe(round.twinCode);
    expect(counts.get(lure)).toBe(1);
  }
}

function runAdaptiveReducerSession(
  seed: string,
  outcome: 'clean' | 'mistake-then-clear' | 'timeout',
): TwinDigitsState {
  let state = createInitialTwinDigitsState();
  state = twinDigitsReducer(state, { type: 'select-difficulty', level: 'adaptive' });
  let now = 1_000;
  state = twinDigitsReducer(state, {
    type: 'start-session',
    sessionId: 'sim-td',
    startedAtMs: now,
    nowMs: now,
    seed,
  });

  const planned = state.config.rounds;
  for (let i = 0; i < planned; i += 1) {
    const round = state.rounds[state.roundIndex];
    expect(round).toBeDefined();
    assertBoardInvariants(round);

    if (outcome === 'timeout') {
      now += round.roundLimitMs;
      state = twinDigitsReducer(state, { type: 'round-timeout', nowMs: now });
    } else {
      const twinA = round.tiles[round.pairIndices[0]];
      const twinB = round.tiles[round.pairIndices[1]];
      const decoy = round.tiles.find((tile) => !tile.isTwin)!;

      if (outcome === 'mistake-then-clear') {
        now += 400;
        state = twinDigitsReducer(state, {
          type: 'tap-tile',
          tileId: twinA.id,
          nowMs: now,
        });
        now += 300;
        state = twinDigitsReducer(state, {
          type: 'tap-tile',
          tileId: decoy.id,
          nowMs: now,
        });
        expect(state.phase).toBe('playing');
      }

      now += 600;
      state = twinDigitsReducer(state, {
        type: 'tap-tile',
        tileId: twinA.id,
        nowMs: now,
      });
      now += 350;
      state = twinDigitsReducer(state, {
        type: 'tap-tile',
        tileId: twinB.id,
        nowMs: now,
      });
    }

    expect(state.phase).toBe('feedback');
    now += 800;
    state = twinDigitsReducer(state, { type: 'advance-round', nowMs: now });
  }

  return state;
}

describe(`${GAME_ID} engine`, () => {
  describe('versions, difficulty configs, and adaptive levels', () => {
    it('exports canonical scoring version and packed version numbers', () => {
      expect(SCORING_VERSION).toBe('1.0.0');
      expect(versionToNumber('1.0.0')).toBeGreaterThan(0);
      expect(versionToNumber(null)).toBe(0);
    });

    it('defines valid finite configs for all 5 difficulty levels', () => {
      expect(difficultyConfigFor('easy').rounds).toBe(8);
      expect(difficultyConfigFor('normal').rounds).toBe(10);
      expect(difficultyConfigFor('hard').rounds).toBe(12);
      expect(difficultyConfigFor('expert').rounds).toBe(12);
      expect(difficultyConfigFor('adaptive').rounds).toBe(10);

      for (const level of ALL_DIFFICULTIES) {
        const cfg = difficultyConfigFor(level);
        expect(cfg.level).toBe(level);
        expect(cfg.challengeRating).toBeGreaterThan(0);
        expect(cfg.challengeRating).toBeLessThanOrEqual(1);
        expect(cfg.maxMistakes).toBeGreaterThanOrEqual(2);
      }
    });

    it('scales all 7 discrete adaptive staircase levels monotonically', () => {
      expect(TWIN_DIGITS_ADAPTIVE_LEVELS).toHaveLength(7);
      expect(TWIN_DIGITS_ADAPTIVE_START_LEVEL).toBe(2);

      expect(TWIN_DIGITS_ADAPTIVE_LEVELS.map((l) => l.cols * l.rows)).toEqual([
        12, 12, 16, 16, 16, 20, 20,
      ]);
      expect(TWIN_DIGITS_ADAPTIVE_LEVELS.map((l) => l.codeFormat)).toEqual([
        'two-digit',
        'two-digit-transposed',
        'two-digit-transposed',
        'three-digit',
        'three-alnum',
        'three-alnum',
        'three-alnum',
      ]);
      expect(TWIN_DIGITS_ADAPTIVE_LEVELS.map((l) => l.roundLimitMs)).toEqual([
        14_000, 13_000, 12_000, 11_000, 10_200, 9_300, 8_500,
      ]);
      expect(TWIN_DIGITS_ADAPTIVE_LEVELS.map((l) => l.challengeRating)).toEqual([
        0.22, 0.34, 0.46, 0.58, 0.7, 0.82, 0.94,
      ]);
    });
  });

  describe('unique duplicate-pair invariants, determinism, and transposed lures', () => {
    it('guarantees strictly 1 duplicate pair per board across all difficulties and seeds', () => {
      for (const level of ALL_DIFFICULTIES) {
        for (const seed of ['td-seed-a', 'td-seed-b', 'td-seed-c']) {
          const session = generateTwinDigitsSession(seed, level);
          expect(session.rounds).toHaveLength(session.config.rounds);
          for (const round of session.rounds) {
            assertBoardInvariants(round);
          }
        }
      }
    });

    it('is strictly deterministic for identical seeds and varies across distinct seeds', () => {
      for (const level of ALL_DIFFICULTIES) {
        const first = generateTwinDigitsSession('det-seed-1', level);
        const second = generateTwinDigitsSession('det-seed-1', level);
        const other = generateTwinDigitsSession('det-seed-2', level);

        expect(first).toEqual(second);
        expect(first.rounds.map((r) => r.tiles.map((t) => t.code).join(','))).not.toEqual(
          other.rounds.map((r) => r.tiles.map((t) => t.code).join(',')),
        );
      }
    });

    it('seeds transposed & confusable lures on upper adaptive tiers 1..6 while keeping uniqueness', () => {
      for (const lvl of TWIN_DIGITS_ADAPTIVE_LEVELS) {
        for (let r = 0; r < 5; r += 1) {
          const round = generateAdaptiveTwinDigitsRound(`tier-check-${r}`, r, lvl.level);
          expect(round.cols).toBe(lvl.cols);
          expect(round.rows).toBe(lvl.rows);
          expect(round.codeFormat).toBe(lvl.codeFormat);
          expect(round.roundLimitMs).toBe(lvl.roundLimitMs);
          assertBoardInvariants(round);

          if (lvl.level >= 1) {
            expect(round.transposedLures.length).toBeGreaterThanOrEqual(
              lvl.transposedLureCount,
            );
          } else {
            expect(round.transposedLures.length).toBe(0);
          }

          if (lvl.codeFormat === 'three-alnum') {
            expect(round.twinCode).toMatch(/^[A-Z][2-9][A-Z]$/);
            expect(round.confusableLures.length).toBeGreaterThanOrEqual(2);
          }
        }
      }
    });
  });

  describe('2-up / 1-down adaptive staircase', () => {
    it('climbs after 2 consecutive clean clears and steps down immediately on mistake or timeout', () => {
      let sc = createTwinDigitsStaircase(TWIN_DIGITS_ADAPTIVE_START_LEVEL);
      expect(sc.level).toBe(2);

      // 1st clean pass -> holds level 2
      sc = stepTwinDigitsAdaptiveStaircase(sc, true, 0);
      expect(sc.level).toBe(2);
      expect(sc.consecutivePasses).toBe(1);

      // 2nd clean pass -> steps up to level 3
      sc = stepTwinDigitsAdaptiveStaircase(sc, true, 0);
      expect(sc.level).toBe(3);
      expect(sc.consecutivePasses).toBe(0);

      // Cleared with a false pair tap -> steps down to level 2
      sc = stepTwinDigitsAdaptiveStaircase(sc, true, 1);
      expect(sc.level).toBe(2);

      // Timeout -> steps down to level 1
      sc = stepTwinDigitsAdaptiveStaircase(sc, false, 0);
      expect(sc.level).toBe(1);

      // Floor and ceiling clamping
      let floorSc = createTwinDigitsStaircase(0);
      floorSc = stepTwinDigitsAdaptiveStaircase(floorSc, false, 0);
      expect(floorSc.level).toBe(0);

      let ceilSc = createTwinDigitsStaircase(TWIN_DIGITS_ADAPTIVE_LEVELS.length - 1);
      ceilSc = stepTwinDigitsAdaptiveStaircase(ceilSc, true, 0);
      ceilSc = stepTwinDigitsAdaptiveStaircase(ceilSc, true, 0);
      expect(ceilSc.level).toBe(TWIN_DIGITS_ADAPTIVE_LEVELS.length - 1);
    });

    it('climbs to 20-tile alphanumeric tiers on clean runs and drops to 12-tile boards on mistakes/timeouts', () => {
      const clean = runAdaptiveReducerSession('adapt-td-42', 'clean');
      const messy = runAdaptiveReducerSession('adapt-td-42', 'mistake-then-clear');
      const timedOut = runAdaptiveReducerSession('adapt-td-42', 'timeout');

      expect(clean.phase).toBe('results');
      // 10 rounds starting at level 2: [2, 2, 3, 3, 4, 4, 5, 5, 6, 6] -> settled level 6
      expect(clean.adaptiveLevelsHistory).toEqual([2, 2, 3, 3, 4, 4, 5, 5, 6, 6]);
      expect(clean.staircase.level).toBe(6);
      expect(clean.rounds[9].tiles).toHaveLength(20);
      expect(clean.rounds[9].codeFormat).toBe('three-alnum');
      expect(clean.config.challengeRating).toBeGreaterThan(0.8);
      expect(clean.stats.meanScanMs).toBeGreaterThan(0);

      const cleanSummary = computeSessionSummary(clean.stats, clean.config);
      expect(cleanSummary.accuracy).toBe(1);
      expect(cleanSummary.normalizedResult).toBeGreaterThan(0.85);

      expect(messy.phase).toBe('results');
      expect(messy.staircase.level).toBe(0);
      expect(messy.stats.falsePairTaps).toBe(10);
      expect(messy.config.challengeRating).toBeLessThan(0.32);

      expect(timedOut.phase).toBe('results');
      expect(timedOut.staircase.level).toBe(0);
      expect(timedOut.config.challengeRating).toBe(
        computeTwinDigitsAdaptiveChallengeRating(0, [2, 1, 0, 0, 0, 0, 0, 0, 0, 0]),
      );
      expect(getTwinDigitsAdaptiveLevel(0).cols * getTwinDigitsAdaptiveLevel(0).rows).toBe(12);
    });
  });

  describe('reducer gameplay mechanics', () => {
    it('supports select/deselect, mismatch flash with recovery, and twin pair clear', () => {
      let state = createInitialTwinDigitsState();
      state = twinDigitsReducer(state, {
        type: 'start-session',
        sessionId: 'sess-1',
        startedAtMs: 0,
        nowMs: 1_000,
        seed: 'tap-mechanics',
      });

      const round = state.rounds[0];
      const twinA = round.tiles[round.pairIndices[0]];
      const twinB = round.tiles[round.pairIndices[1]];
      const decoy = round.tiles.find((tile) => !tile.isTwin)!;

      // Tap 1 selects candidate tile.
      state = twinDigitsReducer(state, {
        type: 'tap-tile',
        tileId: twinA.id,
        nowMs: 1_300,
      });
      expect(state.selectedTileId).toBe(twinA.id);
      expect(state.stats.falsePairTaps).toBe(0);

      // Re-tapping selected tile deselects without penalty.
      state = twinDigitsReducer(state, {
        type: 'tap-tile',
        tileId: twinA.id,
        nowMs: 1_450,
      });
      expect(state.selectedTileId).toBeNull();
      expect(state.stats.falsePairTaps).toBe(0);

      // Select twinA then tap decoy -> crimson mismatch flash, resets selection, allows recovery.
      state = twinDigitsReducer(state, {
        type: 'tap-tile',
        tileId: twinA.id,
        nowMs: 1_600,
      });
      state = twinDigitsReducer(state, {
        type: 'tap-tile',
        tileId: decoy.id,
        nowMs: 1_900,
      });
      expect(state.phase).toBe('playing');
      expect(state.selectedTileId).toBeNull();
      expect(state.mismatchTileIds).toEqual([twinA.id, decoy.id]);
      expect(state.roundMistakes).toBe(1);
      expect(state.stats.falsePairTaps).toBe(1);

      // Clear mismatch flash.
      state = twinDigitsReducer(state, { type: 'clear-mismatch-flash' });
      expect(state.mismatchTileIds).toEqual([]);

      // Recover by tapping both twins -> clears round.
      state = twinDigitsReducer(state, {
        type: 'tap-tile',
        tileId: twinA.id,
        nowMs: 2_300,
      });
      state = twinDigitsReducer(state, {
        type: 'tap-tile',
        tileId: twinB.id,
        nowMs: 2_600,
      });
      expect(state.phase).toBe('feedback');
      expect(state.lastFeedback?.kind).toBe('matched');
      expect(state.matchedTileIds).toEqual([twinA.id, twinB.id]);
      expect(state.stats.roundsCleared).toBe(1);
      expect(state.stats.cleanRounds).toBe(0);
      expect(state.stats.meanScanMs).toBe(1_600);

      const summary = computeSessionSummary(state.stats, state.config);
      expect(summary.accuracy).toBeGreaterThan(0);
      expect(summary.accuracy).toBeLessThan(1);
      expect(summary.pairPrecision).toBe(0.5);
    });

    it('ends the round on reaching maxMistakes and clamps score at zero', () => {
      let state = createInitialTwinDigitsState();
      state = twinDigitsReducer(state, {
        type: 'start-session',
        sessionId: 'sess-max-miss',
        startedAtMs: 0,
        nowMs: 1_000,
        seed: 'miss-cap',
      });

      const round = state.rounds[0];
      const decoys = round.tiles.filter((tile) => !tile.isTwin);
      let now = 1_000;

      for (let m = 0; m < round.maxMistakes; m += 1) {
        now += 200;
        state = twinDigitsReducer(state, {
          type: 'tap-tile',
          tileId: decoys[0].id,
          nowMs: now,
        });
        now += 200;
        state = twinDigitsReducer(state, {
          type: 'tap-tile',
          tileId: decoys[1].id,
          nowMs: now,
        });
      }

      expect(MISMATCH_PENALTY).toBeGreaterThan(0);
      expect(state.phase).toBe('feedback');
      expect(state.lastFeedback?.kind).toBe('max-mistakes');
      expect(state.stats.score).toBe(0);
      expect(state.stats.roundsFailedMistakes).toBe(1);
      expect(state.stats.falsePairTaps).toBe(round.maxMistakes);
    });

    it('freezes round countdown on pause and restores remaining budget on resume', () => {
      let state = createInitialTwinDigitsState();
      state = twinDigitsReducer(state, {
        type: 'start-session',
        sessionId: 'sess-pause',
        startedAtMs: 0,
        nowMs: 1_000,
        seed: 'pause-seed',
      });
      const initialLimit = state.rounds[0].roundLimitMs;

      state = twinDigitsReducer(state, { type: 'pause', nowMs: 4_000 });
      expect(state.paused).toBe(true);
      expect(state.roundRemainingMs).toBe(initialLimit - 3_000);

      // Ticks while paused are ignored.
      const stillPaused = twinDigitsReducer(state, { type: 'tick', nowMs: 60_000 });
      expect(stillPaused).toBe(state);

      // Resume 25s later: deadline shifts forward preserving remaining budget.
      state = twinDigitsReducer(state, { type: 'resume', nowMs: 29_000 });
      expect(state.paused).toBe(false);
      expect(state.roundDeadlineMs).toBe(29_000 + (initialLimit - 3_000));
    });

    it('produces bounded normalized results for force-complete win and lose', () => {
      let state = createInitialTwinDigitsState();
      state = twinDigitsReducer(state, { type: 'select-difficulty', level: 'adaptive' });
      state = twinDigitsReducer(state, {
        type: 'start-session',
        sessionId: 'sess-force',
        startedAtMs: 0,
        nowMs: 1_000,
        seed: 'force-seed',
      });

      const win = twinDigitsReducer(state, { type: 'force-complete', outcome: 'win' });
      expect(win.phase).toBe('results');
      expect(win.forced).toBe(true);
      expect(
        computeSessionSummary(win.stats, win.config, win.forcedNormalized).normalizedResult,
      ).toBe(0.96);

      const lose = twinDigitsReducer(state, { type: 'force-complete', outcome: 'lose' });
      expect(lose.phase).toBe('results');
      expect(lose.forced).toBe(true);
      expect(
        computeSessionSummary(lose.stats, lose.config, lose.forcedNormalized).normalizedResult,
      ).toBe(0.14);
    });
  });
});
