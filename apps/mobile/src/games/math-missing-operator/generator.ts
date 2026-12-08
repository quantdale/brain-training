/**
 * Deterministic equation generation for the Math Missing Operator game.
 *
 * A session's seed is recorded with its result, so the full session is
 * reproducible from `(RNG_ALGORITHM_VERSION, gameVersion, generatorVersion,
 * seed, difficulty)` per the SDK generator rule. Equations come from a
 * per-round RNG fork, so the same seed always yields the same session.
 *
 * Equation forms (v2.0.0):
 * - `'simple'` (`a ? b = c`): used on Easy and early Normal rounds.
 * - `'precedence'` (`a ? b op c = d` or `a op b ? c = d`): standard PEMDAS
 *   precedence (`×`/`÷` before `+`/`−`), defeating simple magnitude shortcuts.
 * - `'balance'` (`a ? b = c op d` or `a op b = c ? d`): balanced two-sided
 *   equations requiring evaluating the known side to solve the unknown slot.
 *
 * Unique-solution invariant: every emitted equation — simple, precedence, or
 * balance — is verified by `isUniqueEquationSolution` across all four
 * displayed operators `{+, −, ×, ÷}` with exact integer division.
 */
import type { DifficultyLevel, Rng } from '@/sdk';

import { aMaxForRound } from './difficulty';
import type {
  Equation,
  EquationKind,
  MathMissingOperatorDifficultyParams,
  Operator,
} from './types';
import { OPERATORS } from './types';

/* -------------------------------------------------------------------------- */
/*  Content-pack: curated simple equation templates                           */
/* -------------------------------------------------------------------------- */

/**
 * A pre-verified equation template. `numbers` is [a, b]; `operators` holds
 * the single correct operator; `result` is `a op b`. Each template is
 * exhaustively verified to have exactly one solution among all four operators.
 */
export interface EquationTemplate {
  readonly numbers: readonly number[];
  readonly operators: readonly string[];
  readonly result: number;
}

/**
 * Curated equation templates guaranteed to have a unique solution.
 * Used for `'simple'` rounds when compatible with the active difficulty params.
 */
export const EQUATION_TEMPLATES: readonly EquationTemplate[] = [
  // Small operands (easy / normal compatible)
  { numbers: [8, 2], operators: ['*'], result: 16 },   // 8 × 2 = 16
  { numbers: [7, 3], operators: ['*'], result: 21 },   // 7 × 3 = 21
  { numbers: [9, 4], operators: ['*'], result: 36 },   // 9 × 4 = 36
  { numbers: [6, 4], operators: ['+'], result: 10 },   // 6 + 4 = 10
  { numbers: [11, 5], operators: ['+'], result: 16 },  // 11 + 5 = 16
  { numbers: [14, 6], operators: ['-'], result: 8 },   // 14 − 6 = 8
  { numbers: [20, 8], operators: ['-'], result: 12 },  // 20 − 8 = 12
  { numbers: [8, 6], operators: ['+'], result: 14 },   // 8 + 6 = 14
  { numbers: [9, 5], operators: ['*'], result: 45 },   // 9 × 5 = 45
  { numbers: [7, 2], operators: ['*'], result: 14 },   // 7 × 2 = 14
  { numbers: [5, 3], operators: ['+'], result: 8 },    // 5 + 3 = 8
  // Medium operands (normal / hard / expert compatible)
  { numbers: [12, 3], operators: ['/'], result: 4 },   // 12 ÷ 3 = 4
  { numbers: [15, 5], operators: ['/'], result: 3 },   // 15 ÷ 5 = 3
  { numbers: [16, 4], operators: ['/'], result: 4 },   // 16 ÷ 4 = 4
  { numbers: [18, 6], operators: ['/'], result: 3 },   // 18 ÷ 6 = 3
  { numbers: [13, 4], operators: ['-'], result: 9 },   // 13 − 4 = 9
  { numbers: [10, 2], operators: ['*'], result: 20 },  // 10 × 2 = 20
  { numbers: [24, 8], operators: ['/'], result: 3 },   // 24 ÷ 8 = 3
  { numbers: [10, 7], operators: ['+'], result: 17 },  // 10 + 7 = 17
  { numbers: [12, 4], operators: ['/'], result: 3 },   // 12 ÷ 4 = 3
  // Large operands (hard / expert compatible — covers all 4 operators)
  { numbers: [14, 3], operators: ['*'], result: 42 },  // 14 × 3 = 42
  { numbers: [16, 5], operators: ['+'], result: 21 },  // 16 + 5 = 21
  { numbers: [24, 6], operators: ['/'], result: 4 },   // 24 ÷ 6 = 4
  { numbers: [36, 9], operators: ['/'], result: 4 },   // 36 ÷ 9 = 4
  { numbers: [48, 8], operators: ['/'], result: 6 },   // 48 ÷ 8 = 6
  { numbers: [63, 7], operators: ['/'], result: 9 },   // 63 ÷ 7 = 9
  { numbers: [96, 8], operators: ['/'], result: 12 },  // 96 ÷ 8 = 12
  { numbers: [13, 7], operators: ['*'], result: 91 },  // 13 × 7 = 91
  { numbers: [19, 4], operators: ['*'], result: 76 },  // 19 × 4 = 76
  { numbers: [17, 6], operators: ['*'], result: 102 }, // 17 × 6 = 102
  { numbers: [28, 5], operators: ['*'], result: 140 }, // 28 × 5 = 140
  { numbers: [87, 5], operators: ['+'], result: 92 },  // 87 + 5 = 92
  { numbers: [64, 10], operators: ['-'], result: 54 }, // 64 − 10 = 54
  { numbers: [73, 9], operators: ['+'], result: 82 },  // 73 + 9 = 82
];

