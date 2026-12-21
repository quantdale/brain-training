// Jest globals imported explicitly (repo has no @types/jest).
import { describe, expect, it } from '@jest/globals';
import type { DifficultyLevel } from '@/sdk';

import { isValidEquationStructure, mathEquationBuilderGameReducer } from '../reducer';
import { createInitialMathEquationBuilderState } from '../types';
import type { MathEquationBuilderGameState } from '../types';
import { MATH_EQUATION_BUILDER_DIFFICULTY_PARAMS } from '../difficulty';

function startSession(
  seed: string,
  level: DifficultyLevel = 'normal',
  sessionId = 's1',
): MathEquationBuilderGameState {
  let state = createInitialMathEquationBuilderState();
  state = mathEquationBuilderGameReducer(state, { type: 'select-difficulty', level });
  state = mathEquationBuilderGameReducer(state, {
    type: 'start-session',
    seed,
    sessionId,
    startedAtMs: 100,
  });
  return state;
}

describe('session puzzles never repeat (constitution section 10)', () => {
  it.each(['easy', 'normal', 'hard', 'expert', 'adaptive'] as const)(
    'serves a new puzzle each round in a %s session',
    (level) => {
      for (let seed = 1; seed <= 60; seed += 1) {
        let state = startSession(`no-repeat-${seed}`, level);
        const seen: string[] = [];
        while (state.phase === 'playing') {
          seen.push(`${state.target}|${state.availableNumbers.join(',')}`);
          // Any evaluable submission ends the round; correctness does not matter here.
          state.availableNumbers.forEach((_, numberIndex) => {
            if (numberIndex > 0) {
              state = mathEquationBuilderGameReducer(state, { type: 'add-operator', operator: '+', atActiveMs: 0 });
            }
            state = mathEquationBuilderGameReducer(state, { type: 'add-number', numberIndex, atActiveMs: 0 });
          });
          state = mathEquationBuilderGameReducer(state, { type: 'submit', atActiveMs: 0 });
          expect(state.phase).toBe('roundResult');
          state = mathEquationBuilderGameReducer(state, { type: 'next-round', atActiveMs: 0 });
        }
        expect(new Set(seen).size).toBe(seen.length);
      }
    },
  );
});

describe('select-difficulty', () => {
  it('selects a level in the intro', () => {
    const state = mathEquationBuilderGameReducer(
      createInitialMathEquationBuilderState(),
      { type: 'select-difficulty', level: 'hard' },
    );
    expect(state.difficulty).toBe('hard');
  });

  it('ignores selection mid-session', () => {
    const state = mathEquationBuilderGameReducer(
      startSession('x'),
      { type: 'select-difficulty', level: 'easy' },
    );
    expect(state.difficulty).toBe('normal');
  });
});

describe('start-session', () => {
  it('resolves the difficulty and opens the playing phase', () => {
    const state = startSession('seed-1');
    expect(state.phase).toBe('playing');
    expect(state.profile?.level).toBe('normal');
    expect(state.availableNumbers.length).toBe(4);
    expect(state.allowedOperators).toContain('+');
    expect(state.allowedOperators).toContain('-');
    expect(state.allowedOperators).toContain('×');
    expect(state.timeRemainingMs).toBe(50_000);
    expect(state.stats).toEqual({
      score: 0,
      roundsPlayed: 0,
      roundsPassed: 0,
      bestStreak: 0,
      streak: 0,
      totalTimeBonus: 0,
      puzzlesSolvedFirstTry: 0,
    });
    expect(state.sessionId).toBe('s1');
    expect(state.startedAtMs).toBe(100);
  });

  it('generates the same puzzle for the same seed (determinism)', () => {
    const a = startSession('det');
    const b = startSession('det');
    expect(a.target).toBe(b.target);
    expect(a.availableNumbers).toEqual(b.availableNumbers);
  });

  it('uses the selected difficulty params', () => {
    const expert = startSession('e', 'expert');
    expect(expert.availableNumbers.length).toBe(5);
    expect(expert.timeBudgetMs).toBe(40_000);
    const easy = startSession('a', 'easy');
    expect(easy.availableNumbers.length).toBe(3);
    expect(easy.timeBudgetMs).toBe(60_000);
  });
});

