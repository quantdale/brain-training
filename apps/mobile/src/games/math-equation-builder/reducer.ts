/**
 * Pure game state machine for the Equation Builder game.
 *
 * Every transition is a pure function of `(state, action)` — no timers, no
 * side effects — so the whole loop (including the QA force paths) is unit
 * testable without a UI. The screen owns the side effects: timer pacing,
 * the SDK `SessionLifecycle`, tutorial state, and persistence.
 *
 * QA force actions (`qa/*`) only reshape state; the screen gates their entry
 * points behind `isDevBuild()` and the hooks call `assertDevOnly()` (see
 * hooks.ts), so production builds never expose them.
 */
import { createRng, isDifficultyLevel, assertExhaustive } from '@/sdk';

import { evaluateEquationWithReason } from './evaluator';
import type { EquationEvaluationError } from './evaluator';
import {
  mathEquationBuilderParamsFromProfile,
  nextAdaptiveParams,
  resolveMathEquationBuilderDifficulty,
} from './difficulty';
import { generatePuzzle, puzzleKey } from './generator';
import { partialCreditScore, perfectSessionScore, puzzleScore } from './scoring';
import {
  INITIAL_STATS,
  createInitialMathEquationBuilderState,
} from './types';
import type {
  EquationToken,
  MathEquationBuilderAction,
  MathEquationBuilderGameState,
  MathEquationBuilderStats,
} from './types';

export { createInitialMathEquationBuilderState };

/**
 * Evaluate the displayed arithmetic with ordinary precedence and grouping.
 *   expr → product (('+' | '-') product)*
 *   product → factor (('×' | '÷') factor)*
 *   factor → number | '(' expr ')'
 */

/** Re-export from shared evaluator for backward compatibility. */
export { evaluateEquation as evaluateEquationTokens } from './evaluator';

/**
 * Validate the flattened token shape: numbers at even indices, operators at
 * odd indices, odd length ≥ 3 (`num op num [op num]...`). Parentheses are
 * grouping only — they are flattened away before the alternation check.
 *
 * NOTE: this is a structural lint helper, NOT the submit-path validator. The
 * authoritative grammar/evaluation contract lives in `evaluator.ts`
 * (`evaluateEquation` / its own paren-aware `isValidEquationStructure`).
 *
 * Campaign 014 fix: this previously returned TRUE whenever an odd index held
 * any non-number (the operator check was inverted), so malformed input like
 * `[3, 5, '+']` or `[3, '+', 5, 7]` passed validation.
 */
export function isValidEquationStructure(
  tokens: readonly EquationToken[],
  usedCount: number,
  totalNumbers: number,
): boolean {
  if (tokens.length === 0) return false;
  if (usedCount !== totalNumbers) return false;

  // Flatten: remove parentheses and check alternation.
  const flat: EquationToken[] = [];
  for (const t of tokens) {
    if (t !== '(' && t !== ')') flat.push(t);
  }

  // Must be odd length ≥ 3: num, op, num, op, ..., num
  if (flat.length < 3 || flat.length % 2 === 0) return false;
  // Strict alternation: even index → number, odd index → operator.
  for (let i = 0; i < flat.length; i += 1) {
    const token = flat[i];
    if (i % 2 === 0) {
      if (typeof token !== 'number') return false;
    } else if (
      typeof token !== 'string' ||
      !['+', '-', '×', '÷'].includes(token)
    ) {
      return false;
    }
  }

  return true;
}

/**
 * Insert parentheses around the last operation in the equation.
 * The "last operation" is the last operator and the two operands around it.
 * Returns a new array; does not mutate the input.
 */
