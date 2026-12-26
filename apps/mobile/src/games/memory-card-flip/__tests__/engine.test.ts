import { describe, expect, it } from '@jest/globals';
import type { DifficultyLevel } from '@/sdk';

import {
  BOARD_PASS_EFFICIENCY_THRESHOLD,
  GAME_ID,
  LANTERN_ADAPTIVE_LEVELS,
  LANTERN_ADAPTIVE_START_LEVEL,
  LANTERN_SYMBOLS,
  SCORING_VERSION,
  computeBoardClearBonus,
  computeLanternAdaptiveChallengeRating,
  computeMatchPoints,
  computeSessionSummary,
  createEmptyStats,
  createInitialLanternPairsState,
  createLanternStaircase,
  didBoardPassAdaptive,
  difficultyConfigFor,
  generateAdaptiveLanternBoard,
  generateLanternSession,
  getLanternAdaptiveLevel,
  getLanternSymbolMeta,
  lanternPairsReducer,
  stepLanternAdaptiveStaircase,
  type LanternBoard,
  type LanternPairsState,
} from '../engine';
import { versionToNumber } from '../versions';

const ALL_DIFFICULTIES: readonly DifficultyLevel[] = [
  'easy',
  'normal',
  'hard',
  'expert',
  'adaptive',
];

function assertBoardInvariants(board: LanternBoard) {
  expect(board.cols * board.rows).toBe(board.pairs * 2);
  expect(board.cards.length).toBe(board.pairs * 2);
  expect(board.previewMs).toBeGreaterThanOrEqual(1000);
  expect(board.timeLimitMs).toBeGreaterThanOrEqual(30000);

  const counts = new Map<string, number>();
  for (let i = 0; i < board.cards.length; i += 1) {
    const card = board.cards[i];
    expect(card.index).toBe(i);
    expect(card.matched).toBe(false);
    counts.set(card.symbolId, (counts.get(card.symbolId) ?? 0) + 1);
  }
  expect(counts.size).toBe(board.pairs);
  for (const [, count] of counts) {
    expect(count).toBe(2);
  }
}

/** Find matching pairs as `[idxA, idxB]` tuples for deterministic solver runs. */
function pairIndicesForBoard(board: LanternBoard): [number, number][] {
  const bySymbol = new Map<string, number[]>();
  for (const card of board.cards) {
    const list = bySymbol.get(card.symbolId) ?? [];
    list.push(card.index);
    bySymbol.set(card.symbolId, list);
  }
  return Array.from(bySymbol.values()).map(([a, b]) => [a, b]);
}

function runAdaptiveReducerSession(
  seed: string,
  mode: 'flawless' | 'timeout',
): LanternPairsState {
  let state = createInitialLanternPairsState();
  state = lanternPairsReducer(state, { type: 'select-difficulty', level: 'adaptive' });
  let now = 1_000;
  state = lanternPairsReducer(state, {
    type: 'start-session',
    sessionId: 'sim-adaptive',
    startedAtMs: now,
    nowMs: now,
    seed,
  });

  const plannedBoards = state.config.boards;
  for (let b = 0; b < plannedBoards; b += 1) {
    expect(state.phase).toBe('preview');
    const board = state.boards[state.boardIndex];
    expect(board).toBeDefined();
    assertBoardInvariants(board);

    now += 500;
    state = lanternPairsReducer(state, { type: 'end-preview', nowMs: now });
    expect(state.phase).toBe('playing');

    if (mode === 'flawless') {
      const pairs = pairIndicesForBoard(board);
      for (const [a, c] of pairs) {
        now += 300;
        state = lanternPairsReducer(state, { type: 'flip-card', cardIndex: a, nowMs: now });
        now += 250;
        state = lanternPairsReducer(state, { type: 'flip-card', cardIndex: c, nowMs: now });
      }
      expect(state.phase).toBe('board-complete');
      expect(state.lastBoardOutcome?.cleared).toBe(true);
      expect(state.lastBoardOutcome?.passedAdaptive).toBe(true);
    } else {
      now += board.timeLimitMs + 100;
      state = lanternPairsReducer(state, { type: 'board-timeout', nowMs: now });
      expect(state.phase).toBe('board-complete');
      expect(state.lastBoardOutcome?.timedOut).toBe(true);
      expect(state.lastBoardOutcome?.passedAdaptive).toBe(false);
    }

    now += 950;
    state = lanternPairsReducer(state, { type: 'advance-board', nowMs: now });
  }

  return state;
}