describe('isValidEquationStructure', () => {
  it('accepts a minimal valid equation', () => {
    expect(isValidEquationStructure([3, '+', 5], 2, 2)).toBe(true);
  });

  it('accepts longer alternating equations, with or without grouping', () => {
    expect(isValidEquationStructure([10, '-', 2, '÷', 4, '+', 6], 4, 4)).toBe(true);
    expect(isValidEquationStructure(['(', 3, '+', 5, ')', '×', 2], 3, 3)).toBe(true);
    expect(
      isValidEquationStructure(['(', '(', 7, '+', 8, ')', '×', 2, ')', '-', 4], 3, 3),
    ).toBe(true);
  });

  it('rejects a number where an operator is expected (campaign 014 regression)', () => {
    // The old validator returned TRUE for both of these: its odd-index check
    // inverted the condition and accepted any non-number as an operator.
    expect(isValidEquationStructure([3, 5, '+'], 2, 2)).toBe(false);
    expect(isValidEquationStructure([12, 5, '-', 3, '+'], 3, 3)).toBe(false);
  });

  it('rejects an operator where a number is expected', () => {
    expect(isValidEquationStructure(['+', 3, 5], 2, 2)).toBe(false);
    expect(isValidEquationStructure([3, '+', '×', 5], 2, 2)).toBe(false);
  });

  it('rejects even-length or too-short flattened token streams', () => {
    expect(isValidEquationStructure([3, '+', 5, '-'], 2, 2)).toBe(false); // even
    expect(isValidEquationStructure([7], 1, 1)).toBe(false); // < 3 tokens
  });

  it('rejects empty input and used-count mismatches', () => {
    expect(isValidEquationStructure([], 0, 0)).toBe(false);
    expect(isValidEquationStructure([3, '+', 5], 1, 2)).toBe(false);
  });
});

describe('add-number / add-operator', () => {
  it('adds numbers and operators in alternating order', () => {
    let state = startSession('build');
    state = mathEquationBuilderGameReducer(state, { type: 'add-number', atActiveMs: 0, numberIndex: 0 });
    expect(state.equationTokens).toHaveLength(1);
    expect(state.usedNumberIndices).toEqual([0]);
    expect(state.expectOperator).toBe(true);

    state = mathEquationBuilderGameReducer(state, {
      type: 'add-operator', atActiveMs: 0,
      operator: '+',
    });
    expect(state.equationTokens).toHaveLength(2);
    expect(state.expectOperator).toBe(false);

    state = mathEquationBuilderGameReducer(state, { type: 'add-number', atActiveMs: 0, numberIndex: 1 });
    expect(state.equationTokens).toHaveLength(3);
    expect(state.usedNumberIndices).toEqual([0, 1]);
  });

  it('prevents duplicate number usage', () => {
    let state = startSession('dup');
    state = mathEquationBuilderGameReducer(state, { type: 'add-number', atActiveMs: 0, numberIndex: 0 });
    const before = state.equationTokens.length;
    state = mathEquationBuilderGameReducer(state, { type: 'add-number', atActiveMs: 0, numberIndex: 0 });
    expect(state.equationTokens.length).toBe(before); // no change
  });

  it('prevents operator when number is expected', () => {
    const state = startSession('op-first');
    const before = state.equationTokens.length;
    const after = mathEquationBuilderGameReducer(state, {
      type: 'add-operator', atActiveMs: 0,
      operator: '+',
    });
    expect(after.equationTokens.length).toBe(before); // no change
  });

  it('ignores actions during pause', () => {
    let state = startSession('paused');
    state = mathEquationBuilderGameReducer(state, { type: 'pause', atActiveMs: 0 });
    const before = state.equationTokens.length;
    state = mathEquationBuilderGameReducer(state, { type: 'add-number', atActiveMs: 0, numberIndex: 0 });
    expect(state.equationTokens.length).toBe(before);
  });
});