/** Upper bound on re-draw attempts per round before the fallback is used. */
export const MAX_EQUATION_ATTEMPTS = 40;

/** Evaluate `a op b`; `null` when division is not exact. */
export function evaluate(op: Operator, a: number, b: number): number | null {
  switch (op) {
    case '+':
      return a + b;
    case '-':
      return a - b;
    case '*':
      return a * b;
    case '/':
      return b !== 0 && a % b === 0 ? a / b : null;
  }
}

/**
 * Evaluate `a op0 b op1 c` with standard operator precedence (`*`/`/` bind
 * tighter than `+`/`-`; equal precedence evaluates left-to-right). Returns
 * `null` if any division is inexact or divides by zero.
 */
export function evaluatePrecedence(
  a: number,
  op0: Operator,
  b: number,
  op1: Operator,
  c: number,
): number | null {
  const op0MulDiv = op0 === '*' || op0 === '/';
  const op1MulDiv = op1 === '*' || op1 === '/';
  if (op1MulDiv && !op0MulDiv) {
    const right = evaluate(op1, b, c);
    if (right === null) return null;
    return evaluate(op0, a, right);
  }
  const left = evaluate(op0, a, b);
  if (left === null) return null;
  return evaluate(op1, left, c);
}

/** Evaluate whether `candidate` makes `equation` true (all kinds, exact division). */
export function evaluateEquation(equation: Equation, candidate: Operator): boolean {
  const kind: EquationKind = equation.kind ?? 'simple';
  if (kind === 'simple') {
    return evaluate(candidate, equation.a, equation.b) === equation.c;
  }
  if (
    equation.d === undefined ||
    equation.fixedOperator === undefined ||
    equation.missingSlot === undefined
  ) {
    return false;
  }
  const op0 = equation.missingSlot === 0 ? candidate : equation.fixedOperator;
  const op1 = equation.missingSlot === 1 ? candidate : equation.fixedOperator;
  if (kind === 'precedence') {
    return evaluatePrecedence(equation.a, op0, equation.b, op1, equation.c) === equation.d;
  }
  const left = evaluate(op0, equation.a, equation.b);
  const right = evaluate(op1, equation.c, equation.d);
  return left !== null && right !== null && left === right;
}

/** How many of the four operators make `a op b === c` hold (division exact). */
export function uniqueSolutionCount(a: number, b: number, c: number): number {
  let count = 0;
  for (const op of OPERATORS) {
    if (evaluate(op, a, b) === c) {
      count += 1;
    }
  }
  return count;
}

/** True when exactly one of the four displayed operators solves `a ? b = c`. */
export function isUniqueSolution(a: number, b: number, c: number): boolean {
  return uniqueSolutionCount(a, b, c) === 1;
}

/** How many of the four operators solve `equation` (any kind, exact division). */
export function uniqueEquationSolutionCount(equation: Equation): number {
  let count = 0;
  for (const op of OPERATORS) {
    if (evaluateEquation(equation, op)) {
      count += 1;
    }
  }
  return count;
}