describe(`${GAME_ID} engine`, () => {
  describe('versions, symbols, and difficulty profiles', () => {
    it('exports canonical version metadata and 10 distinct symbols', () => {
      expect(SCORING_VERSION).toBe('1.0.0');
      expect(versionToNumber('1.0.0')).toBeGreaterThan(0);
      expect(LANTERN_SYMBOLS.length).toBe(10);

      const ids = new Set(LANTERN_SYMBOLS.map((s) => s.id));
      const labels = new Set(LANTERN_SYMBOLS.map((s) => s.label));
      expect(ids.size).toBe(10);
      expect(labels.size).toBe(10);

      for (const sym of LANTERN_SYMBOLS) {
        expect(getLanternSymbolMeta(sym.id)).toEqual(sym);
      }
    });

    it('defines valid finite configs for all 5 difficulty profiles', () => {
      for (const level of ALL_DIFFICULTIES) {
        const cfg = difficultyConfigFor(level);
        expect(cfg.level).toBe(level);
        expect(cfg.boards).toBeGreaterThanOrEqual(3);
        expect(cfg.cols * cfg.rows).toBe(cfg.pairs * 2);
        expect(cfg.previewMs).toBeGreaterThanOrEqual(1200);
        expect(cfg.timeLimitMs).toBeGreaterThanOrEqual(35000);
        expect(cfg.challengeRating).toBeGreaterThan(0);
        expect(cfg.challengeRating).toBeLessThanOrEqual(1);
      }

      expect(difficultyConfigFor('easy').boards).toBe(3);
      expect(difficultyConfigFor('normal').boards).toBe(3);
      expect(difficultyConfigFor('hard').boards).toBe(4);
      expect(difficultyConfigFor('expert').boards).toBe(4);
      expect(difficultyConfigFor('adaptive').boards).toBe(4);
    });
  });

  describe('deterministic seeded board generation', () => {
    it('generates identical boards for identical (seed, level) and exact pairs on every board', () => {
      for (const level of ALL_DIFFICULTIES) {
        const first = generateLanternSession('courtyard-seed-1', level);
        const second = generateLanternSession('courtyard-seed-1', level);
        const other = generateLanternSession('courtyard-seed-2', level);

        expect(first).toEqual(second);
        expect(first.boards.length).toBe(first.config.boards);
        for (const board of first.boards) {
          assertBoardInvariants(board);
        }

        const firstLayout = first.boards.map((b) => b.cards.map((c) => c.symbolId).join(','));
        const otherLayout = other.boards.map((b) => b.cards.map((c) => c.symbolId).join(','));
        expect(firstLayout).not.toEqual(otherLayout);
      }
    });

    it('generates valid boards across all 6 adaptive levels', () => {
      for (let lvl = 0; lvl < LANTERN_ADAPTIVE_LEVELS.length; lvl += 1) {
        const expected = getLanternAdaptiveLevel(lvl);
        const board = generateAdaptiveLanternBoard('adapt-grid', lvl, lvl);
        expect(board.cols).toBe(expected.cols);
        expect(board.rows).toBe(expected.rows);
        expect(board.pairs).toBe(expected.pairs);
        expect(board.previewMs).toBe(expected.previewMs);
        expect(board.timeLimitMs).toBe(expected.timeLimitMs);
        assertBoardInvariants(board);
      }
    });
  });

  describe('2-up / 1-down adaptive staircase and dynamic challengeRating', () => {
    it('gates board pass on pre-timeout clear and move efficiency >= 0.55', () => {
      expect(BOARD_PASS_EFFICIENCY_THRESHOLD).toBe(0.55);
      // 8 / 14 = 0.571 >= 0.55 -> pass
      expect(didBoardPassAdaptive(8, 8, 14, false)).toBe(true);
      // 8 / 15 = 0.533 < 0.55 -> fail
      expect(didBoardPassAdaptive(8, 8, 15, false)).toBe(false);
      // Timeout always fails even if pairs matched
      expect(didBoardPassAdaptive(8, 8, 8, true)).toBe(false);
      // Partial match fails
      expect(didBoardPassAdaptive(8, 7, 7, false)).toBe(false);
    });

    it('steps up after 2 consecutive passes and steps down immediately on failure with boundary clamps', () => {
      let sc = createLanternStaircase(LANTERN_ADAPTIVE_START_LEVEL);
      expect(sc.level).toBe(2);

      sc = stepLanternAdaptiveStaircase(sc, true);
      expect(sc.level).toBe(2);
      expect(sc.consecutivePasses).toBe(1);

      sc = stepLanternAdaptiveStaircase(sc, true);
      expect(sc.level).toBe(3);
      expect(sc.consecutivePasses).toBe(0);

      sc = stepLanternAdaptiveStaircase(sc, false);
      expect(sc.level).toBe(2);

      // Clamp at ceiling (5) and floor (0).
      let top = createLanternStaircase(5);
      top = stepLanternAdaptiveStaircase(stepLanternAdaptiveStaircase(top, true), true);
      expect(top.level).toBe(5);

      let bottom = createLanternStaircase(0);
      bottom = stepLanternAdaptiveStaircase(bottom, false);
      expect(bottom.level).toBe(0);
    });

    it('ramps up on flawless Adaptive runs and steps down on timeouts with distinct dynamic challengeRatings', () => {
      const high = runAdaptiveReducerSession('lantern-adapt-9', 'flawless');
      const low = runAdaptiveReducerSession('lantern-adapt-9', 'timeout');

      expect(high.phase).toBe('results');
      expect(low.phase).toBe('results');

      // 4 passing boards in 2-up/1-down from level 2: 2 -> 2 -> 3 -> 3 -> settled 4
      expect(high.staircase.level).toBe(4);
      expect(high.adaptiveLevelsHistory).toEqual([2, 2, 3, 3]);
      // 4 failing boards from level 2: 2 -> 1 -> 0 -> 0 -> settled 0
      expect(low.staircase.level).toBe(0);
      expect(low.adaptiveLevelsHistory).toEqual([2, 1, 0, 0]);
      // Down-stepped boards genuinely shrank to 3×4 (6 pairs)
      expect(low.boards[1].pairs).toBe(6);
      expect(low.boards[1].cols).toBe(3);

      expect(high.config.challengeRating).toBeGreaterThan(0.7);
      expect(high.config.challengeRating).toBeLessThanOrEqual(1);
      expect(low.config.challengeRating).toBeGreaterThanOrEqual(0.18);
      expect(low.config.challengeRating).toBeLessThan(0.3);
      expect(high.config.challengeRating).toBeGreaterThan(low.config.challengeRating);

      expect(computeLanternAdaptiveChallengeRating(5, [2, 3, 4, 5])).toBeGreaterThan(0.85);
      expect(computeLanternAdaptiveChallengeRating(0, [2, 1, 0, 0])).toBeLessThan(0.3);
    });
  });

  describe('mismatch handling, pause safety, and scoring bounds', () => {
    it('handles mismatch reveal, resets combo, and resumes play after resolve-mismatch', () => {
      let state = createInitialLanternPairsState();
      state = lanternPairsReducer(state, {
        type: 'start-session',
        sessionId: 'mm-1',
        startedAtMs: 0,
        nowMs: 0,
        seed: 'mismatch-seed',
      });
      state = lanternPairsReducer(state, { type: 'end-preview', nowMs: 1_000 });
      const cards = state.cards;
      const first = cards[0];
      const different = cards.find((c) => c.symbolId !== first.symbolId)!;

      state = lanternPairsReducer(state, { type: 'flip-card', cardIndex: first.index, nowMs: 1_200 });
      expect(state.phase).toBe('playing');
      expect(state.revealedIndices).toEqual([first.index]);

      state = lanternPairsReducer(state, {
        type: 'flip-card',
        cardIndex: different.index,
        nowMs: 1_500,
      });
      expect(state.phase).toBe('mismatch');
      expect(state.revealedIndices).toEqual([first.index, different.index]);
      expect(state.boardFlips).toBe(1);
      expect(state.boardMismatches).toBe(1);
      expect(state.stats.combo).toBe(0);

      // Additional taps during mismatch are ignored.
      const unchanged = lanternPairsReducer(state, { type: 'flip-card', cardIndex: 2, nowMs: 1_600 });
      expect(unchanged).toBe(state);

      state = lanternPairsReducer(state, { type: 'resolve-mismatch', nowMs: 2_050 });
      expect(state.phase).toBe('playing');
      expect(state.revealedIndices).toEqual([]);
    });

    it('preserves remaining preview and play timers across pause/resume', () => {
      let state = createInitialLanternPairsState();
      state = lanternPairsReducer(state, {
        type: 'start-session',
        sessionId: 'pause-1',
        startedAtMs: 1_000,
        nowMs: 1_000,
        seed: 'pause-seed',
      });
      const previewLimit = state.boards[0].previewMs;
      state = lanternPairsReducer(state, { type: 'pause', nowMs: 1_500 });
      expect(state.paused).toBe(true);
      expect(state.previewRemainingMs).toBe(previewLimit - 500);

      // Resume 10 seconds later — preview remaining is unchanged.
      state = lanternPairsReducer(state, { type: 'resume', nowMs: 11_500 });
      expect(state.paused).toBe(false);
      expect(state.previewDeadlineMs).toBe(11_500 + previewLimit - 500);

      // Transition to playing and verify play timer pause preservation.
      state = lanternPairsReducer(state, { type: 'end-preview', nowMs: 12_000 });
      const playLimit = state.boards[0].timeLimitMs;
      state = lanternPairsReducer(state, { type: 'pause', nowMs: 14_000 });
      expect(state.boardRemainingMs).toBe(playLimit - 2_000);

      state = lanternPairsReducer(state, { type: 'resume', nowMs: 24_000 });
      expect(state.boardDeadlineMs).toBe(24_000 + playLimit - 2_000);
    });

    it('awards combo match points, clear bonuses, and keeps normalizedResult strictly within [0, 1]', () => {
      expect(computeMatchPoints(1)).toBe(100);
      expect(computeMatchPoints(3)).toBe(150);
      expect(computeBoardClearBonus(25000, 50000, 1)).toBe(195);

      const cases = [
        computeSessionSummary(createEmptyStats()),
        computeSessionSummary({
          ...createEmptyStats(),
          boardsPlayed: 3,
          boardsCleared: 3,
          totalPairs: 24,
          totalMatchedPairs: 24,
          totalFlips: 24,
          bestCombo: 8,
          boardClearTimesMs: [12000, 14000, 16000],
        }),
        computeSessionSummary(createEmptyStats(), 1.8),
        computeSessionSummary(createEmptyStats(), -0.4),
      ];

      for (const summary of cases) {
        expect(Number.isFinite(summary.normalizedResult)).toBe(true);
        expect(summary.normalizedResult).toBeGreaterThanOrEqual(0);
        expect(summary.normalizedResult).toBeLessThanOrEqual(1);
      }
      expect(cases[0].normalizedResult).toBe(0);
      expect(cases[1].normalizedResult).toBeCloseTo(1, 10);
      expect(cases[1].meanClearTimeMs).toBe(14000);
      expect(cases[2].normalizedResult).toBe(1);
      expect(cases[3].normalizedResult).toBe(0);
    });
  });
});