describe('undo / clear', () => {
  it('undo removes the last token', () => {
    let state = startSession('undo-test');
    state = mathEquationBuilderGameReducer(state, { type: 'add-number', atActiveMs: 0, numberIndex: 0 });
    state = mathEquationBuilderGameReducer(state, {
      type: 'add-operator', atActiveMs: 0,
      operator: '+',
    });
    expect(state.equationTokens).toHaveLength(2);
    state = mathEquationBuilderGameReducer(state, { type: 'undo', atActiveMs: 0 });
    expect(state.equationTokens).toHaveLength(1);
    // The equation ends with a number again, so an operator comes next.
    expect(state.expectOperator).toBe(true);
  });

  it('undo of a trailing operator restores operator mode (regression)', () => {
    let state = startSession('undo-op');
    state = mathEquationBuilderGameReducer(state, { type: 'add-number', atActiveMs: 0, numberIndex: 0 });
    state = mathEquationBuilderGameReducer(state, {
      type: 'add-operator', atActiveMs: 0,
      operator: '+',
    });
    state = mathEquationBuilderGameReducer(state, { type: 'undo', atActiveMs: 0 });

    // The removed operator can be re-entered; a second number in a row cannot.
    const reAdded = mathEquationBuilderGameReducer(state, {
      type: 'add-operator', atActiveMs: 0,
      operator: '+',
    });
    expect(reAdded.equationTokens).toHaveLength(2);
    const blockedNumber = mathEquationBuilderGameReducer(state, {
      type: 'add-number', atActiveMs: 0,
      numberIndex: 1,
    });
    expect(blockedNumber.equationTokens).toHaveLength(1);
  });

  it('undo of a closing paren expects an operator again', () => {
    let state = startSession('undo-paren');
    for (const i of [0, 1]) {
      state = mathEquationBuilderGameReducer(state, { type: 'add-number', atActiveMs: 0, numberIndex: i });
      if (i === 0) {
        state = mathEquationBuilderGameReducer(state, { type: 'add-operator', atActiveMs: 0, operator: '+' });
      }
    }
    state = mathEquationBuilderGameReducer(state, { type: 'group', atActiveMs: 0 });
    expect(state.equationTokens).toContain(')');
    state = mathEquationBuilderGameReducer(state, { type: 'undo', atActiveMs: 0 });
    expect(state.equationTokens).not.toContain(')');
    expect(state.expectOperator).toBe(true);
  });

  it('undo back to empty expects a number', () => {
    let state = startSession('undo-empty');
    state = mathEquationBuilderGameReducer(state, { type: 'add-number', atActiveMs: 0, numberIndex: 0 });
    state = mathEquationBuilderGameReducer(state, { type: 'undo', atActiveMs: 0 });
    expect(state.equationTokens).toHaveLength(0);
    expect(state.usedNumberIndices).toHaveLength(0);
    expect(state.expectOperator).toBe(false);
  });

  it('clear resets the equation', () => {
    let state = startSession('clear-test');
    state = mathEquationBuilderGameReducer(state, { type: 'add-number', atActiveMs: 0, numberIndex: 0 });
    state = mathEquationBuilderGameReducer(state, {
      type: 'add-operator', atActiveMs: 0,
      operator: '+',
    });
    state = mathEquationBuilderGameReducer(state, { type: 'add-number', atActiveMs: 0, numberIndex: 1 });
    state = mathEquationBuilderGameReducer(state, { type: 'clear', atActiveMs: 0 });
    expect(state.equationTokens).toHaveLength(0);
    expect(state.usedNumberIndices).toHaveLength(0);
    expect(state.expectOperator).toBe(false);
  });
});

describe('submit', () => {
  it('requires all numbers to be used', () => {
    let state = startSession('submit-partial');
    state = mathEquationBuilderGameReducer(state, { type: 'add-number', atActiveMs: 0, numberIndex: 0 });
    const before = state.phase;
    state = mathEquationBuilderGameReducer(state, { type: 'submit', atActiveMs: 0 });
    expect(state.phase).toBe(before); // no change
  });

  it('awards 0 points on a valid-syntax wrong-target submission (no +50 score farming)', () => {
    let state = startSession('wrong-target-zero-points', 'normal');
    // Construct an equation using all 4 numbers that does not equal state.target.
    const tryOps: readonly ('+' | '-')[] = ['+', '-'];
    let submitted = state;
    for (const op of tryOps) {
      let attempt = state;
      attempt.availableNumbers.forEach((_, idx) => {
        if (idx > 0) {
          attempt = mathEquationBuilderGameReducer(attempt, {
            type: 'add-operator',
            operator: op,
            atActiveMs: 0,
          });
        }
        attempt = mathEquationBuilderGameReducer(attempt, {
          type: 'add-number',
          numberIndex: idx,
          atActiveMs: 0,
        });
      });
      attempt = mathEquationBuilderGameReducer(attempt, { type: 'submit', atActiveMs: 0 });
      if (!attempt.roundCorrect) {
        submitted = attempt;
        break;
      }
    }
    expect(submitted.phase).toBe('roundResult');
    expect(submitted.roundCorrect).toBe(false);
    expect(submitted.stats.score).toBe(0);
  });
});

