/**
 * Deterministic round generation for the Value Order game.
 *
 * A session's seed is recorded with its result, so the full session is
 * reproducible from `(RNG_ALGORITHM_VERSION, gameVersion, generatorVersion,
 * seed, difficulty)` per the SDK generator rule. Each round comes from a
 * per-round RNG fork (`round:<index>:attempt:<n>`), so the same seed always
 * yields the same session.
 *
 * Invariants (enforced by construction, checked by `validateRound`):
 * - Comparison values are integers and PAIRWISE DISTINCT within a round — a
 *   tie would make the ascending order ambiguous.
 * - Matched numeric bands (AT-09): every round draws both plain tiles and
 *   expression tiles from the SAME narrow numeric band `[bandMin, bandMax]`
 *   within `[minValue, maxValue]`, preventing order-of-magnitude scale
 *   separation between plain numbers and expressions across all tiers.
 * - Tiered expression families (strict expression-count preservation):
 *   sums/differences → ×/÷ → fractions/decimals/% → powers/roots, all
 *   evaluating to exact integers inside the round's matched numeric band.
 * - Tiles are emitted in a seeded shuffled display order — never sorted — so
 *   tile position carries no information about rank.
 * - Consecutive rounds have different value sets when possible (variety).
 */
import type { Rng } from '@/sdk';

import type { ValueOrderingDifficultyParams, ValueOrderingRound } from './types';

/** Upper bound on whole-round re-draws before the last candidate is accepted. */
export const MAX_ROUND_ATTEMPTS = 20;

/** Upper bound on per-tile value re-draws before the sequential probe kicks in. */
export const MAX_TILE_ATTEMPTS = 30;

/** Binary arithmetic expression operators; display glyphs match catalog convention. */
export const EXPRESSION_OPERATORS = ['+', '−', '×', '÷'] as const;

export type ExpressionOperator = (typeof EXPRESSION_OPERATORS)[number];

/** Evaluate one binary expression operator (operands already ordered by the caller). */
export function evaluateExpression(operator: ExpressionOperator, a: number, b: number): number {
  switch (operator) {
    case '+':
      return a + b;
    case '−':
      return a - b;
    case '×':
      return a * b;
    case '÷':
      return a / b;
  }
}

/** Format a binary expression the way it is displayed on a tile. */
export function formatExpression(operator: ExpressionOperator, a: number, b: number): string {
  return `${a} ${operator} ${b}`;
}

const SUPERSCRIPT_EXPONENTS: Readonly<Record<string, number>> = {
  '²': 2,
  '³': 3,
  '⁴': 4,
  '⁵': 5,
  '⁶': 6,
  '⁷': 7,
};

/**
 * Parse and evaluate any tile expression display back to its numeric value.
 * Supports:
 * - binary arithmetic: `a + b`, `a − b`, `a × b`, `a ÷ b`, `0.5 × n`, `1.5 × n`
 * - percentages: `p% of n`
 * - fractions: `num/den of n`
 * - powers: `b²`, `b³`, `b⁴`, `b⁵`, `b⁶`, `b⁷`
 * - square roots: `√n`
 * Returns `null` if the display string is not a recognized expression.
 */
export function evaluateTileExpression(display: string): number | null {
  const trimmed = display.trim();

  // Square root: √625
  const sqrtMatch = /^√(\d+)$/.exec(trimmed);
  if (sqrtMatch) {
    const radicand = Number(sqrtMatch[1]);
    const root = Math.sqrt(radicand);
    return Number.isInteger(root) ? root : null;
  }

  // Power with superscript exponent: 7², 3³, 2⁵
  const powerMatch = /^(\d+)([²³⁴⁵⁶⁷])$/.exec(trimmed);
  if (powerMatch) {
    const base = Number(powerMatch[1]);
    const exp = SUPERSCRIPT_EXPONENTS[powerMatch[2]];
    return exp !== undefined ? base ** exp : null;
  }

  // Percentage: 25% of 80
  const pctMatch = /^(\d+)%\s+of\s+(\d+)$/.exec(trimmed);
  if (pctMatch) {
    const pct = Number(pctMatch[1]);
    const whole = Number(pctMatch[2]);
    const value = (pct * whole) / 100;
    return Number.isInteger(value) ? value : null;
  }

  // Fraction of whole: 3/4 of 48
  const fracMatch = /^(\d+)\/(\d+)\s+of\s+(\d+)$/.exec(trimmed);
  if (fracMatch) {
    const num = Number(fracMatch[1]);
    const den = Number(fracMatch[2]);
    const whole = Number(fracMatch[3]);
    if (den === 0) return null;
    const value = (num * whole) / den;
    return Number.isInteger(value) ? value : null;
  }

  // Binary arithmetic (including decimal multipliers like `0.5 × 48` or `1.5 × 24`)
  const binMatch = /^(\d+(?:\.\d+)?)\s+([+−×÷])\s+(\d+(?:\.\d+)?)$/.exec(trimmed);
  if (binMatch) {
    const left = Number(binMatch[1]);
    const op = binMatch[2] as ExpressionOperator;
    const right = Number(binMatch[3]);
    if (op === '÷' && right === 0) return null;
    const raw = evaluateExpression(op, left, right);
    const rounded = Math.round(raw);
    return Math.abs(raw - rounded) < 1e-9 ? rounded : null;
  }

  return null;
}

