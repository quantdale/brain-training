/**
 * Colocated engine tests for Prism Sort (`flexibility-must-sort`).
 *
 * Covers:
 * - Deterministic deck generation and cross-rule switch invariants
 * - 3-up / 1-down dynamic adaptive staircase & challenge rating calibration
 * - Per-card timeout guardrail (records timeout + miss, drops adaptive level)
 * - `switchCostMs` telemetry (`meanSwitchRT - meanStayRT`, computed strictly on
 *   correct post-opener trials only; wrong answers and timeouts excluded)
 */
import { describe, expect, it } from '@jest/globals';

import {
  PRISM_ADAPTIVE_LEVELS,
  PRISM_ADAPTIVE_START_LEVEL,
  computePrismAdaptiveChallengeRating,
  computeSessionSummary,
  computeSwitchCostMs,
  createInitialPrismSortState,
  generatePrismDeck,
  getDifficultyConfig,
  prismSortReducer,
  stepPrismAdaptiveStaircase,
  type PrismSortState,
  type SanctuarySide,
} from '../engine';

function start(difficulty: 'easy' | 'normal' | 'hard' | 'expert' | 'adaptive', seed = 'prism-seed'): PrismSortState {
  return prismSortReducer(createInitialPrismSortState(difficulty), {
    type: 'start-session',
    sessionId: 'sess-1',
    seed,
    startedAtMs: 1_000,
    difficulty,
  });
}

function oppositeSide(side: SanctuarySide): SanctuarySide {
  return side === 'left' ? 'right' : 'left';
}

describe('Prism Sort engine — deterministic deck generation', () => {
  it('generates identical decks for the same (seed, difficulty) and enforces rule flips', () => {
    const a = generatePrismDeck('det-seed', 'hard');
    const b = generatePrismDeck('det-seed', 'hard');
    expect(a).toEqual(b);
    expect(a).toHaveLength(getDifficultyConfig('hard').totalCards);

    const flips = a.filter((c) => c.ruleJustFlipped);
    expect(flips.length).toBeGreaterThan(0);
    for (const flip of flips) {
      expect(flip.index).toBeGreaterThan(0);
      expect(flip.previousRule).not.toBeNull();
      expect(flip.previousRule).not.toBe(flip.rule);
    }
  });
});

describe('Prism Sort engine — adaptive staircase', () => {
  it('steps up 1 level after 3 consecutive correct answers and drops 1 level on any error', () => {
    let lvl = PRISM_ADAPTIVE_START_LEVEL;
    let run = 0;

    ({ nextLevel: lvl, nextCorrectRun: run } = stepPrismAdaptiveStaircase(lvl, run, true));
    expect(lvl).toBe(PRISM_ADAPTIVE_START_LEVEL);
    expect(run).toBe(1);

    ({ nextLevel: lvl, nextCorrectRun: run } = stepPrismAdaptiveStaircase(lvl, run, true));
    expect(lvl).toBe(PRISM_ADAPTIVE_START_LEVEL);
    expect(run).toBe(2);

    ({ nextLevel: lvl, nextCorrectRun: run } = stepPrismAdaptiveStaircase(lvl, run, true));
    expect(lvl).toBe(PRISM_ADAPTIVE_START_LEVEL + 1);
    expect(run).toBe(0);

    // Miss resets streak run and steps down immediately
    ({ nextLevel: lvl, nextCorrectRun: run } = stepPrismAdaptiveStaircase(lvl, 2, false));
    expect(lvl).toBe(PRISM_ADAPTIVE_START_LEVEL);
    expect(run).toBe(0);
  });

  it('clamps adaptive staircase within [0, maxLevel] and scales challengeRating dynamically', () => {
    expect(stepPrismAdaptiveStaircase(0, 0, false).nextLevel).toBe(0);
    const maxLevel = PRISM_ADAPTIVE_LEVELS.length - 1;
    expect(stepPrismAdaptiveStaircase(maxLevel, 2, true).nextLevel).toBe(maxLevel);

    const highRating = computePrismAdaptiveChallengeRating(maxLevel, [2, 3, 4, maxLevel]);
    const lowRating = computePrismAdaptiveChallengeRating(0, [2, 1, 0, 0]);
    expect(highRating).toBeGreaterThan(lowRating);
    expect(highRating).toBeLessThanOrEqual(1);
    expect(lowRating).toBeGreaterThanOrEqual(0);
  });

  it('appends new adaptive cards on advance as the player progresses', () => {
    let state = start('adaptive', 'adapt-cards');
    expect(state.deck).toHaveLength(1);
    for (let i = 0; i < 4; i += 1) {
      const card = state.deck[state.currentIndex];
      state = prismSortReducer(state, { type: 'answer', side: card.expectedSide, reactionMs: 500 });
      state = prismSortReducer(state, { type: 'advance' });
    }
    expect(state.deck).toHaveLength(5);
    expect(state.adaptiveLevel).toBe(PRISM_ADAPTIVE_START_LEVEL + 1);
    expect(state.adaptiveLevelHistory).toHaveLength(5);
  });
});