describe('pause / resume', () => {
  it('pauses only during a session and resumes from paused', () => {
    const inIntro = mathEquationBuilderGameReducer(
      createInitialMathEquationBuilderState(),
      { type: 'pause', atActiveMs: 0 },
    );
    expect(inIntro.paused).toBe(false);
    let state = mathEquationBuilderGameReducer(startSession('p'), { type: 'pause', atActiveMs: 0 });
    expect(state.paused).toBe(true);
    state = mathEquationBuilderGameReducer(state, { type: 'resume' });
    expect(state.paused).toBe(false);
    expect(mathEquationBuilderGameReducer(state, { type: 'resume' }).paused).toBe(false);
  });

  it('cannot pause while paused or on results', () => {
    let state = mathEquationBuilderGameReducer(startSession('p'), { type: 'pause', atActiveMs: 0 });
    state = mathEquationBuilderGameReducer(state, { type: 'pause', atActiveMs: 0 });
    expect(state.paused).toBe(true);
  });
});

describe('tutorial actions', () => {
  it('opens and closes the tutorial', () => {
    const opened = mathEquationBuilderGameReducer(
      createInitialMathEquationBuilderState(),
      { type: 'tutorial-open' },
    );
    expect(opened.tutorialOpen).toBe(true);
    expect(
      mathEquationBuilderGameReducer(opened, { type: 'tutorial-close' }).tutorialOpen,
    ).toBe(false);
  });
});

describe('session finalization + persistence states', () => {
  it('stores the finalization payload', () => {
    const state = mathEquationBuilderGameReducer(createInitialMathEquationBuilderState(), {
      type: 'session-finalized',
      xp: 12,
      normalized: 0.75,
      activeDurationMs: 30_000,
      pausedDurationMs: 2_000,
      completedAtMs: 30_100,
    });
    expect(state.xp).toBe(12);
    expect(state.normalized).toBe(0.75);
    expect(state.activeDurationMs).toBe(30_000);
  });

  it('tracks persistence progress', () => {
    let state = mathEquationBuilderGameReducer(
      createInitialMathEquationBuilderState(),
      { type: 'persistence-started' },
    );
    expect(state.persistState).toBe('started');
    state = mathEquationBuilderGameReducer(state, {
      type: 'persistence-failed',
      message: 'boom',
    });
    expect(state.persistState).toBe('failed');
    expect(state.lastError).toBe('boom');
    expect(
      mathEquationBuilderGameReducer(state, { type: 'persistence-succeeded' }).persistState,
    ).toBe('succeeded');
  });
});

