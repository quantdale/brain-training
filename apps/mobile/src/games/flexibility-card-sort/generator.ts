/**
 * Deterministic round generation for the unified flagship WCST Card Sort game.
 *
 * A session's seed is recorded with its result, so the full session is
 * reproducible from `(RNG_ALGORITHM_VERSION, gameVersion, generatorVersion,
 * seed, difficulty)` per the SDK generator rule. Round content comes from a
 * per-round RNG fork (`round:<index>:...`) so reseeding one part of the
 * generator never reshuffles the rest.
 *
 * Cards carry 3–4 CVD-safe dimensions: Color, SVG Shape, Count (1–4), and
 * Fill/Pattern (solid, outline, striped). Expanding beyond 2 rules eliminates
 * the deterministic 2-rule discovery giveaway: after any shift, 2 or 3
 * candidate rules remain viable until tested by keep/reject feedback.
 *
 * Generation invariants (validated per round by `validateRound`):
 *   1. Exactly ONE candidate matches the target under the ACTIVE rule.
 *   2. That correct candidate does NOT match under ANY other active rule.
 *   3. No other candidate matches under the ACTIVE rule.
 *   4. All four candidates are distinct cards, and none equals the target.
 *   5. Consecutive rounds never reuse the same target card (bounded re-draws).
 */
import { createRng } from '@/sdk';
import type { Rng } from '@/sdk';

import type { Card, CardCount, ColorId, FillId, RuleId, ShapeId } from './types';
import {
  CARD_COLORS,
  CARD_COUNTS,
  CARD_FILLS,
  SHAPES,
  activeRulesFor,
  matchesUnder,
} from './types';

/** Upper bound on re-draw attempts before the last candidate is accepted. */
export const MAX_GENERATE_ATTEMPTS = 12;

/** Number of candidate cards per round (2×2 grid). */
export const CANDIDATE_COUNT = 4;

export interface GenerateRoundInput {
  readonly rng: Rng;
  /** 0-based round index; part of every fork salt. */
  readonly roundIndex: number;
  /** Active classification rule — the correct candidate matches under this. */
  readonly rule: RuleId;
  readonly numShapes: number;
  readonly numColors: number;
  /** Count alphabet size (default 3). */
  readonly numCounts?: number;
  /** Fill pattern alphabet size (1 on 3-dim tiers, 3 on 4-dim tiers). */
  readonly numFills?: number;
  /** Active classification dimension count (3 or 4; default 3). */
  readonly numDimensions?: number;
  /** Previous round's target card, or null for round 0. */
  readonly prevTarget?: Card | null;
}

export interface GeneratedRound {
  readonly target: Card;
  readonly candidates: readonly Card[];
  readonly correctIndex: number;
  readonly rule: RuleId;
}

/** All (shape × color × count × fill) cards in the active alphabet. */
export function cardAlphabet(
  numShapes: number,
  numColors: number,
  numCounts = 3,
  numFills = 1,
): Card[] {
  const shapes = SHAPES.slice(0, numShapes) as readonly ShapeId[];
  const colors = CARD_COLORS.slice(0, numColors) as readonly ColorId[];
  const counts = CARD_COUNTS.slice(0, numCounts) as readonly CardCount[];
  const fills = CARD_FILLS.slice(0, numFills) as readonly FillId[];
  const cards: Card[] = [];
  for (const shape of shapes) {
    for (const color of colors) {
      for (const count of counts) {
        for (const fill of fills) {
          cards.push({ shape, color, count, fill });
        }
      }
    }
  }
  return cards;
}

/**
 * Seed-derived choice of the session's first rule from the active dimension
 * pool (3 rules on Easy/Normal, 4 rules on Hard/Expert/Adaptive).
 */
export function pickInitialRule(rng: Rng, numDimensions = 3): RuleId {
  return rng.fork('initial-rule').pick(activeRulesFor(numDimensions));
}

/**
 * Seed-derived choice of the next rule at a block boundary, strictly differing
 * from `prevRule`. With 3–4 active dimensions, the incoming rule is never
 * deterministically forced to a single alternative.
 */
export function pickNextRule(
  rng: Rng,
  blockIndex: number,
  prevRule: RuleId,
  numDimensions = 3,
): RuleId {
  const candidates = activeRulesFor(numDimensions).filter((r) => r !== prevRule);
  return rng.fork(`block:${blockIndex}:rule`).pick(candidates);
}

/** Salt namespace for the block-type plan. Kept separate from round content
 * streams so changing discovery weights never reshuffles generated cards. */