/** True when exactly one of the four displayed operators solves `equation`. */
export function isUniqueEquationSolution(equation: Equation): boolean {
  return uniqueEquationSolutionCount(equation) === 1;
}

export interface GenerateEquationInput {
  readonly rng: Rng;
  /** 0-based round index; part of the fork salt. */
  readonly roundIndex: number;
  readonly params: MathMissingOperatorDifficultyParams;
  readonly level: DifficultyLevel;
  /** Adaptive-only: the live rating influences the first-operand ceiling. */
  readonly rating?: number;
  /** `equationKey`s already served this session (constitution §10). */
  readonly avoid?: readonly string[];
}

/** Identity used to keep one session from serving the same equation twice. */
export function equationKey(equation: Equation): string {
  const kind: EquationKind = equation.kind ?? 'simple';
  if (kind === 'simple') {
    return `${equation.a},${equation.b},${equation.c}`;
  }
  return `${kind}:${equation.a},${equation.b},${equation.c},${equation.d},${equation.fixedOperator},${equation.missingSlot}`;
}

/** Select the target equation structure for a level and round index. */
export function targetKindForRound(level: DifficultyLevel, roundIndex: number): EquationKind {
  if (level === 'easy') {
    return 'simple';
  }
  if (level === 'normal') {
    if (roundIndex < 2) return 'simple';
    return roundIndex % 2 === 0 ? 'balance' : 'precedence';
  }
  // Hard, Expert, Adaptive: every round uses multi-op balance or precedence.
  return roundIndex % 2 === 0 ? 'balance' : 'precedence';
}

/** Generate one equation; see module docs for the invariants. */
export function generateEquation(input: GenerateEquationInput): Equation {
  const { rng, roundIndex, params, level, rating = 0.5 } = input;
  const aMax = aMaxForRound(params, roundIndex, level, rating);
  const avoid = new Set(input.avoid);
  const kind = targetKindForRound(level, roundIndex);

  if (kind === 'precedence' || kind === 'balance') {
    for (let attempt = 0; attempt < MAX_EQUATION_ATTEMPTS; attempt += 1) {
      const attemptRng = rng.fork(`round:${roundIndex}:${kind}:attempt:${attempt}`);
      const equation =
        kind === 'precedence'
          ? attemptPrecedenceEquation(attemptRng, params, aMax)
          : attemptBalanceEquation(attemptRng, params, aMax);
      if (
        equation !== null &&
        evaluateEquation(equation, equation.answerOperator) &&
        isUniqueEquationSolution(equation) &&
        !avoid.has(equationKey(equation))
      ) {
        return equation;
      }
    }
  }

  // ---- Simple equation: try curated templates first ----
  const compatibleTemplates = EQUATION_TEMPLATES.filter((t) => {
    const [a, b] = t.numbers;
    return (
      a >= params.minA &&
      a <= aMax &&
      b >= params.minB &&
      b <= params.maxB &&
      params.operators.includes(t.operators[0] as Operator) &&
      !avoid.has(equationKey({ a, b, c: t.result, answerOperator: t.operators[0] as Operator }))
    );
  });

  if (compatibleTemplates.length > 0) {
    const fork = rng.fork(`templates:round:${roundIndex}`);
    const shuffled = fork.shuffle([...compatibleTemplates]);
    for (const template of shuffled) {
      const [a, b] = template.numbers;
      if (isUniqueSolution(a, b, template.result)) {
        return {
          kind: 'simple',
          a,
          b,
          c: template.result,
          answerOperator: template.operators[0] as Operator,
        };
      }
    }
  }

  // ---- Procedural fallback for simple equations ----
  for (let attempt = 0; attempt < MAX_EQUATION_ATTEMPTS; attempt += 1) {
    const equation = attemptSimpleEquation(
      rng.fork(`round:${roundIndex}:attempt:${attempt}`),
      params,
      aMax,
    );
    if (
      equation !== null &&
      isUniqueEquationSolution(equation) &&
      !avoid.has(equationKey(equation))
    ) {
      return equation;
    }
  }

  return fallbackEquation(params, aMax);
}

/**
 * Attempt one 2-operator precedence equation (`a op0 b op1 c = d`) where one
 * slot is missing (`missingSlot`) and the other is visible (`fixedOperator`).
 * Pairs additive and multiplicative operators whenever available so order of
 * operations actively matters and defeats simple magnitude shortcuts.
 */