describe('QA force hooks (state shaping)', () => {
  it('force-win ends the session as a perfect run', () => {
    const state = mathEquationBuilderGameReducer(
      startSession('qa-win'),
      { type: 'qa/force-win' },
    );
    expect(state.phase).toBe('results');
    expect(state.forced).toBe(true);
    expect(state.stats.roundsPlayed).toBe(5);
    expect(state.stats.roundsPassed).toBe(5);
    expect(state.stats.score).toBe(perfectSessionScore(MATH_EQUATION_BUILDER_DIFFICULTY_PARAMS.normal));
  });

  it('force-lose ends the session with the current round failed', () => {
    const midPlay = startSession('qa-lose');
    const state = mathEquationBuilderGameReducer(midPlay, { type: 'qa/force-lose' });
    expect(state.phase).toBe('results');
    expect(state.forced).toBe(true);
    expect(state.stats.roundsPlayed).toBe(1);
    expect(state.stats.roundsPassed).toBe(0);
    expect(state.stats.streak).toBe(0);
  });

  it('force actions are no-ops in intro/results', () => {
    const intro = mathEquationBuilderGameReducer(
      createInitialMathEquationBuilderState(),
      { type: 'qa/force-win' },
    );
    expect(intro.phase).toBe('intro');
  });

  it('force-state seeds and sets the difficulty for the next session (intro only)', () => {
    let state = mathEquationBuilderGameReducer(createInitialMathEquationBuilderState(), {
      type: 'qa/force-state',
      patch: { seed: 'qa-seed-7', difficulty: 'expert' },
    });
    expect(state.seedOverride).toBe('qa-seed-7');
    expect(state.difficulty).toBe('expert');
    // numeric seeds normalize to strings
    state = mathEquationBuilderGameReducer(createInitialMathEquationBuilderState(), {
      type: 'qa/force-state',
      patch: { seed: 42 },
    });
    expect(state.seedOverride).toBe('42');
    // invalid difficulty is ignored
    state = mathEquationBuilderGameReducer(createInitialMathEquationBuilderState(), {
      type: 'qa/force-state',
      patch: { difficulty: 'insane' as DifficultyLevel },
    });
    expect(state.difficulty).toBe('normal');
    // ignored mid-session
    const mid = mathEquationBuilderGameReducer(startSession('x'), {
      type: 'qa/force-state',
      patch: { seed: 'nope' },
    });
    expect(mid.seedOverride).toBeNull();
  });
});

/** Helper to import from scoring */
function perfectSessionScore(params: { rounds: number }): number {
  return params.rounds * (200 + 100);
}


describe('restart state hygiene', () => {
  it('start-session clears the previous session authoritative outcome', () => {
    let state = startSession('first', 'normal', 's1');
    state = mathEquationBuilderGameReducer(state, { type: 'qa/force-win' });
    expect(state.phase).toBe('results');
    state = mathEquationBuilderGameReducer(state, {
      type: 'completion-outcome-received',
      xp: 42,
      currency: 7,
      deltas: [{ domain: 'math', delta: 0.03, ratingAfter: 0.53 }],
    });
    expect(state.authoritativeXp).toBe(42);

    state = mathEquationBuilderGameReducer(state, {
      type: 'start-session',
      seed: 'second',
      sessionId: 's2',
      startedAtMs: 200,
    });

    // A restarted session must not display the previous session's
    // server-authoritative XP until its own persistence round completes.
    expect(state.authoritativeXp).toBeNull();
    expect(state.authoritativeCurrency).toBeNull();
    expect(state.authoritativeDeltas).toEqual([]);
  });
});

describe('tick-timer expiry (campaign 027)', () => {
  it('auto-resolves the puzzle as a timeout when the clock reaches zero', () => {
    let state = startSession('timer-expiry');
    const budget = state.timeRemainingMs;
    expect(budget).toBeGreaterThan(0);

    // The screen dispatches one tick per active second; the last tick that
    // reaches zero resolves the round (the old dead `puzzle-timeout` action
    // duplicated this branch and was removed in Campaign 027).
    for (let i = 0; i < budget / 1000; i += 1) {
      state = mathEquationBuilderGameReducer(state, { type: 'tick-timer', atActiveMs: (i + 1) * 1000 });
    }

    expect(state.phase).toBe('roundResult');
    expect(state.roundCorrect).toBe(false);
    expect(state.roundResult).toBeNull();
    expect(state.timeRemainingMs).toBe(0);
    expect(state.stats.roundsPlayed).toBe(1);
    expect(state.stats.streak).toBe(0);
  });

  it('does not tick while paused or outside the playing phase', () => {
    let state = startSession('timer-paused');
    state = mathEquationBuilderGameReducer(state, { type: 'pause', atActiveMs: 0 });
    const before = state.timeRemainingMs;
    state = mathEquationBuilderGameReducer(state, { type: 'tick-timer', atActiveMs: 0 });
    expect(state.timeRemainingMs).toBe(before);

    const intro = mathEquationBuilderGameReducer(createInitialMathEquationBuilderState(), {
      type: 'tick-timer', atActiveMs: 0,
    });
    expect(intro.phase).toBe('intro');
  });
});