export function insertGroupParens(
  tokens: readonly EquationToken[],
): EquationToken[] {
  // Find the last operator (not inside parens).
  let lastOpIdx = -1;
  let depth = 0;
  for (let i = tokens.length - 1; i >= 0; i -= 1) {
    if (tokens[i] === ')') depth += 1;
    if (tokens[i] === '(') depth -= 1;
    if (depth === 0 && typeof tokens[i] === 'string' && tokens[i] !== '(' && tokens[i] !== ')') {
      lastOpIdx = i;
      break;
    }
  }

  if (lastOpIdx < 1 || lastOpIdx >= tokens.length - 1) {
    // Cannot group: no valid operator found.
    return [...tokens];
  }

  // Find the number before the operator (scan backward past any parens).
  let openIdx = lastOpIdx - 1;
  if (tokens[openIdx] === ')') {
    // Find matching '('
    let d = 1;
    while (openIdx > 0 && d > 0) {
      openIdx -= 1;
      if (tokens[openIdx] === ')') d += 1;
      if (tokens[openIdx] === '(') d -= 1;
    }
  }

  // Find the number after the operator (scan forward past any parens).
  let closeIdx = lastOpIdx + 1;
  if (tokens[closeIdx] === '(') {
    // Find matching ')'
    let d = 1;
    while (closeIdx < tokens.length - 1 && d > 0) {
      closeIdx += 1;
      if (tokens[closeIdx] === '(') d += 1;
      if (tokens[closeIdx] === ')') d -= 1;
    }
  }

  const result: EquationToken[] = [];
  for (let i = 0; i < tokens.length; i += 1) {
    if (i === openIdx) result.push('(');
    result.push(tokens[i]);
    if (i === closeIdx) result.push(')');
  }
  return result;
}

/** Whether `insertGroupParens` can wrap a top-level binary operation in `tokens`. */
export function canGroupTokens(tokens: readonly EquationToken[]): boolean {
  if (tokens.length < 3) return false;
  return insertGroupParens(tokens).length > tokens.length;
}

/**
 * Remove the last token atomically. When the trailing token is `')'`, both
 * the closing paren and its matching `'('` are removed together (ungroup /
 * split), guaranteeing that Undo can never leave an orphan `'('` (PR-18).
 */
export function undoLastEquationToken(
  tokens: readonly EquationToken[],
): readonly EquationToken[] {
  if (tokens.length === 0) return tokens;
  const lastIdx = tokens.length - 1;
  const last = tokens[lastIdx];
  if (last === ')') {
    let depth = 1;
    let openIdx = -1;
    for (let i = lastIdx - 1; i >= 0; i -= 1) {
      if (tokens[i] === ')') depth += 1;
      else if (tokens[i] === '(') {
        depth -= 1;
        if (depth === 0) {
          openIdx = i;
          break;
        }
      }
    }
    if (openIdx >= 0) {
      return tokens.filter((_, idx) => idx !== openIdx && idx !== lastIdx);
    }
  }
  return tokens.slice(0, -1);
}

/** Actionable player-facing hint for a rejected Submit attempt (PR-18). */
function validationHintForError(error: EquationEvaluationError): string {
  switch (error) {
    case 'divide-by-zero':
      return 'Cannot divide by zero.';
    case 'non-exact-division':
      return 'Division must be exact (whole numbers only).';
    case 'unbalanced-parens':
      return 'Parentheses must be balanced.';
    case 'empty':
    case 'incomplete':
    case 'invalid':
      return 'Finish the equation with a number before submitting.';
  }
}

/**
 * Whether the input pad should expect an operator after these tokens:
 * an equation ending in a number or `)` continues with an operator; an empty
 * equation or one ending in an operator or `(` continues with a number.
 */
export function expectsOperatorAfter(tokens: readonly EquationToken[]): boolean {
  const last = tokens[tokens.length - 1];
  return last !== undefined && (typeof last === 'number' || last === ')');
}

export function equationRoundKey(state: MathEquationBuilderGameState): string {
  return `${state.sessionId ?? 'idle'}:${state.roundIndex}`;
}

/** Resolve against active time, never against how many JS ticks were delivered. */
function sampleRoundClock(state: MathEquationBuilderGameState, atActiveMs: number): MathEquationBuilderGameState {
  if (state.phase !== 'playing' || state.paused) return state;
  const elapsed = Number.isFinite(atActiveMs)
    ? Math.max(state.roundElapsedMs, atActiveMs - state.roundStartActiveMs, 0)
    : state.timeBudgetMs;
  const remaining = Math.max(0, state.timeBudgetMs - elapsed);
  if (remaining === 0) {
    return {
      ...state,
      phase: 'roundResult',
      roundCorrect: false,
      roundResult: null,
      validationHint: null,
      roundElapsedMs: state.timeBudgetMs,
      timeRemainingMs: 0,
      stats: { ...state.stats, roundsPlayed: state.stats.roundsPlayed + 1, streak: 0 },
    };
  }
  return elapsed === state.roundElapsedMs ? state : { ...state, roundElapsedMs: elapsed, timeRemainingMs: remaining };
}