describe('Prism Sort engine — card-timeout guardrail', () => {
  it('counts timeout as wrong, resets streak/multiplier, drops adaptive level, and excludes timeout RT from switchCostMs', () => {
    let state = start('adaptive', 'timeout-guard');
    const card0 = state.deck[0];
    state = prismSortReducer(state, { type: 'answer', side: card0.expectedSide, reactionMs: 400 });
    state = prismSortReducer(state, { type: 'advance' });

    const levelBeforeTimeout = state.adaptiveLevel;
    state = prismSortReducer(state, { type: 'card-timeout' });

    expect(state.stats.timeouts).toBe(1);
    expect(state.stats.wrong).toBe(1);
    expect(state.stats.streak).toBe(0);
    expect(state.stats.multiplier).toBe(1);
    expect(state.adaptiveLevel).toBe(Math.max(0, levelBeforeTimeout - 1));
    expect(state.feedback?.timedOut).toBe(true);
    expect(state.feedback?.correct).toBe(false);
    // Timeout must never pollute correct switch/stay RT accumulators
    expect(state.stats.switchCorrectRtMs).toBe(0);
    expect(state.stats.stayCorrectRtMs).toBe(0);
    expect(state.stats.stayCorrectCount).toBe(0);
  });
});

describe('Prism Sort engine — switchCostMs telemetry (correct trials only)', () => {
  it('computes meanSwitchRT - meanStayRT strictly on correct post-opener trials, ignoring errors and timeouts', () => {
    let state = start('normal', 'switch-cost-seed');
    // Drive the full 20-card normal deck with controlled RTs:
    // - Opener (index 0): correct @ 999ms (must be excluded from stay & switch!)
    // - Stay trials: alternate correct @ 500ms and one wrong @ 4000ms (wrong must be excluded!)
    // - Switch trials: first switch wrong @ 5000ms (excluded!), remaining switches correct @ 740ms
    let injectedWrongStay = false;
    let injectedWrongSwitch = false;
    let expectedSwitchCorrectCount = 0;
    let expectedStayCorrectCount = 0;

    while (state.phase === 'playing') {
      const card = state.deck[state.currentIndex];
      if (card.index === 0) {
        state = prismSortReducer(state, { type: 'answer', side: card.expectedSide, reactionMs: 999 });
      } else if (card.ruleJustFlipped) {
        if (!injectedWrongSwitch) {
          injectedWrongSwitch = true;
          state = prismSortReducer(state, {
            type: 'answer',
            side: oppositeSide(card.expectedSide),
            reactionMs: 5000,
          });
        } else {
          expectedSwitchCorrectCount += 1;
          state = prismSortReducer(state, { type: 'answer', side: card.expectedSide, reactionMs: 740 });
        }
      } else if (!injectedWrongStay) {
        injectedWrongStay = true;
        state = prismSortReducer(state, {
          type: 'answer',
          side: oppositeSide(card.expectedSide),
          reactionMs: 4000,
        });
      } else {
        expectedStayCorrectCount += 1;
        state = prismSortReducer(state, { type: 'answer', side: card.expectedSide, reactionMs: 500 });
      }
      state = prismSortReducer(state, { type: 'advance' });
    }

    expect(state.phase).toBe('results');
    expect(expectedSwitchCorrectCount).toBeGreaterThan(0);
    expect(expectedStayCorrectCount).toBeGreaterThan(0);
    expect(state.stats.switchCorrect).toBe(expectedSwitchCorrectCount);
    expect(state.stats.stayCorrectCount).toBe(expectedStayCorrectCount);

    // Exact switch cost: 740ms - 500ms = +240ms (unaffected by 999ms opener, 4000ms wrong stay, 5000ms wrong switch)
    expect(computeSwitchCostMs(state.stats)).toBe(240);
    const summary = computeSessionSummary(
      state.stats,
      state.totalCards,
      getDifficultyConfig('normal').speedTargetMs,
    );
    expect(summary.switchCostMs).toBe(240);
  });

  it('returns null switchCostMs when either correct switch or correct stay trials are absent', () => {
    expect(
      computeSwitchCostMs({
        switchCorrect: 0,
        switchCorrectRtMs: 0,
        stayCorrectCount: 5,
        stayCorrectRtMs: 2500,
      }),
    ).toBeNull();
    expect(
      computeSwitchCostMs({
        switchCorrect: 3,
        switchCorrectRtMs: 2100,
        stayCorrectCount: 0,
        stayCorrectRtMs: 0,
      }),
    ).toBeNull();
  });
});