/** Expression complexity tier inferred from difficulty parameters. */
type ExpressionTier = 'sums' | 'mulDiv' | 'fractionsPct' | 'powersRoots';

function tierForParams(params: ValueOrderingDifficultyParams): ExpressionTier {
  if (params.maxValue > 500) return 'powersRoots';
  if (params.maxValue > 200) return 'fractionsPct';
  if (params.maxValue > 20) return 'mulDiv';
  return 'sums';
}

/**
 * Choose a matched numeric band `[bandMin, bandMax]` inside `[minValue, maxValue]`
 * so all tiles in a round (both plain and expression) sit in the same scale
 * neighborhood (AT-09).
 */
function selectMatchedBand(
  rng: Rng,
  params: ValueOrderingDifficultyParams,
  tileCount: number,
): { bandMin: number; bandMax: number } {
  const span = params.maxValue - params.minValue + 1;
  if (params.expressionTiles === 0 || span <= Math.max(tileCount * 3, 25)) {
    return { bandMin: params.minValue, bandMax: params.maxValue };
  }

  const tier = tierForParams(params);
  let targetWidth: number;
  let anchorMin: number;
  let anchorMax: number;

  switch (tier) {
    case 'powersRoots':
      // Expert: keep all 6 tiles within a ~56-wide window anchored in [16, 180]
      // so powers (5²..14²), roots (√256..√900), fractions/%, ×/÷, and plain
      // numbers all overlap in magnitude.
      targetWidth = Math.min(span - 1, Math.max(tileCount * 6, 56));
      anchorMin = Math.max(params.minValue, 16);
      anchorMax = Math.max(anchorMin, Math.min(params.maxValue - targetWidth, 165));
      break;
    case 'fractionsPct':
      // Hard: ~48-wide window anchored in [12, 160].
      targetWidth = Math.min(span - 1, Math.max(tileCount * 5, 48));
      anchorMin = Math.max(params.minValue, 12);
      anchorMax = Math.max(anchorMin, Math.min(params.maxValue - targetWidth, 160));
      break;
    case 'mulDiv':
      // Normal / Adaptive: ~32-wide window anchored in [6, maxValue - width].
      targetWidth = Math.min(span - 1, Math.max(tileCount * 4, 32));
      anchorMin = Math.max(params.minValue, 6);
      anchorMax = Math.max(anchorMin, params.maxValue - targetWidth);
      break;
    case 'sums':
    default:
      return { bandMin: params.minValue, bandMax: params.maxValue };
  }

  const bandMin =
    anchorMax > anchorMin ? rng.nextIntRange(anchorMin, anchorMax + 1) : anchorMin;
  const bandMax = Math.min(params.maxValue, bandMin + targetWidth);
  return { bandMin, bandMax };
}

/** Positive modulo: wraps any integer into `[0, span)` even for negatives. */
function positiveMod(value: number, span: number): number {
  return ((value % span) + span) % span;
}

/** Collect power/root expression candidates that evaluate exactly to `target`. */
function powerRootCandidates(target: number): string[] {
  const out: string[] = [];
  // Perfect square: b² (b ≥ 2)
  const sq = Math.round(Math.sqrt(target));
  if (sq >= 2 && sq * sq === target) {
    out.push(`${sq}²`);
  }
  // Perfect cube: b³ (b ≥ 2)
  const cb = Math.round(Math.cbrt(target));
  if (cb >= 2 && cb * cb * cb === target) {
    out.push(`${cb}³`);
  }
  // Powers of 2: 2⁴..2⁷
  for (const [exp, glyph] of [
    [4, '⁴'],
    [5, '⁵'],
    [6, '⁶'],
    [7, '⁷'],
  ] as const) {
    if (2 ** exp === target) {
      out.push(`2${glyph}`);
    }
  }
  // Exact square root: √(target²) for readable radicands (target ∈ [4, 32])
  if (target >= 4 && target <= 32) {
    out.push(`√${target * target}`);
  }
  return out;
}