const DISCOVERY_PLAN_SEED_SALT = ':discovery-plan';

/**
 * Whether block `blockIndex` of a session runs as a DISCOVERY block (sorting
 * rule unannounced, WCST-style inference from keep/reject feedback).
 */
export function isDiscoveryBlock(seed: string, blockIndex: number, discoveryRate: number): boolean {
  if (blockIndex <= 0 || discoveryRate <= 0) {
    return false;
  }
  return createRng(`${seed}${DISCOVERY_PLAN_SEED_SALT}`).fork(`block:${blockIndex}`).next() < discoveryRate;
}

/**
 * The full deterministic block-type plan for a session of `blockCount` blocks:
 * index 0 is always cued; later blocks are seeded rolls against `discoveryRate`.
 */
export function planDiscoveryBlocks(seed: string, blockCount: number, discoveryRate: number): readonly boolean[] {
  const count = Math.max(0, Math.floor(blockCount));
  const plan: boolean[] = [];
  for (let b = 0; b < count; b += 1) {
    plan.push(isDiscoveryBlock(seed, b, discoveryRate));
  }
  if (discoveryRate > 0 && count >= 2 && !plan.slice(1).some((flag) => flag)) {
    plan[1] = true;
  }
  return plan;
}

function sameCard(a: Card, b: Card): boolean {
  return (
    a.shape === b.shape &&
    a.color === b.color &&
    a.count === b.count &&
    a.fill === b.fill
  );
}

function cardKey(card: Card): string {
  return `${card.shape}:${card.color}:${card.count}:${card.fill}`;
}

function poolWhere(pool: readonly Card[], predicate: (card: Card) => boolean): Card[] {
  return pool.filter(predicate);
}

function pickDistinct(
  rng: Rng,
  salt: string,
  pool: readonly Card[],
  used: readonly Card[],
  attempts: number,
): Card | null {
  const available = poolWhere(pool, (card) => !used.some((usedCard) => sameCard(usedCard, card)));
  if (available.length === 0) {
    return null;
  }
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const candidate = rng.fork(`${salt}:${attempt}`).pick(available);
    if (!used.some((usedCard) => sameCard(usedCard, candidate))) {
      return candidate;
    }
  }
  return available[0];
}

/**
 * Generate one WCST round across 3–4 active dimensions.
 */