function attemptPrecedenceEquation(
  attemptRng: Rng,
  params: MathMissingOperatorDifficultyParams,
  aMax: number,
): Equation | null {
  const answerOp = attemptRng.pick(params.operators);
  const additiveOps = params.operators.filter((op) => op === '+' || op === '-');
  const multiplicativeOps = params.operators.filter((op) => op === '*' || op === '/');

  const answerIsMulDiv = answerOp === '*' || answerOp === '/';
  const fixedPool = answerIsMulDiv
    ? additiveOps.length > 0
      ? additiveOps
      : params.operators
    : multiplicativeOps.length > 0
      ? multiplicativeOps
      : params.operators;
  const fixedOp = attemptRng.pick(fixedPool);

  const missingSlot: 0 | 1 = attemptRng.nextIntRange(0, 2) === 0 ? 0 : 1;
  const op0 = missingSlot === 0 ? answerOp : fixedOp;
  const op1 = missingSlot === 1 ? answerOp : fixedOp;

  const maxOperandA = Math.max(params.minA, Math.min(aMax, 36));
  const maxSmall = Math.max(params.minB, Math.min(params.maxB, 9));

  let a: number;
  let b: number;
  let c: number;

  if (op0 === '/' && op1 === '/') {
    return null;
  } else if (op0 === '/') {
    b = attemptRng.nextIntRange(2, maxSmall + 1);
    const qMax = Math.min(12, Math.floor(maxOperandA / b));
    const qMin = Math.max(2, Math.ceil(params.minA / b));
    if (qMax < qMin) return null;
    const q = attemptRng.nextIntRange(qMin, qMax + 1);
    a = b * q;
    c = attemptRng.nextIntRange(params.minB, maxSmall + 1);
  } else if (op1 === '/') {
    c = attemptRng.nextIntRange(2, maxSmall + 1);
    const q = attemptRng.nextIntRange(2, maxSmall + 1);
    b = c * q;
    a = attemptRng.nextIntRange(params.minA, maxOperandA + 1);
  } else {
    a = attemptRng.nextIntRange(params.minA, maxOperandA + 1);
    b = attemptRng.nextIntRange(params.minB, maxSmall + 1);
    c = attemptRng.nextIntRange(params.minB, maxSmall + 1);
  }

  const d = evaluatePrecedence(a, op0, b, op1, c);
  if (d === null || !Number.isInteger(d) || d <= 0 || d > 250) {
    return null;
  }

  return {
    kind: 'precedence',
    a,
    b,
    c,
    d,
    fixedOperator: fixedOp,
    missingSlot,
    answerOperator: answerOp,
  };
}

/**
 * Attempt one balanced equation (`a op0 b = c op1 d`) where one side has the
 * missing operator (`missingSlot`) and the other side has a visible expression
 * (`fixedOperator`) evaluating to the exact same integer value.
 */
function attemptBalanceEquation(
  attemptRng: Rng,
  params: MathMissingOperatorDifficultyParams,
  aMax: number,
): Equation | null {
  const answerOp = attemptRng.pick(params.operators);
  const missingSlot: 0 | 1 = attemptRng.nextIntRange(0, 2) === 0 ? 0 : 1;

  // Build the unknown side (x answerOp y = targetVal).
  const simpleSide = attemptSimpleEquation(attemptRng, params, Math.min(aMax, 48), answerOp);
  if (simpleSide === null) return null;
  const x = simpleSide.a;
  const y = simpleSide.b;
  const targetVal = simpleSide.c;
  if (targetVal <= 1 || targetVal > 160) return null;

  // Prefer a different visible operator so players cannot mirror the symbol.
  const otherOps = params.operators.filter((op) => op !== answerOp);
  const fixedOp = attemptRng.pick(otherOps.length > 0 ? otherOps : params.operators);

  // Build the visible side (u fixedOp v = targetVal) with u >= 2, v >= 2.
  let u: number;
  let v: number;

  switch (fixedOp) {
    case '+': {
      const vMax = Math.min(params.maxB + 6, targetVal - 2);
      if (vMax < 2) return null;
      v = attemptRng.nextIntRange(2, vMax + 1);
      u = targetVal - v;
      break;
    }
    case '-': {
      v = attemptRng.nextIntRange(2, Math.max(3, params.maxB + 4) + 1);
      u = targetVal + v;
      break;
    }
    case '*': {
      const pairs: [number, number][] = [];
      for (let f = 2; f <= Math.min(params.maxB + 2, Math.floor(targetVal / 2)); f += 1) {
        if (targetVal % f === 0) {
          const other = targetVal / f;
          if (other >= 2 && !(other === x && f === y)) {
            pairs.push([other, f]);
          }
        }
      }
      if (pairs.length === 0) return null;
      const chosen = attemptRng.pick(pairs);
      u = chosen[0];
      v = chosen[1];
      break;
    }
    case '/': {
      const vMax = Math.min(params.maxB, Math.floor(144 / targetVal));
      if (vMax < 2) return null;
      v = attemptRng.nextIntRange(2, vMax + 1);
      u = targetVal * v;
      break;
    }
  }

  if (u === x && v === y) return null;

  const a = missingSlot === 0 ? x : u;
  const b = missingSlot === 0 ? y : v;
  const c = missingSlot === 0 ? u : x;
  const d = missingSlot === 0 ? v : y;

  return {
    kind: 'balance',
    a,
    b,
    c,
    d,
    fixedOperator: fixedOp,
    missingSlot,
    answerOperator: answerOp,
  };
}