export function mathEquationBuilderGameReducer(
  state: MathEquationBuilderGameState,
  action: MathEquationBuilderAction,
): MathEquationBuilderGameState {
  if ('roundKey' in action && action.roundKey !== undefined && action.roundKey !== equationRoundKey(state)) return state;
  if ('atActiveMs' in action && action.type !== 'next-round') {
    state = sampleRoundClock(state, action.atActiveMs);
    // Pause can still obscure a round that expires at the pause boundary.
    if (state.phase === 'roundResult' && action.type !== 'pause') return state;
  }
  switch (action.type) {
    case 'select-difficulty': {
      if (state.phase !== 'intro') return state;
      return { ...state, difficulty: action.level };
    }

    case 'start-session': {
      if (state.difficulty === null) return state;
      const profile = resolveMathEquationBuilderDifficulty(state.difficulty);
      const params = mathEquationBuilderParamsFromProfile(profile);
      const rng = createRng(action.seed);
      const puzzle = generatePuzzle({
        rng,
        roundIndex: 0,
        params,
        prevTarget: null,
      });

      return {
        ...state,
        phase: 'playing',
        paused: false,
        profile,
        seed: action.seed,
        sessionId: action.sessionId,
        startedAtMs: action.startedAtMs,
        completedAtMs: null,
        activeDurationMs: 0,
        pausedDurationMs: 0,
        roundIndex: 0,
        target: puzzle.target,
        availableNumbers: puzzle.numbers,
        usedPuzzleKeys: [puzzleKey(puzzle.target, puzzle.numbers)],
        allowedOperators: puzzle.operators,
        equationTokens: [],
        usedNumberIndices: [],
        expectOperator: false,
        validationHint: null,
        roundCorrect: false,
        roundResult: null,
        timeRemainingMs: params.timeBudgetMs,
        timeBudgetMs: params.timeBudgetMs,
        roundStartActiveMs: 0,
        roundElapsedMs: 0,
        prevTarget: null,
        stats: { ...INITIAL_STATS },
        forced: false,
        xp: 0,
        normalized: null,
        persistState: 'idle',
        // A previous session's server-authoritative outcome must not bleed
        // into the new one: the results row prefers `authoritativeXp`, so
        // stale values would show old numbers until (or unless) the new
        // persistence round completes.
        authoritativeXp: null,
        authoritativeCurrency: null,
        authoritativeDeltas: [],
      };
    }

    case 'add-number': {
      if (state.phase !== 'playing') return state;
      if (state.paused) return state;
      if (state.expectOperator) return state;
      if (action.numberIndex < 0 || action.numberIndex >= state.availableNumbers.length) return state;
      if (state.usedNumberIndices.includes(action.numberIndex)) return state;

      const newTokens = [...state.equationTokens, state.availableNumbers[action.numberIndex]];
      const newUsed = [...state.usedNumberIndices, action.numberIndex];

      return {
        ...state,
        equationTokens: newTokens,
        usedNumberIndices: newUsed,
        expectOperator: true,
        validationHint: null,
      };
    }

    case 'add-operator': {
      if (state.phase !== 'playing') return state;
      if (state.paused) return state;
      if (!state.expectOperator) return state;
      if (!state.allowedOperators.includes(action.operator)) return state;

      return {
        ...state,
        equationTokens: [...state.equationTokens, action.operator],
        expectOperator: false,
        validationHint: null,
      };
    }

    case 'group': {
      if (state.phase !== 'playing') return state;
      if (state.paused) return state;
      if (!canGroupTokens(state.equationTokens)) return state;

      const newTokens = insertGroupParens(state.equationTokens);
      return { ...state, equationTokens: newTokens, validationHint: null };
    }

    case 'undo': {
      if (state.phase !== 'playing') return state;
      if (state.paused) return state;
      if (state.equationTokens.length === 0) return state;

      const lastToken = state.equationTokens[state.equationTokens.length - 1];
      const newTokens = undoLastEquationToken(state.equationTokens);
      // Re-derive the pad mode from the remaining tokens so undo always lands
      // in the same state as if the last step had never been added (e.g.
      // undoing a trailing operator or ungrouping a paren pair expects an
      // operator again, never leaving an orphan '(').
      return {
        ...state,
        equationTokens: newTokens,
        usedNumberIndices:
          typeof lastToken === 'number'
            ? state.usedNumberIndices.slice(0, -1)
            : state.usedNumberIndices,
        expectOperator: expectsOperatorAfter(newTokens),
        validationHint: null,
      };
    }

    case 'clear': {
      if (state.phase !== 'playing') return state;
      if (state.paused) return state;
      return {
        ...state,
        equationTokens: [],
        usedNumberIndices: [],
        expectOperator: false,
        validationHint: null,
      };
    }

    case 'submit': {
      if (state.phase !== 'playing') return state;
      if (state.paused) return state;

      // Validate: all numbers must be used (surface an actionable hint, never silently no-op).
      if (state.usedNumberIndices.length !== state.availableNumbers.length) {
        return {
          ...state,
          validationHint: `Use all ${state.availableNumbers.length} numbers before submitting.`,
        };
      }

      // Evaluate the equation with a specific error reason when invalid.
      const evaluation = evaluateEquationWithReason(state.equationTokens);
      if (evaluation.value === null) {
        return {
          ...state,
          validationHint: validationHintForError(evaluation.error ?? 'invalid'),
        };
      }
      const result = evaluation.value;

      const isCorrect = Math.abs(result - state.target) < 1e-9;
      const timeBonus = isCorrect
        ? puzzleScore(state.timeRemainingMs, state.timeBudgetMs).timeBonus
        : 0;
      const baseScore = isCorrect ? 200 : partialCreditScore();
      const totalScore = baseScore + timeBonus;

      const streak = isCorrect ? state.stats.streak + 1 : 0;
      const stats: MathEquationBuilderStats = {
        score: state.stats.score + totalScore,
        roundsPlayed: state.stats.roundsPlayed + 1,
        roundsPassed: state.stats.roundsPassed + (isCorrect ? 1 : 0),
        bestStreak: Math.max(state.stats.bestStreak, streak),
        streak,
        totalTimeBonus: state.stats.totalTimeBonus + timeBonus,
        puzzlesSolvedFirstTry:
          state.stats.puzzlesSolvedFirstTry + (isCorrect ? 1 : 0),
      };

      return {
        ...state,
        phase: 'roundResult',
        roundCorrect: isCorrect,
        roundResult: result,
        validationHint: null,
        stats,
      };
    }

    case 'tick-timer': {
      return state;
    }

    case 'next-round': {
      if (state.phase !== 'roundResult' || state.profile === null || state.difficulty === null) {
        return state;
      }
      const params = mathEquationBuilderParamsFromProfile(state.profile);
      const nextIndex = state.roundIndex + 1;

      if (nextIndex >= params.rounds) {
        return { ...state, phase: 'results', roundCorrect: false, roundResult: null };
      }

      const passed = state.roundCorrect;
      let nextParams = params;
      if (state.difficulty === 'adaptive') {
        nextParams = nextAdaptiveParams(params, passed);
      }

      const rng = createRng(state.seed);
      const puzzle = generatePuzzle({
        rng,
        roundIndex: nextIndex,
        params: nextParams,
        prevTarget: state.target,
        avoid: state.usedPuzzleKeys,
      });

      return {
        ...state,
        phase: 'playing',
        roundIndex: nextIndex,
        target: puzzle.target,
        availableNumbers: puzzle.numbers,
        usedPuzzleKeys: [...state.usedPuzzleKeys, puzzleKey(puzzle.target, puzzle.numbers)],
        allowedOperators: puzzle.operators,
        equationTokens: [],
        usedNumberIndices: [],
        expectOperator: false,
        validationHint: null,
        roundCorrect: false,
        roundResult: null,
        timeRemainingMs: nextParams.timeBudgetMs,
        timeBudgetMs: nextParams.timeBudgetMs,
        roundStartActiveMs: action.atActiveMs,
        roundElapsedMs: 0,
        prevTarget: state.target,
        // Update profile params for adaptive mode (convert operators to numeric flags).
        ...(state.difficulty === 'adaptive'
          ? {
              profile: {
                ...state.profile,
                parameters: {
                  numbersCount: nextParams.numbersCount,
                  targetMin: nextParams.targetMin,
                  targetMax: nextParams.targetMax,
                  rounds: nextParams.rounds,
                  timeBudgetMs: nextParams.timeBudgetMs,
                  hasPlus: nextParams.operators.includes('+') ? 1 : 0,
                  hasMinus: nextParams.operators.includes('-') ? 1 : 0,
                  hasTimes: nextParams.operators.includes('×') ? 1 : 0,
                  hasDivide: nextParams.operators.includes('÷') ? 1 : 0,
                  ...(nextParams.minNumbersCount !== undefined
                    ? { minNumbersCount: nextParams.minNumbersCount }
                    : {}),
                  ...(nextParams.maxNumbersCount !== undefined
                    ? { maxNumbersCount: nextParams.maxNumbersCount }
                    : {}),
                  ...(nextParams.minTarget !== undefined ? { minTarget: nextParams.minTarget } : {}),
                  ...(nextParams.maxTarget !== undefined ? { maxTarget: nextParams.maxTarget } : {}),
                },
              },
            }
          : {}),
      };
    }

    case 'pause': {
      if (state.paused || state.phase === 'results' || state.phase === 'intro') return state;
      return { ...state, paused: true };
    }

    case 'resume': {
      return state.paused ? { ...state, paused: false } : state;
    }

    case 'tutorial-open': {
      return { ...state, tutorialOpen: true };
    }

    case 'tutorial-close': {
      return { ...state, tutorialOpen: false };
    }

    case 'session-finalized': {
      return {
        ...state,
        xp: action.xp,
        normalized: action.normalized,
        activeDurationMs: action.activeDurationMs,
        pausedDurationMs: action.pausedDurationMs,
        completedAtMs: action.completedAtMs,
      };
    }

    case 'persistence-started': {
      return { ...state, persistState: 'started' };
    }

    case 'persistence-succeeded': {
      return { ...state, persistState: 'succeeded' };
    }

    case 'persistence-failed': {
      return { ...state, persistState: 'failed', lastError: action.message };
    }

    case 'completion-outcome-received': {
      return {
        ...state,
        authoritativeXp: action.xp,
        authoritativeCurrency: action.currency,
        authoritativeDeltas: action.deltas,
      };
    }

    case 'qa/force-win': {
      if (state.phase === 'results' || state.phase === 'intro' || state.profile === null) {
        return state;
      }
      const params = mathEquationBuilderParamsFromProfile(state.profile);
      return {
        ...state,
        phase: 'results',
        paused: false,
        roundCorrect: false,
        roundResult: null,
        forced: true,
        stats: {
          ...state.stats,
          score: perfectSessionScore(params),
          roundsPlayed: params.rounds,
          roundsPassed: params.rounds,
          bestStreak: params.rounds,
          streak: params.rounds,
          totalTimeBonus: params.rounds * 100,
          puzzlesSolvedFirstTry: params.rounds,
        },
      };
    }

    case 'qa/force-lose': {
      if (state.phase === 'results' || state.phase === 'intro' || state.profile === null) {
        return state;
      }
      const currentRoundCounted = state.phase === 'roundResult' ? 0 : 1;
      return {
        ...state,
        phase: 'results',
        paused: false,
        roundCorrect: false,
        roundResult: null,
        forced: true,
        stats: {
          ...state.stats,
          roundsPlayed: state.stats.roundsPlayed + currentRoundCounted,
          streak: currentRoundCounted === 1 ? 0 : state.stats.streak,
        },
      };
    }

    case 'qa/force-state': {
      if (state.phase !== 'intro') return state;
      const patch = action.patch;
      const difficulty =
        patch.difficulty !== undefined && isDifficultyLevel(patch.difficulty)
          ? patch.difficulty
          : state.difficulty;
      const seedOverride =
        patch.seed !== undefined ? String(patch.seed) : state.seedOverride;
      return { ...state, difficulty, seedOverride };
    }

    default: {
      // 075: the switch above has narrowed `action` to the members with
      // no `case`, so passing it here IS the exhaustiveness ASSERTION —
      // add a case and this stops compiling, naming the member. At
      // runtime the branch is reachable only for a value outside the
      // declared union, and it throws rather than silently returning the
      // current state: a dropped transition with no symptom at all is
      // worse than a loud construction bug.
      return assertExhaustive(action, 'math-equation-builder');

    }
  }
}
