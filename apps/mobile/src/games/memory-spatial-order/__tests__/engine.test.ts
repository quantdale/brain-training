import { describe, expect, it } from '@jest/globals';
import type { DifficultyLevel } from '@/sdk';

import {
  GAME_ID,
  LANTERN_ORDER_ADAPTIVE_LEVELS,
  LANTERN_ORDER_ADAPTIVE_START_LEVEL,
  ROUND_FEEDBACK_MS,
  SCORING_VERSION,
  computeLanternOrderAdaptiveChallengeRating,
  computeRoundClearBonus,
  computeSessionSummary,
  coordKey,
  createEmptyStats,
  createInitialLanternOrderState,
  createLanternOrderStaircase,
  difficultyConfigFor,
  generateAdaptiveLanternOrderRound,
  generateLanternOrderSession,
  getLanternOrderAdaptiveLevel,
  lanternOrderReducer,
  stepLanternOrderStaircase,
  type LanternOrderRound,
  type LanternOrderState,
} from '../engine';
import { versionToNumber } from '../versions';

const ALL_DIFFICULTIES: readonly DifficultyLevel[] = [
  'easy',
  'normal',
  'hard',
  'expert',
  'adaptive',
];

function assertRoundInvariants(round: LanternOrderRound) {
  expect(round.grid.length).toBe(round.gridSize);
  for (const row of round.grid) {
    expect(row.length).toBe(round.gridSize);
  }
  expect(round.lanterns.length).toBe(round.lanternCount);

  const seenCoords = new Set<string>();
  const seenOrders = new Set<number>();
  for (let i = 0; i < round.lanterns.length; i += 1) {
    const item = round.lanterns[i];
    expect(item.order).toBe(i + 1);
    expect(item.row).toBeGreaterThanOrEqual(0);
    expect(item.row).toBeLessThan(round.gridSize);
    expect(item.col).toBeGreaterThanOrEqual(0);
    expect(item.col).toBeLessThan(round.gridSize);
    expect(round.grid[item.row][item.col]).toBe(item.order);
    seenCoords.add(coordKey(item.row, item.col));
    seenOrders.add(item.order);
  }

  // Strictly distinct cell coordinates and exact 1..lanternCount orderings.
  expect(seenCoords.size).toBe(round.lanternCount);
  expect(seenOrders.size).toBe(round.lanternCount);

  let nonNullCells = 0;
  for (const row of round.grid) {
    for (const cell of row) {
      if (cell !== null) nonNullCells += 1;
    }
  }
  expect(nonNullCells).toBe(round.lanternCount);
}

function runAdaptiveReducerSession(
  seed: string,
  mode: 'perfect' | 'miss',
): LanternOrderState {
  let state = createInitialLanternOrderState();
  state = lanternOrderReducer(state, { type: 'select-difficulty', level: 'adaptive' });
  let now = 1_000;
  state = lanternOrderReducer(state, {
    type: 'start-session',
    sessionId: 'sim-adaptive',
    startedAtMs: now,
    nowMs: now,
    seed,
  });

  const plannedRounds = state.config.rounds;
  for (let r = 0; r < plannedRounds; r += 1) {
    expect(state.phase).toBe('study');
    const round = state.rounds[state.roundIndex];
    expect(round).toBeDefined();
    assertRoundInvariants(round);

    now += 400;
    state = lanternOrderReducer(state, { type: 'end-study', nowMs: now });
    expect(state.phase).toBe('recall');

    if (mode === 'perfect') {
      for (const lantern of round.lanterns) {
        now += 250;
        state = lanternOrderReducer(state, {
          type: 'tap-cell',
          row: lantern.row,
          col: lantern.col,
          nowMs: now,
        });
      }
      expect(state.phase).toBe('feedback');
      expect(state.lastRoundOutcome?.perfect).toBe(true);
      expect(state.lastRoundOutcome?.recalledCount).toBe(round.lanternCount);
    } else {
      // Tap lantern #1 right, then deliberately tap #3 (wrong) to record partial recall & miss.
      const first = round.lanterns[0];
      const third = round.lanterns[2];
      now += 220;
      state = lanternOrderReducer(state, {
        type: 'tap-cell',
        row: first.row,
        col: first.col,
        nowMs: now,
      });
      now += 220;
      state = lanternOrderReducer(state, {
        type: 'tap-cell',
        row: third.row,
        col: third.col,
        nowMs: now,
      });
      expect(state.phase).toBe('feedback');
      expect(state.lastRoundOutcome?.perfect).toBe(false);
      expect(state.lastRoundOutcome?.recalledCount).toBe(1);
      expect(state.lastRoundOutcome?.missedOrder).toBe(2);
    }

    now += ROUND_FEEDBACK_MS + 50;
    state = lanternOrderReducer(state, { type: 'advance-round', nowMs: now });
  }

  return state;
}