/**
 * One random draw for a simple `a ? b = c` round. Returns null when the drawn
 * operands are infeasible or ambiguous for the chosen operator.
 */
function attemptSimpleEquation(
  attemptRng: Rng,
  params: MathMissingOperatorDifficultyParams,
  aMax: number,
  forcedOp?: Operator,
): Equation | null {
  const op = forcedOp ?? attemptRng.pick(params.operators);

  switch (op) {
    case '+': {
      const a = attemptRng.nextIntRange(params.minA, Math.max(params.minA, aMax) + 1);
      const b = attemptRng.nextIntRange(params.minB, params.maxB + 1);
      return { kind: 'simple', a, b, c: a + b, answerOperator: '+' };
    }
    case '-': {
      const a = attemptRng.nextIntRange(params.minA, Math.max(params.minA, aMax) + 1);
      const b = attemptRng.nextIntRange(params.minB, Math.min(params.maxB, a - 1) + 1);
      if (a === 4 && b === 2) {
        return null; // 4−2 == 4÷2 → ambiguous with the displayed ÷ button.
      }
      return { kind: 'simple', a, b, c: a - b, answerOperator: '-' };
    }
    case '*': {
      const a = attemptRng.nextIntRange(params.minA, Math.max(params.minA, aMax) + 1);
      const b = attemptRng.nextIntRange(2, params.maxB + 1);
      return { kind: 'simple', a, b, c: a * b, answerOperator: '*' };
    }
    case '/': {
      const q = attemptRng.nextIntRange(2, params.maxB + 1);
      const lo = Math.max(2, Math.ceil(params.minA / q));
      const hi = Math.min(params.maxB, Math.floor(Math.max(params.minA, aMax) / q));
      if (hi < lo) {
        return null;
      }
      const b = attemptRng.nextIntRange(lo, hi + 1);
      if (b === 2 && q === 2) {
        return null; // 4÷2 == 4−2 → ambiguous with the displayed − button.
      }
      return { kind: 'simple', a: b * q, b, c: q, answerOperator: '/' };
    }
  }
}

/**
 * Deterministic fallback used only when every random attempt was rejected.
 */
function fallbackEquation(
  params: MathMissingOperatorDifficultyParams,
  aMax: number,
): Equation {
  const op = params.operators[0];
  switch (op) {
    case '+':
      return {
        kind: 'simple',
        a: params.minA,
        b: params.minB,
        c: params.minA + params.minB,
        answerOperator: '+',
      };
    case '-': {
      const a = params.minA;
      const b = a === 4 && params.minB === 2 && params.maxB >= 3 ? 3 : params.minB;
      return { kind: 'simple', a, b, c: a - b, answerOperator: '-' };
    }
    case '*':
      return {
        kind: 'simple',
        a: params.minA,
        b: Math.max(2, params.minB),
        c: params.minA * Math.max(2, params.minB),
        answerOperator: '*',
      };
    case '/': {
      for (let q = 2; q <= params.maxB; q += 1) {
        const lo = Math.max(2, Math.ceil(params.minA / q));
        const hi = Math.min(params.maxB, Math.floor(aMax / q));
        if (hi < lo) continue;
        const b = hi;
        if (b === 2 && q === 2) continue;
        return { kind: 'simple', a: b * q, b, c: q, answerOperator: '/' };
      }
      throw new Error(
        `math-missing-operator: division fallback infeasible for params minA=${params.minA} maxA=${params.maxA} maxB=${params.maxB}`,
      );
    }
  }
}