/** Collect fraction / decimal / percentage expression candidates for `target`. */
function fractionPctCandidates(target: number): string[] {
  const out: string[] = [];
  if (target >= 4) {
    out.push(`50% of ${target * 2}`);
    out.push(`1/2 of ${target * 2}`);
    out.push(`0.5 × ${target * 2}`);
  }
  if (target >= 3) {
    out.push(`25% of ${target * 4}`);
    out.push(`20% of ${target * 5}`);
  }
  if (target >= 6 && target % 3 === 0) {
    const base4 = (target * 4) / 3;
    out.push(`75% of ${base4}`);
    out.push(`3/4 of ${base4}`);
    const base2 = (target * 2) / 3;
    if (Number.isInteger(base2) && base2 >= 2) {
      out.push(`1.5 × ${base2}`);
    }
  }
  if (target >= 6 && target % 2 === 0) {
    const base3 = (target * 3) / 2;
    out.push(`2/3 of ${base3}`);
  }
  return out;
}

/** Collect multiplication / exact-division expression candidates for `target`. */
function mulDivCandidates(target: number, opMin: number, opMax: number): string[] {
  const out: string[] = [];
  const minFactor = Math.max(2, opMin);
  const maxFactor = Math.max(minFactor, Math.min(opMax, Math.floor(target / 2)));
  for (let a = minFactor; a <= maxFactor; a += 1) {
    if (target % a === 0) {
      const b = target / a;
      if (b >= 2 && b <= Math.max(opMax, 25)) {
        out.push(formatExpression('×', a, b));
      }
    }
  }
  if (target >= 2) {
    for (const divisor of [2, 3, 4, 5, 6]) {
      if (target * divisor <= 360) {
        out.push(formatExpression('÷', target * divisor, divisor));
      }
    }
  }
  return out;
}

/** Collect sum / difference expression candidates for `target` (always non-empty for target ≥ 0). */
function sumDiffCandidates(target: number, rng: Rng): string[] {
  const out: string[] = [];
  if (target >= 4) {
    const maxA = Math.min(target - 2, Math.max(2, Math.floor(target * 0.7)));
    const minA = Math.max(2, Math.floor(target * 0.3));
    const a = maxA > minA ? rng.nextIntRange(minA, maxA + 1) : Math.min(2, target - 2);
    const b = target - a;
    if (a >= 2 && b >= 2) {
      out.push(formatExpression('+', a, b));
    }
  }
  const offset = rng.nextIntRange(2, Math.max(4, Math.min(18, target + 6)));
  out.push(formatExpression('−', target + offset, offset));
  return out;
}

/**
 * Synthesize a tier-appropriate expression that evaluates EXACTLY to `target`.
 * Guarantees strict expression-count preservation (never degrades to plain).
 */
function buildExpressionForTarget(
  rng: Rng,
  target: number,
  params: ValueOrderingDifficultyParams,
  slotIndex: number,
): string {
  const tier = tierForParams(params);
  const powers = powerRootCandidates(target);
  const fracs = fractionPctCandidates(target);
  const mulDiv = mulDivCandidates(target, params.exprOperandMin, params.exprOperandMax);
  const sumDiff = sumDiffCandidates(target, rng);

  // Rotate primary family by slotIndex so multi-expression rounds showcase
  // diverse quantitative forms within the same matched numeric band.
  if (tier === 'powersRoots') {
    if (powers.length > 0 && (slotIndex % 2 === 0 || rng.next() < 0.75)) {
      return rng.pick(powers);
    }
    if (fracs.length > 0 && slotIndex % 3 === 1) {
      return rng.pick(fracs);
    }
    const pool = [...powers, ...fracs, ...mulDiv];
    if (pool.length > 0) return rng.pick(pool);
    return rng.pick(sumDiff);
  }

  if (tier === 'fractionsPct') {
    if (fracs.length > 0 && slotIndex % 2 === 0) {
      return rng.pick(fracs);
    }
    const pool = [...fracs, ...mulDiv];
    if (pool.length > 0) return rng.pick(pool);
    return rng.pick(sumDiff);
  }

  if (tier === 'mulDiv') {
    if (params.maxValue >= 200 && fracs.length > 0 && rng.next() < 0.35) {
      return rng.pick(fracs);
    }
    const pool = [...mulDiv, ...sumDiff];
    return rng.pick(pool);
  }

  return rng.pick(sumDiff);
}

/**
 * Draw `tileCount` pairwise-distinct integers inside `[bandMin, bandMax]`.
 * Uses bounded random draws with a deterministic sequential probe fallback
 * so generation always terminates and stays inside the band.
 */