export function generateRound(input: GenerateRoundInput): GeneratedRound {
  const {
    rng,
    roundIndex,
    rule,
    numShapes,
    numColors,
    numCounts = 3,
    numFills = rule === 'fill' ? 3 : 1,
    numDimensions = rule === 'fill' ? 4 : 3,
  } = input;
  const activeRules = activeRulesFor(numDimensions);
  const inactiveRules = activeRules.filter((r) => r !== rule);
  const alphabet = cardAlphabet(numShapes, numColors, numCounts, numFills);

  // Target: uniform over the alphabet, avoiding the previous round's target.
  let target = rng.fork(`round:${roundIndex}:target`).pick(alphabet);
  if (input.prevTarget !== undefined && input.prevTarget !== null) {
    for (let attempt = 0; attempt < MAX_GENERATE_ATTEMPTS; attempt += 1) {
      const candidate = rng.fork(`round:${roundIndex}:target:${attempt}`).pick(alphabet);
      if (!sameCard(candidate, input.prevTarget)) {
        target = candidate;
        break;
      }
    }
  }

  // Correct candidate: matches under the ACTIVE rule and under NO other active rule.
  const correctPool = poolWhere(
    alphabet,
    (card) =>
      matchesUnder(rule, card, target) &&
      inactiveRules.every((inactive) => !matchesUnder(inactive, card, target)),
  );
  const used: Card[] = [];
  const correct = pickDistinct(
    rng,
    `round:${roundIndex}:correct`,
    correctPool,
    used,
    MAX_GENERATE_ATTEMPTS,
  );
  if (correct === null) {
    throw new Error(
      `flexibility-card-sort: no valid correct candidate for round ${roundIndex} (rule ${rule})`,
    );
  }
  used.push(correct);

  // Distractors: never match under the ACTIVE rule. Prefer tempting cards that
  // match under a single inactive rule (authentic WCST interference across
  // competing dimensions), falling back to neutral or any non-matching card.
  const neutralPool = poolWhere(
    alphabet,
    (card) =>
      !matchesUnder(rule, card, target) &&
      inactiveRules.every((inactive) => !matchesUnder(inactive, card, target)),
  );
  const distractingPool = poolWhere(alphabet, (card) => !matchesUnder(rule, card, target));
  const distractors: Card[] = [];
  for (let slot = 0; slot < CANDIDATE_COUNT - 1; slot += 1) {
    const temptingRule = inactiveRules[slot % inactiveRules.length];
    const temptingPool = poolWhere(
      alphabet,
      (card) =>
        !matchesUnder(rule, card, target) &&
        matchesUnder(temptingRule, card, target) &&
        inactiveRules
          .filter((r) => r !== temptingRule)
          .every((other) => !matchesUnder(other, card, target)),
    );
    const preferTempting =
      slot < inactiveRules.length ||
      rng.fork(`round:${roundIndex}:distractor:${slot}:tempting`).next() < 0.6;
    const pools = preferTempting ? [temptingPool, neutralPool] : [neutralPool, temptingPool];
    let card: Card | null = null;
    for (const pool of pools) {
      card = pickDistinct(
        rng,
        `round:${roundIndex}:distractor:${slot}`,
        pool,
        used,
        MAX_GENERATE_ATTEMPTS,
      );
      if (card !== null) {
        break;
      }
    }
    if (card === null) {
      card = pickDistinct(
        rng,
        `round:${roundIndex}:distractor:${slot}:fallback`,
        distractingPool,
        used,
        MAX_GENERATE_ATTEMPTS,
      );
    }
    if (card === null) {
      throw new Error(`flexibility-card-sort: could not draw distractor ${slot} for round ${roundIndex}`);
    }
    used.push(card);
    distractors.push(card);
  }

  const candidates = rng.fork(`round:${roundIndex}:shuffle`).shuffle([correct, ...distractors]);
  const correctIndex = candidates.findIndex((card) => sameCard(card, correct));

  const round: GeneratedRound = { target, candidates, correctIndex, rule };
  const violations = validateRound(round, numShapes, numColors, numCounts, numFills, numDimensions);
  if (violations.length > 0) {
    throw new Error(
      `flexibility-card-sort: generated round ${roundIndex} violates invariants: ${violations.join('; ')}`,
    );
  }
  return round;
}

/**
 * Validate the round invariants across all active dimensions. Returns the list
 * of violations (empty = valid).
 */
export function validateRound(
  round: GeneratedRound,
  numShapes: number,
  numColors: number,
  numCounts = 3,
  numFills = round.rule === 'fill' ? 3 : 1,
  numDimensions = round.rule === 'fill' ? 4 : 3,
): string[] {
  const violations: string[] = [];
  const { target, candidates, correctIndex, rule } = round;
  const activeRules = activeRulesFor(numDimensions);
  const inactiveRules = activeRules.filter((r) => r !== rule);
  const alphabet = cardAlphabet(numShapes, numColors, numCounts, numFills);

  const inAlphabet = (card: Card): boolean =>
    alphabet.some((known) => sameCard(known, card));

  if (candidates.length !== CANDIDATE_COUNT) {
    violations.push(`expected ${CANDIDATE_COUNT} candidates, got ${candidates.length}`);
  }
  if (!Number.isInteger(correctIndex) || correctIndex < 0 || correctIndex >= candidates.length) {
    violations.push(`correctIndex ${correctIndex} out of range`);
  }
  if (!inAlphabet(target)) {
    violations.push('target is outside the active alphabet');
  }

  const distinct = new Set<string>();
  for (const card of candidates) {
    if (distinct.has(cardKey(card))) {
      violations.push(`duplicate candidate ${cardKey(card)}`);
    }
    distinct.add(cardKey(card));
    if (!inAlphabet(card)) {
      violations.push(`candidate ${cardKey(card)} is outside the active alphabet`);
    }
    if (sameCard(card, target)) {
      violations.push('target card appears among the candidates');
    }
  }

  for (let i = 0; i < candidates.length; i += 1) {
    const card = candidates[i];
    const matchesActive = matchesUnder(rule, card, target);
    if (i === correctIndex) {
      if (!matchesActive) {
        violations.push(`correct candidate ${cardKey(card)} does not match under ${rule}`);
      }
      for (const inactive of inactiveRules) {
        if (matchesUnder(inactive, card, target)) {
          violations.push(`correct candidate ${cardKey(card)} also matches under ${inactive}`);
        }
      }
    } else if (matchesActive) {
      violations.push(`distractor ${cardKey(card)} matches under the active rule ${rule}`);
    }
  }
  return violations;
}