describe(`${GAME_ID} engine`, () => {
  describe('versions and all 5 difficulty profiles', () => {
    it('exports canonical version metadata and covers all 5 DifficultyLevels', () => {
      expect(SCORING_VERSION).toBe('1.0.0');
      expect(versionToNumber('1.0.0')).toBeGreaterThan(0);

      for (const level of ALL_DIFFICULTIES) {
        const cfg = difficultyConfigFor(level);
        expect(cfg.level).toBe(level);
        expect(cfg.gridSize).toBeGreaterThanOrEqual(4);
        expect(cfg.lanternCount).toBeGreaterThanOrEqual(4);
        expect(cfg.studyMs).toBeGreaterThanOrEqual(1600);
        expect(cfg.challengeRating).toBeGreaterThan(0);
        expect(cfg.challengeRating).toBeLessThanOrEqual(1);
      }

      expect(difficultyConfigFor('easy').rounds).toBe(6);
      expect(difficultyConfigFor('normal').rounds).toBe(8);
      expect(difficultyConfigFor('hard').rounds).toBe(9);
      expect(difficultyConfigFor('expert').rounds).toBe(10);
      expect(difficultyConfigFor('adaptive').rounds).toBe(8);
    });
  });

  describe('deterministic generation and distinct cell coordinates', () => {
    it('generates identical layouts for identical (seed, level) and distinct cells for all 5 difficulties', () => {
      for (const level of ALL_DIFFICULTIES) {
        const first = generateLanternOrderSession('courtyard-seed-1', level);
        const second = generateLanternOrderSession('courtyard-seed-1', level);
        const other = generateLanternOrderSession('courtyard-seed-2', level);

        expect(first).toEqual(second);
        expect(first.rounds.length).toBe(first.config.rounds);
        for (const round of first.rounds) {
          assertRoundInvariants(round);
        }

        const firstSig = first.rounds.map((r) => JSON.stringify(r.lanterns)).join('|');
        const otherSig = other.rounds.map((r) => JSON.stringify(r.lanterns)).join('|');
        expect(firstSig).not.toEqual(otherSig);
      }
    });

    it('covers all 7 adaptive tiers (counts 4..9, 4x4 on 0..4, 5x5 on 5..6, studyMs 3400..1700, challengeRating 0.22..0.94)', () => {
      expect(LANTERN_ORDER_ADAPTIVE_LEVELS.length).toBe(7);
      expect(LANTERN_ORDER_ADAPTIVE_START_LEVEL).toBe(2);
      expect(LANTERN_ORDER_ADAPTIVE_LEVELS.map((l) => l.lanternCount)).toEqual([
        4, 4, 5, 6, 7, 8, 9,
      ]);
      expect(LANTERN_ORDER_ADAPTIVE_LEVELS.map((l) => l.gridSize)).toEqual([
        4, 4, 4, 4, 4, 5, 5,
      ]);
      expect(LANTERN_ORDER_ADAPTIVE_LEVELS[0].studyMs).toBe(3400);
      expect(LANTERN_ORDER_ADAPTIVE_LEVELS[6].studyMs).toBe(1700);
      expect(LANTERN_ORDER_ADAPTIVE_LEVELS[0].challengeRating).toBe(0.22);
      expect(LANTERN_ORDER_ADAPTIVE_LEVELS[6].challengeRating).toBe(0.94);

      for (let lvl = 0; lvl < LANTERN_ORDER_ADAPTIVE_LEVELS.length; lvl += 1) {
        const expected = getLanternOrderAdaptiveLevel(lvl);
        for (let s = 0; s < 8; s += 1) {
          const round = generateAdaptiveLanternOrderRound(`tier-seed-${s}`, s, lvl);
          expect(round.gridSize).toBe(expected.gridSize);
          expect(round.lanternCount).toBe(expected.lanternCount);
          expect(round.studyMs).toBe(expected.studyMs);
          assertRoundInvariants(round);
        }
      }
    });
  });

  describe('7-tier 2-up / 1-down adaptive staircase and live challengeRating', () => {
    it('steps up after 2 consecutive perfect rounds, steps down immediately on miss, and clamps [0..6]', () => {
      let sc = createLanternOrderStaircase(LANTERN_ORDER_ADAPTIVE_START_LEVEL);
      expect(sc.level).toBe(2);

      sc = stepLanternOrderStaircase(sc, true);
      expect(sc.level).toBe(2);
      expect(sc.consecutivePasses).toBe(1);

      sc = stepLanternOrderStaircase(sc, true);
      expect(sc.level).toBe(3);
      expect(sc.consecutivePasses).toBe(0);

      sc = stepLanternOrderStaircase(sc, false);
      expect(sc.level).toBe(2);

      let top = createLanternOrderStaircase(6);
      top = stepLanternOrderStaircase(stepLanternOrderStaircase(top, true), true);
      expect(top.level).toBe(6);

      let bottom = createLanternOrderStaircase(0);
      bottom = stepLanternOrderStaircase(bottom, false);
      expect(bottom.level).toBe(0);
    });

    it('climbs into 5x5 grids on perfect sessions and drops to tier 0 on misses with distinct challengeRatings', () => {
      const high = runAdaptiveReducerSession('order-adapt-9', 'perfect');
      const low = runAdaptiveReducerSession('order-adapt-9', 'miss');

      expect(high.phase).toBe('results');
      expect(low.phase).toBe('results');

      // 8 perfect rounds from level 2: 2, 2 -> 3, 3 -> 4, 4 -> 5, 5 -> settled 6
      expect(high.staircase.level).toBe(6);
      expect(high.adaptiveLevelsHistory).toEqual([2, 2, 3, 3, 4, 4, 5, 5]);
      expect(high.rounds[6].gridSize).toBe(5);
      expect(high.rounds[6].lanternCount).toBe(8);
      expect(high.stats.perfectRounds).toBe(8);
      expect(high.stats.highestSpan).toBe(8);

      // 8 missed rounds from level 2: 2 -> 1 -> 0 -> 0 -> 0 -> 0 -> 0 -> 0 -> settled 0
      expect(low.staircase.level).toBe(0);
      expect(low.adaptiveLevelsHistory).toEqual([2, 1, 0, 0, 0, 0, 0, 0]);
      expect(low.rounds[2].gridSize).toBe(4);
      expect(low.rounds[2].lanternCount).toBe(4);
      expect(low.stats.perfectRounds).toBe(0);
      expect(low.stats.highestSpan).toBe(1);

      expect(high.config.challengeRating).toBeGreaterThan(0.8);
      expect(high.config.challengeRating).toBeLessThanOrEqual(0.94);
      expect(low.config.challengeRating).toBeGreaterThanOrEqual(0.22);
      expect(low.config.challengeRating).toBeLessThan(0.3);
      expect(high.config.challengeRating).toBeGreaterThan(low.config.challengeRating);

      expect(computeLanternOrderAdaptiveChallengeRating(6, [2, 3, 4, 5, 6])).toBeGreaterThan(0.8);
      expect(computeLanternOrderAdaptiveChallengeRating(0, [2, 1, 0, 0])).toBeLessThan(0.32);
    });
  });

  describe('reducer pause/resume, partial recall, no-ops, and bounded summary', () => {
    it('ignores empty cells and already-collected lanterns, records partial recall cleanly on miss', () => {
      let state = createInitialLanternOrderState();
      state = lanternOrderReducer(state, {
        type: 'start-session',
        sessionId: 'partial-1',
        startedAtMs: 1_000,
        nowMs: 1_000,
        seed: 'partial-seed',
      });
      state = lanternOrderReducer(state, { type: 'end-study', nowMs: 1_500 });
      const round = state.rounds[0];

      // Find an empty cell and verify tapping it is a strict no-op.
      let emptyCell: { row: number; col: number } | null = null;
      for (let r = 0; r < round.gridSize && !emptyCell; r += 1) {
        for (let c = 0; c < round.gridSize && !emptyCell; c += 1) {
          if (round.grid[r][c] === null) {
            emptyCell = { row: r, col: c };
          }
        }
      }
      expect(emptyCell).not.toBeNull();
      const afterEmpty = lanternOrderReducer(state, {
        type: 'tap-cell',
        row: emptyCell!.row,
        col: emptyCell!.col,
        nowMs: 1_700,
      });
      expect(afterEmpty).toBe(state);

      // Tap #1 and #2 correctly.
      const l1 = round.lanterns[0];
      const l2 = round.lanterns[1];
      const l4 = round.lanterns[3];

      state = lanternOrderReducer(state, { type: 'tap-cell', row: l1.row, col: l1.col, nowMs: 1_800 });
      expect(state.nextExpected).toBe(2);
      expect(state.collectedOrders).toEqual([1]);

      // Re-tapping #1 is ignored.
      const repeat = lanternOrderReducer(state, {
        type: 'tap-cell',
        row: l1.row,
        col: l1.col,
        nowMs: 1_900,
      });
      expect(repeat).toBe(state);

      state = lanternOrderReducer(state, { type: 'tap-cell', row: l2.row, col: l2.col, nowMs: 2_200 });
      expect(state.nextExpected).toBe(3);
      expect(state.collectedOrders).toEqual([1, 2]);

      // Tap #4 instead of #3 -> ends round cleanly with 2/5 partial credit and missedOrder = 3.
      state = lanternOrderReducer(state, { type: 'tap-cell', row: l4.row, col: l4.col, nowMs: 2_600 });
      expect(state.phase).toBe('feedback');
      expect(state.missedOrder).toBe(3);
      expect(state.wrongCoord).toEqual({ row: l4.row, col: l4.col });
      expect(state.lastRoundOutcome?.perfect).toBe(false);
      expect(state.lastRoundOutcome?.recalledCount).toBe(2);
      expect(state.stats.highestSpan).toBe(2);
      expect(state.stats.perfectRounds).toBe(0);
      expect(state.stats.totalCorrectTaps).toBe(2);
      expect(state.stats.totalPossibleTaps).toBe(round.lanternCount);

      const summary = computeSessionSummary(state.stats);
      expect(summary.accuracy).toBeCloseTo(2 / round.lanternCount, 6);
      expect(summary.meanTapMs).toBe(Math.round((300 + 400 + 400) / 3));
      expect(summary.normalizedResult).toBeGreaterThan(0);
      expect(summary.normalizedResult).toBeLessThan(1);
    });

    it('preserves remaining study time and inter-tap recall time across pause/resume', () => {
      let state = createInitialLanternOrderState();
      state = lanternOrderReducer(state, {
        type: 'start-session',
        sessionId: 'pause-1',
        startedAtMs: 1_000,
        nowMs: 1_000,
        seed: 'pause-seed',
      });
      const studyLimit = state.rounds[0].studyMs;

      state = lanternOrderReducer(state, { type: 'tick-study', nowMs: 1_400 });
      expect(state.studyRemainingMs).toBe(studyLimit - 400);

      state = lanternOrderReducer(state, { type: 'pause', nowMs: 1_700 });
      expect(state.paused).toBe(true);
      expect(state.studyRemainingMs).toBe(studyLimit - 700);

      // Actions while paused are ignored.
      expect(lanternOrderReducer(state, { type: 'end-study', nowMs: 5_000 })).toBe(state);

      state = lanternOrderReducer(state, { type: 'resume', nowMs: 11_700 });
      expect(state.paused).toBe(false);
      expect(state.studyDeadlineMs).toBe(11_700 + studyLimit - 700);

      state = lanternOrderReducer(state, { type: 'end-study', nowMs: 12_000 });
      expect(state.phase).toBe('recall');

      state = lanternOrderReducer(state, { type: 'pause', nowMs: 12_350 });
      expect(state.tapElapsedBeforePauseMs).toBe(350);

      state = lanternOrderReducer(state, { type: 'resume', nowMs: 22_350 });
      expect(state.lastTapAtMs).toBe(22_000);

      const l1 = state.rounds[0].lanterns[0];
      state = lanternOrderReducer(state, {
        type: 'tap-cell',
        row: l1.row,
        col: l1.col,
        nowMs: 22_500,
      });
      // Pause duration (10s) was excluded: 350ms before pause + 150ms after resume = 500ms.
      expect(state.stats.tapTimesMs).toEqual([500]);
    });

    it('handles force-complete win/lose and clamps summary metrics to [0, 1]', () => {
      expect(computeRoundClearBonus(5, 1)).toBe(90 + 120);
      expect(computeRoundClearBonus(6, 3)).toBe(90 + 144 + 40);

      let winState = createInitialLanternOrderState();
      winState = lanternOrderReducer(winState, {
        type: 'start-session',
        sessionId: 'fw',
        startedAtMs: 100,
        nowMs: 100,
        seed: 'fw-seed',
      });
      winState = lanternOrderReducer(winState, { type: 'force-complete', outcome: 'win' });
      expect(winState.phase).toBe('results');
      expect(winState.forced).toBe(true);
      expect(winState.stats.perfectRounds).toBe(winState.config.rounds);
      expect(winState.stats.highestSpan).toBeGreaterThanOrEqual(7);

      const cases = [
        computeSessionSummary(createEmptyStats()),
        computeSessionSummary({
          ...createEmptyStats(),
          roundsPlayed: 8,
          perfectRounds: 8,
          highestSpan: 8,
          totalCorrectTaps: 40,
          totalPossibleTaps: 40,
          tapTimesMs: [400, 500, 600],
        }),
        computeSessionSummary(createEmptyStats(), 1.9),
        computeSessionSummary(createEmptyStats(), -0.4),
      ];

      for (const s of cases) {
        expect(Number.isFinite(s.accuracy)).toBe(true);
        expect(s.accuracy).toBeGreaterThanOrEqual(0);
        expect(s.accuracy).toBeLessThanOrEqual(1);
        expect(Number.isFinite(s.normalizedResult)).toBe(true);
        expect(s.normalizedResult).toBeGreaterThanOrEqual(0);
        expect(s.normalizedResult).toBeLessThanOrEqual(1);
      }
      expect(cases[0].normalizedResult).toBe(0);
      expect(cases[1].normalizedResult).toBeCloseTo(1, 10);
      expect(cases[1].meanTapMs).toBe(500);
      expect(cases[2].normalizedResult).toBe(1);
      expect(cases[3].normalizedResult).toBe(0);
    });
  });
});