function drawBandValues(
  rng: Rng,
  bandMin: number,
  bandMax: number,
  tileCount: number,
): number[] {
  const span = bandMax - bandMin + 1;
  const taken = new Set<number>();
  const result: number[] = [];

  for (let i = 0; i < tileCount; i += 1) {
    const tileRng = rng.fork(`tile:${i}`);
    let value = bandMin;
    let found = false;
    for (let attempt = 0; attempt < MAX_TILE_ATTEMPTS; attempt += 1) {
      value = tileRng.nextIntRange(bandMin, bandMax + 1);
      if (!taken.has(value)) {
        found = true;
        break;
      }
    }
    if (!found) {
      value = bandMin + positiveMod(value + 1 - bandMin, span);
      while (taken.has(value)) {
        value = bandMin + positiveMod(value + 1 - bandMin, span);
      }
    }
    taken.add(value);
    result.push(value);
  }

  return result;
}

/** Sorted comparison values of a round (variety signature). */
export function sortedValuesOf(round: ValueOrderingRound): number[] {
  return round.tiles.map((tile) => tile.value).sort((a, b) => a - b);
}

/**
 * Generate one round's tile set in seeded display order. Deterministic: the
 * same seed/round/params/tileCount always yield the same round.
 */
export function generateRound(
  rng: Rng,
  roundIndex: number,
  params: ValueOrderingDifficultyParams,
  tileCount: number,
  prevValues: readonly number[] | null,
): ValueOrderingRound {
  const expressionCount = Math.min(params.expressionTiles, tileCount);

  let last: ValueOrderingRound | null = null;
  for (let attempt = 0; attempt < MAX_ROUND_ATTEMPTS; attempt += 1) {
    const fork = rng.fork(`round:${roundIndex}:attempt:${attempt}`);
    const { bandMin, bandMax } = selectMatchedBand(fork, params, tileCount);
    const bandValues = drawBandValues(fork, bandMin, bandMax, tileCount);

    // Seeded assignment of which positions are expression-disguised.
    const positions = fork.shuffle(Array.from({ length: tileCount }, (_, i) => i));
    const expressionPositions = new Set(positions.slice(0, expressionCount));

    let exprSlot = 0;
    const tiles = bandValues.map((value, index) => {
      if (expressionPositions.has(index)) {
        const exprRng = fork.fork(`expr:${index}`);
        const display = buildExpressionForTarget(exprRng, value, params, exprSlot);
        exprSlot += 1;
        return {
          id: `t${index}`,
          kind: 'expression' as const,
          display,
          value,
        };
      }
      return {
        id: `t${index}`,
        kind: 'plain' as const,
        display: String(value),
        value,
      };
    });

    const round: ValueOrderingRound = { tiles };
    last = round;
    if (
      prevValues === null ||
      sortedValuesOf(round).some((value, i) => value !== prevValues[i])
    ) {
      return round;
    }
  }

  // Deterministic fallback: accept the last candidate (always valid; only
  // variety is affected). Unreachable in practice for the shipped params.
  return last as ValueOrderingRound;
}

/** Convenience: a full deterministic round list for one session. */
export function generateSessionRounds(
  rng: Rng,
  params: ValueOrderingDifficultyParams,
  rounds: number = params.rounds,
): ValueOrderingRound[] {
  const list: ValueOrderingRound[] = [];
  let prevValues: number[] | null = null;
  for (let i = 0; i < rounds; i += 1) {
    const round = generateRound(rng, i, params, params.tiles, prevValues);
    list.push(round);
    prevValues = sortedValuesOf(round);
  }
  return list;
}

export interface RoundValidation {
  readonly ok: boolean;
  readonly reason: string | null;
}

/**
 * Verify a round's invariants: at least two tiles, unique ids, non-empty
 * displays, and pairwise-distinct finite integer values (no ambiguous order).
 * Used by tests and diagnostics; generation satisfies these, so a non-ok
 * result means a real regression.
 */
export function validateRound(
  round: ValueOrderingRound,
  expectedTiles?: number,
): RoundValidation {
  const { tiles } = round;
  if (tiles.length < 2) {
    return { ok: false, reason: `a round needs at least 2 tiles, got ${tiles.length}` };
  }
  if (expectedTiles !== undefined && tiles.length !== expectedTiles) {
    return { ok: false, reason: `expected ${expectedTiles} tiles, got ${tiles.length}` };
  }
  const ids = new Set<string>();
  const values = new Set<number>();
  for (const tile of tiles) {
    if (!Number.isInteger(tile.value) || !Number.isFinite(tile.value)) {
      return { ok: false, reason: `tile ${tile.id} value must be a finite integer` };
    }
    if (tile.display.length === 0) {
      return { ok: false, reason: `tile ${tile.id} has an empty display` };
    }
    if (ids.has(tile.id)) {
      return { ok: false, reason: `duplicate tile id ${tile.id}` };
    }
    ids.add(tile.id);
    if (values.has(tile.value)) {
      return { ok: false, reason: `ambiguous round: duplicate value ${tile.value}` };
    }
    values.add(tile.value);
  }
  return { ok: true, reason: null };
}
